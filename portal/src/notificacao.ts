import type { Env } from "./env";

/**
 * Alertas opcionais ao provedor quando o cliente envia um chamado:
 * webhook genérico, e-mail (API Resend) e WhatsApp Cloud API.
 * Tudo desligado por padrão (vars vazias) e nunca derruba o envio —
 * falhas de rede são engolidas aqui; o chamado já foi gravado.
 */

export interface AvisoNovoChamado {
  protocolo: string;
  tecnologia: string;
  codigoDiagnostico: string;
  confianca: string;
  criadoEm: string;
}

export function montarPayloadWebhook(aviso: AvisoNovoChamado): Record<string, unknown> {
  return {
    tipo: "chamado_enviado",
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
): Promise<void> {
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(corpo),
    });
  } catch {
    // Alerta é best-effort: o chamado já está gravado.
  }
}

/** Envia e-mail texto via Resend, se configurado (chave + de + para). */
export async function enviarEmailTexto(
  env: Env,
  assunto: string,
  texto: string,
): Promise<void> {
  if (!env.RESEND_API_KEY || !env.ALERTA_EMAIL_TO || !env.ALERTA_EMAIL_FROM) return;
  const url = env.RESEND_API_URL?.trim() ? env.RESEND_API_URL : "https://api.resend.com/emails";
  await postJson(
    url,
    { from: env.ALERTA_EMAIL_FROM, to: [env.ALERTA_EMAIL_TO], subject: assunto, text: texto },
    { authorization: `Bearer ${env.RESEND_API_KEY}` },
  );
}

function emailConfigurado(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY && env.ALERTA_EMAIL_TO && env.ALERTA_EMAIL_FROM);
}

function whatsappConfigurado(env: Env): boolean {
  return Boolean(env.WHATSAPP_API_TOKEN && env.WHATSAPP_PHONE_ID && env.ALERTA_WHATSAPP_TO);
}

/** Dispara webhook/e-mail/WhatsApp configurados. Com ctx, não bloqueia a resposta. */
export async function notificarNovoChamado(
  env: Env,
  ctx: ExecutionContext | undefined,
  aviso: AvisoNovoChamado,
): Promise<void> {
  const promessas: Promise<void>[] = [];
  if (env.WEBHOOK_URL) {
    promessas.push(postJson(env.WEBHOOK_URL, montarPayloadWebhook(aviso)));
  }
  if (emailConfigurado(env)) {
    promessas.push(
      enviarEmailTexto(env, `NetLens: novo chamado ${aviso.protocolo}`, montarTextoAviso(aviso)),
    );
  }
  if (whatsappConfigurado(env)) {
    const base = env.WHATSAPP_API_URL?.trim()
      ? env.WHATSAPP_API_URL
      : "https://graph.facebook.com/v21.0";
    promessas.push(
      postJson(
        `${base.replace(/\/$/, "")}/${env.WHATSAPP_PHONE_ID}/messages`,
        {
          messaging_product: "whatsapp",
          to: env.ALERTA_WHATSAPP_TO,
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
