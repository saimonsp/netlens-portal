import type { Env } from "./env";
import { buscarTenantPorId } from "./infra/tenant-repository";
import { despacharEventoWebhook } from "./application/webhooks";

/**
 * Alertas opcionais ao provedor quando o cliente envia um chamado:
 * webhook genérico, e-mail (API Resend) e WhatsApp Cloud API.
 * Tudo desligado por padrão (vars vazias) e nunca derruba o envio —
 * falhas de rede são engolidas aqui; o chamado já foi gravado.
 */

export interface AvisoNovoChamado {
  tenantId: number;
  protocolo: string;
  tecnologia: string;
  codigoDiagnostico: string;
  confianca: string;
  criadoEm: string;
}

export function montarPayloadWebhook(aviso: AvisoNovoChamado): Record<string, unknown> {
  return {
    tipo: "chamado_enviado",
    tenantId: aviso.tenantId,
    protocolo: aviso.protocolo,
    tecnologia: aviso.tecnologia,
    diagnostico: { codigo: aviso.codigoDiagnostico, confianca: aviso.confianca },
    criadoEm: aviso.criadoEm,
  };
}

export function montarTextoAviso(aviso: AvisoNovoChamado): string {
  return (
    `Novo chamado no NetLens: ${aviso.protocolo} (${aviso.tecnologia}). ` +
    `Diagnóstico inicial: ${aviso.codigoDiagnostico} (confiança ${aviso.confianca}). ` +
    `Abra /atendimento para acompanhar.`
  );
}

export function montarTextoRelatorio(
  linhas: { dia: string; total: number }[],
): string {
  const total = linhas.reduce((a, l) => a + l.total, 0);
  const corpo = linhas.map((l) => `${l.dia}: ${l.total} chamado(s)`).join("\n");
  return `NetLens — chamados por dia (últimos ${linhas.length} dias registrados):\n${corpo}\nTotal: ${total}`;
}

async function postJson(
  url: string,
  corpo: unknown,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<void> {
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(corpo),
      signal,
    });
  } catch {
    // Alerta é best-effort: o chamado já está gravado.
  }
}

/**
 * Webhook de saída por evento do ciclo de vida (ERP/CRM do provedor):
 * chamado_atribuido, chamado_fechado, visita_agendada, visita_reagendada,
 * visita_concluida, visita_cancelada, registro_campo_decidido.
 * A entrega é registrada em webhook_entregas, assinada com HMAC quando
 * há segredo e reenviada pelo Cron em caso de falha (ver application/webhooks).
 */
export async function emitirEventoTenant(
  env: Env,
  evento: { tenantId: number; tipo: string; dados: Record<string, unknown> },
): Promise<boolean> {
  return despacharEventoWebhook(env, evento);
}

/** Envia e-mail texto via Resend, se configurado (chave + de + para). */
export async function enviarEmailTexto(
  env: Env,
  assunto: string,
  texto: string,
  para?: string,
): Promise<void> {
  const destino = para?.trim() || env.ALERTA_EMAIL_TO;
  if (!env.RESEND_API_KEY || !destino || !env.ALERTA_EMAIL_FROM) return;
  const url = env.RESEND_API_URL?.trim() ? env.RESEND_API_URL : "https://api.resend.com/emails";
  await postJson(
    url,
    { from: env.ALERTA_EMAIL_FROM, to: [destino], subject: assunto, text: texto },
    { authorization: `Bearer ${env.RESEND_API_KEY}` },
  );
}

function emailConfigurado(env: Env, para?: string): boolean {
  return Boolean(
    env.RESEND_API_KEY && (para?.trim() || env.ALERTA_EMAIL_TO) && env.ALERTA_EMAIL_FROM,
  );
}

function whatsappConfigurado(env: Env, para?: string): boolean {
  return Boolean(
    env.WHATSAPP_API_TOKEN &&
      env.WHATSAPP_PHONE_ID &&
      (para?.trim() || env.ALERTA_WHATSAPP_TO),
  );
}

