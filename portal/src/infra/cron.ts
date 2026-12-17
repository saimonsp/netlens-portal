import type { Env } from "../env";
import {
  limparChamadosAntigos,
  limparEventosGatewayAntigos,
  limparRegistrosCampoAntigos,
  registrarMetricasDiarias,
} from "../limpeza";
import { aplicarBloqueios } from "../application/assinatura";
import { reconciliarAssinaturasAsaas } from "../application/reconciliacao-asaas";
import { resolverConfigAsaas } from "./asaas-client";
import { executarAutomacoes } from "../application/automacoes";
import {
  finalizarConfirmacoesExpiradas,
  listarConfirmacoesParaLembrete,
} from "../application/confirmacao";
import {
  listarSLAVencendo,
  marcarConfirmacaoAvisada,
  marcarSLAAvisado,
  resumoSLA,
} from "./chamado-write-repository";
import {
  avisarConfirmacaoPendente,
  avisarResumoSLA,
  avisarEventoAutomacao,
  avisarSLAVencendo,
  avisarAssinaturaVencendo,
  avisarVisitasPrecisando,
  enviarEmailTexto,
  montarTextoRelatorio,
} from "../notificacao";
import { visitasPrecisandoReagendar } from "../application/servicedesk";
import { reprocessarEntregasWebhook } from "../application/webhooks";
import { limparLimitesAntigos } from "./limite-repository";
import {
  listarAssinaturasParaAviso,
  listarTenantsAtivos,
  marcarAssinaturaAvisada,
} from "./tenant-repository";
import { limparSessoesETokensVencidos } from "./usuario-repository";

/**
 * Job do Cron diário (Fase C5): limpeza de sessões/tokens vencidos,
 * métricas diárias, retenção de chamados/fotos e relatório mensal por
 * e-mail. Cada etapa é independente (try/catch próprio, como antes) e
 * o instante de referência entra por parâmetro — quem chama decide o
 * relógio.
 */

export interface ResultadoCron {
  sessoesOk: boolean;
  metricasDias: number | null;
  limpeza: {
    chamadosRemovidos: number;
    fotosRemovidas: number;
    registrosCampoRemovidos: number;
    fotosCampoRemovidas: number;
  } | null;
  visitasPrecisandoReagendar: number | null;
  webhooksReenviados: number | null;
  relatorioEnviado: boolean;
}