/** Dispara webhook/e-mail/WhatsApp configurados. Com ctx, não bloqueia a resposta. */
export async function notificarNovoChamado(
  env: Env,
  ctx: ExecutionContext | undefined,
  aviso: AvisoNovoChamado,
): Promise<void> {
  const promessas: Promise<void>[] = [];
  // Configuração do provedor (tenant) tem precedência; env é o fallback global.
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(postJson(webhookUrl, montarPayloadWebhook(aviso)));
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(
        env,
        `NetLens: novo chamado ${aviso.protocolo}`,
        montarTextoAviso(aviso),
        emailPara,
      ),
    );
  }
  const whatsappPara = tenant?.alerta_whatsapp_to?.trim() || env.ALERTA_WHATSAPP_TO;
  if (whatsappConfigurado(env, whatsappPara)) {
    const base = env.WHATSAPP_API_URL?.trim()
      ? env.WHATSAPP_API_URL
      : "https://graph.facebook.com/v21.0";
    promessas.push(
      postJson(
        `${base.replace(/\/$/, "")}/${env.WHATSAPP_PHONE_ID}/messages`,
        {
          messaging_product: "whatsapp",
          to: whatsappPara,
          type: "text",
          text: { body: montarTextoAviso(aviso) },
        },
        { authorization: `Bearer ${env.WHATSAPP_API_TOKEN}` },
      ),
    );
  }
  if (!promessas.length) return;
  const todas = Promise.allSettled(promessas).then(() => undefined);
  if (ctx) ctx.waitUntil(todas);
  else await todas;
}

/** Lembrete ao provedor: confirmação do cliente vencendo (o Cron chama 1x por chamado). */
export async function avisarConfirmacaoPendente(
  env: Env,
  aviso: { tenantId: number; protocolo: string; expiraEm: string },
): Promise<void> {
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const texto =
    `O cliente ainda não confirmou se o problema do chamado ${aviso.protocolo} foi resolvido. ` +
    `O prazo termina em ${new Date(aviso.expiraEm).toLocaleString("pt-BR")} — reenvie o link de confirmação ao cliente. ` +
    `Sem resposta até lá, o chamado será encerrado automaticamente.`;
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(
      postJson(webhookUrl, {
        tipo: "confirmacao_pendente",
        tenantId: aviso.tenantId,
        protocolo: aviso.protocolo,
        confirmacaoExpiraEm: aviso.expiraEm,
      }),
    );
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(env, `NetLens: confirmação pendente ${aviso.protocolo}`, texto, emailPara),
    );
  }
  await Promise.allSettled(promessas);
}

/** Aviso ao provedor: prazo de SLA de um chamado vencendo nas próximas horas. */
export async function avisarSLAVencendo(
  env: Env,
  aviso: { tenantId: number; protocolo: string; prazoEm: string },
): Promise<void> {
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const texto =
    `O prazo de atendimento do chamado ${aviso.protocolo} vence em ` +
    `${new Date(aviso.prazoEm).toLocaleString("pt-BR")}. Verifique o painel e registre o andamento.`;
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(
      postJson(webhookUrl, {
        tipo: "sla_vencendo",
        tenantId: aviso.tenantId,
        protocolo: aviso.protocolo,
        prazoAtendimentoEm: aviso.prazoEm,
      }),
    );
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(env, `NetLens: SLA vencendo — ${aviso.protocolo}`, texto, emailPara),
    );
  }
  await Promise.allSettled(promessas);
}

/** Resumo semanal de SLA ao provedor (segundas-feiras no Cron). */
export async function avisarResumoSLA(
  env: Env,
  aviso: {
    tenantId: number;
    resumo: { atrasados: number; vencendo4h: number; resolvidos7d: number; backlog: number };
  },
): Promise<void> {
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const r = aviso.resumo;
  const texto =
    `Resumo semanal de SLA do NetLens:
` +
    `- Em atraso: ${r.atrasados}
- Vencendo nas próximas 4h: ${r.vencendo4h}
` +
    `- Resolvidos (fechamentos) nos últimos 7 dias: ${r.resolvidos7d}
- Backlog aberto: ${r.backlog}`;
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(postJson(webhookUrl, { tipo: "resumo_sla_semanal", tenantId: aviso.tenantId, ...r }));
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(env, "NetLens: resumo semanal de SLA", texto, emailPara),
    );
  }
  await Promise.allSettled(promessas);
}

/** Aviso de automação/escalonamento ao provedor (webhook/e-mail configurados). */
export async function avisarEventoAutomacao(
  env: Env,
  alvo: { tenantId: number; tipo: string; protocolo: string; detalhe: string },
): Promise<void> {
  const tenant = await buscarTenantPorId(env.DB, alvo.tenantId).catch(() => null);
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(
      postJson(webhookUrl, {
        tipo: alvo.tipo,
        tenantId: alvo.tenantId,
        protocolo: alvo.protocolo,
        detalhe: alvo.detalhe,
      }),
    );
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(
        env,
        `NetLens: ${alvo.tipo} — ${alvo.protocolo}`,
        `${alvo.detalhe}\nChamado ${alvo.protocolo}.`,
        emailPara,
      ),
    );
  }
  await Promise.allSettled(promessas);
}