export async function executarCron(env: Env, agora: Date): Promise<ResultadoCron> {
  const resultado: ResultadoCron = {
    sessoesOk: false,
    metricasDias: null,
    limpeza: null,
    visitasPrecisandoReagendar: null,
    webhooksReenviados: null,
    relatorioEnviado: false,
  };

  try {
    await limparSessoesETokensVencidos(
      env.DB,
      agora.toISOString(),
      new Date(agora.getTime() - 7 * 86_400_000).toISOString(),
    );
    console.log("cron sessoes: expiradas removidas");
    resultado.sessoesOk = true;
  } catch (e) {
    console.error("cron sessoes: erro", e);
  }

  const tenants = await listarTenantsAtivos(env.DB).catch(() => []);

  try {
    const ate = new Date(agora.getTime() + 4 * 3600_000).toISOString();
    let avisados = 0;
    for (const tenant of tenants) {
      const vencendo = await listarSLAVencendo(env.DB, tenant.id, agora.toISOString(), ate);
      for (const c of vencendo) {
        await avisarSLAVencendo(env, { tenantId: tenant.id, protocolo: c.protocolo, prazoEm: c.prazoEm });
        await marcarSLAAvisado(env.DB, c.id, tenant.id, agora.toISOString());
        avisados++;
      }
    }
    if (avisados > 0) {
      console.log(`cron sla: ${avisados} aviso(s) de prazo vencendo`);
    }
  } catch (e) {
    console.error("cron sla: erro", e);
  }

  try {
    const bloqueados = await aplicarBloqueios(env.DB, agora);
    if (bloqueados > 0) {
      console.log(`cron assinaturas: ${bloqueados} bloqueio(s) aplicado(s)`);
    }
  } catch (e) {
    console.error("cron assinaturas: erro", e);
  }

  try {
    const reconciliados = await reconciliarAssinaturasAsaas(
      env.DB,
      await resolverConfigAsaas(env),
      agora,
    );
    if (reconciliados > 0) {
      console.log(`cron assinaturas: ${reconciliados} reconciliado(s) com o Asaas`);
    }
  } catch (e) {
    console.error("cron assinaturas reconciliacao: erro", e);
  }

  try {
    const encerrados = await finalizarConfirmacoesExpiradas(env.DB, agora);
    if (encerrados > 0) {
      console.log(`cron confirmacoes: ${encerrados} encerrado(s) por prazo expirado`);
    }
  } catch (e) {
    console.error("cron confirmacoes: erro", e);
  }

  try {
    const pendentes = await listarConfirmacoesParaLembrete(env.DB, agora);
    for (const p of pendentes) {
      await avisarConfirmacaoPendente(env, p);
      await marcarConfirmacaoAvisada(env.DB, p.id, p.tenantId, agora.toISOString());
    }
    if (pendentes.length > 0) {
      console.log(`cron confirmacoes: ${pendentes.length} lembrete(s) de prazo enviado(s)`);
    }
  } catch (e) {
    console.error("cron confirmacoes lembrete: erro", e);
  }

  if (agora.getUTCDay() === 1) {
    try {
      const ate4h = new Date(agora.getTime() + 4 * 3600_000).toISOString();
      const corte7d = new Date(agora.getTime() - 7 * 86_400_000).toISOString();
      for (const tenant of tenants) {
        const resumo = await resumoSLA(env.DB, tenant.id, agora.toISOString(), ate4h, corte7d);
        await avisarResumoSLA(env, { tenantId: tenant.id, resumo });
      }
      console.log("cron sla: resumo semanal enviado");
    } catch (e) {
      console.error("cron sla resumo: erro", e);
    }
  }

  try {
    const doAutomacoes = await executarAutomacoes(env.DB, agora, (alvo) =>
      avisarEventoAutomacao(env, alvo),
    );
    if (doAutomacoes > 0) {
      console.log(`cron automacoes: ${doAutomacoes} acao(oes) executada(s)`);
    }
  } catch (e) {
    console.error("cron automacoes: erro", e);
  }

  try {
    let totalPrecisando = 0;
    let avisos = 0;
    for (const tenant of tenants) {
      const itens = await visitasPrecisandoReagendar(env.DB, tenant.id, agora);
      if (!itens.length) continue;
      totalPrecisando += itens.length;
      await avisarVisitasPrecisando(env, { tenantId: tenant.id, itens });
      avisos++;
    }
    resultado.visitasPrecisandoReagendar = totalPrecisando;
    if (totalPrecisando > 0) {
      console.log(
        `cron agenda: ${totalPrecisando} visita(s) precisando reagendar (${avisos} aviso(s))`,
      );
    }
  } catch (e) {
    console.error("cron agenda: erro", e);
  }

  try {
    const limite = new Date(agora.getTime() + 3 * 86_400_000).toISOString();
    const corteAviso = new Date(agora.getTime() - 20 * 3600_000).toISOString();
    const aVencer = await listarAssinaturasParaAviso(env.DB, limite, corteAviso);
    for (const tenant of aVencer) {
      await avisarAssinaturaVencendo(env, {
        tenantId: tenant.id,
        nome: tenant.nome,
        status: tenant.assinatura_status,
        expiraEm: tenant.assinatura_expira_em ?? agora.toISOString(),
      });
      await marcarAssinaturaAvisada(env.DB, tenant.id, agora.toISOString());
    }
    if (aVencer.length > 0) console.log(`cron assinaturas: ${aVencer.length} aviso(s) de vencimento`);
  } catch (e) {
    console.error("cron assinaturas aviso: erro", e);
  }

  try {
    const reenviados = await reprocessarEntregasWebhook(env, agora);
    resultado.webhooksReenviados = reenviados;
    if (reenviados > 0) console.log(`cron webhooks: ${reenviados} entrega(s) retomada(s)`);
  } catch (e) {
    console.error("cron webhooks: erro", e);
  }

  try {
    await limparLimitesAntigos(env.DB, new Date(agora.getTime() - 7 * 86_400_000).toISOString());
  } catch (e) {
    console.error("cron limites: erro", e);
  }

  try {
    let diasTotal = 0;
    for (const tenant of tenants) {
      diasTotal += await registrarMetricasDiarias(env, agora, tenant.id);
    }
    console.log(`cron metricas: ${diasTotal} dia(s) agregados`);
    resultado.metricasDias = diasTotal;
  } catch (e) {
    console.error("cron metricas: erro", e);
  }

  try {
    const diasBruto = Number.parseInt(env.RETENCAO_DIAS ?? "", 10);
    const diasRetencao =
      Number.isInteger(diasBruto) && diasBruto >= 1 ? diasBruto : undefined;
    const limpezaTotal = {
      chamadosRemovidos: 0,
      fotosRemovidas: 0,
      registrosCampoRemovidos: 0,
      fotosCampoRemovidas: 0,
    };
    for (const tenant of tenants) {
      const parcial = await limparChamadosAntigos(env, agora, diasRetencao, tenant.id);
      limpezaTotal.chamadosRemovidos += parcial.chamadosRemovidos;
      limpezaTotal.fotosRemovidas += parcial.fotosRemovidas;
      const campo = await limparRegistrosCampoAntigos(env, agora, diasRetencao, tenant.id);
      limpezaTotal.registrosCampoRemovidos += campo.registrosRemovidos;
      limpezaTotal.fotosCampoRemovidas += campo.fotosRemovidas;
    }
    const eventosRemovidos = await limparEventosGatewayAntigos(env.DB, agora);
    console.log(
      `cron limpeza: ${limpezaTotal.chamadosRemovidos} chamado(s), ${limpezaTotal.fotosRemovidas} foto(s)/anexo(s), ${limpezaTotal.registrosCampoRemovidos} registro(s) de campo (${limpezaTotal.fotosCampoRemovidas} foto(s)), ${eventosRemovidos} evento(s) de gateway removidos`,
    );
    resultado.limpeza = limpezaTotal;
  } catch (e) {
    console.error("cron limpeza: erro", e);
  }

  // Relatório mensal por e-mail no dia 1º, por tenant com destinatário.
  if (agora.getUTCDate() === 1) {
    for (const tenant of tenants) {
      const destino = tenant.alerta_email_to?.trim() || env.ALERTA_EMAIL_TO;
      if (!destino) continue;
      try {
        const { results } = await env.DB.prepare(
          "SELECT dia, payload FROM metricas_diarias WHERE tenant_id = ? ORDER BY dia DESC LIMIT 31",
        )
          .bind(tenant.id)
          .all<{ dia: string; payload: string }>();
        const linhas = results
          .map((r) => {
            try {
              const p = JSON.parse(r.payload) as { total?: number };
              return { dia: r.dia, total: p.total ?? 0 };
            } catch {
              return { dia: r.dia, total: 0 };
            }
          })
          .reverse();
        await enviarEmailTexto(
          env,
          "NetLens — relatório mensal de chamados",
          montarTextoRelatorio(linhas),
          destino,
        );
        resultado.relatorioEnviado = true;
      } catch (e) {
        console.error("cron relatorio: erro", e);
      }
    }
    if (resultado.relatorioEnviado) {
      console.log("cron relatorio: e-mail mensal enviado");
    }
  }

  return resultado;
}