/** Resumo diário ao provedor: visitas vencidas / não produtivas sem retomada. */
export async function avisarVisitasPrecisando(
  env: Env,
  aviso: {
    tenantId: number;
    itens: {
      protocolo: string | null;
      codigoContrato: string | null;
      tecnico: string;
      janelaFim: string;
      motivoPrecisa: string;
    }[];
  },
): Promise<void> {
  if (!aviso.itens.length) return;
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const vencidas = aviso.itens.filter((i) => i.motivoPrecisa === "vencida").length;
  const naoProdutivas = aviso.itens.length - vencidas;
  const linhas = aviso.itens.slice(0, 10).map((i) => {
    const rotulo = i.motivoPrecisa === "vencida" ? "vencida sem realização" : "não produtiva";
    return `- ${i.protocolo || "?"} (${i.codigoContrato || "?"}) · ${i.tecnico} · janela até ${new Date(i.janelaFim).toLocaleString("pt-BR")} · ${rotulo}`;
  });
  const texto =
    `NetLens: ${aviso.itens.length} visita(s) precisam de (re)agendamento ` +
    `(${vencidas} vencida(s), ${naoProdutivas} nao produtiva(s) sem retomada):\n` +
    linhas.join("\n") +
    (aviso.itens.length > 10 ? `\n… e mais ${aviso.itens.length - 10} na Agenda do painel.` : "");
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(
      postJson(webhookUrl, {
        tipo: "visitas_precisando_reagendar",
        tenantId: aviso.tenantId,
        total: aviso.itens.length,
        vencidas,
        naoProdutivas,
        itens: aviso.itens.slice(0, 50),
      }),
    );
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(
        env,
        `NetLens: ${aviso.itens.length} visita(s) precisando reagendar`,
        texto,
        emailPara,
      ),
    );
  }
  const whatsappPara = tenant?.alerta_whatsapp_to?.trim() || env.ALERTA_WHATSAPP_TO;
  if (whatsappConfigurado(env, whatsappPara)) {
    const base = env.WHATSAPP_API_URL?.trim()
      ? env.WHATSAPP_API_URL
      : "https://graph.facebook.com/v21.0";
    promessas.push(
      postJson(
        `${base.replace(/\/$/, "")}/${env.WHATSAPP_PHONE_ID}/messages`,
        {
          messaging_product: "whatsapp",
          to: whatsappPara,
          type: "text",
          text: { body: texto },
        },
        { authorization: `Bearer ${env.WHATSAPP_API_TOKEN}` },
      ),
    );
  }
  await Promise.allSettled(promessas);
}

/** Aviso ao provedor: mensalidade vencendo ou vencida (Cron). */
export async function avisarAssinaturaVencendo(
  env: Env,
  aviso: {
    tenantId: number;
    nome: string;
    status: string;
    expiraEm: string;
  },
): Promise<void> {
  const tenant = await buscarTenantPorId(env.DB, aviso.tenantId).catch(() => null);
  const quando = new Date(aviso.expiraEm).toLocaleString("pt-BR");
  const vencida = new Date(aviso.expiraEm).getTime() < Date.now();
  const texto =
    `NetLens: a mensalidade do provedor ${aviso.nome} ` +
    (vencida ? `venceu em ${quando}.` : `vence em ${quando}.`) +
    ` Pague em Minha assinatura para evitar o bloqueio do atendimento.`;
  const promessas: Promise<void>[] = [];
  const webhookUrl = tenant?.webhook_url?.trim() || env.WEBHOOK_URL;
  if (webhookUrl) {
    promessas.push(
      postJson(webhookUrl, {
        tipo: "assinatura_vencendo",
        tenantId: aviso.tenantId,
        status: aviso.status,
        expiraEm: aviso.expiraEm,
      }),
    );
  }
  const emailPara = tenant?.alerta_email_to?.trim() || undefined;
  if (emailConfigurado(env, emailPara)) {
    promessas.push(
      enviarEmailTexto(env, "NetLens: mensalidade vencendo", texto, emailPara),
    );
  }
  const whatsappPara = tenant?.alerta_whatsapp_to?.trim() || env.ALERTA_WHATSAPP_TO;
  if (whatsappConfigurado(env, whatsappPara)) {
    const base = env.WHATSAPP_API_URL?.trim() ? env.WHATSAPP_API_URL : "https://graph.facebook.com/v21.0";
    promessas.push(
      postJson(
        `${base.replace(/\/$/, "")}/${env.WHATSAPP_PHONE_ID}/messages`,
        { messaging_product: "whatsapp", to: whatsappPara, type: "text", text: { body: texto } },
        { authorization: `Bearer ${env.WHATSAPP_API_TOKEN}` },
      ),
    );
  }
  await Promise.allSettled(promessas);
}
