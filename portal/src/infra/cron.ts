import type { Env } from "../env";
import {
  limparChamadosAntigos,
  registrarMetricasDiarias,
} from "../limpeza";
import { enviarEmailTexto, montarTextoRelatorio } from "../notificacao";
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
  limpeza: { chamadosRemovidos: number; fotosRemovidas: number } | null;
  relatorioEnviado: boolean;
}

export async function executarCron(env: Env, agora: Date): Promise<ResultadoCron> {
  const resultado: ResultadoCron = {
    sessoesOk: false,
    metricasDias: null,
    limpeza: null,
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

  try {
    const dias = await registrarMetricasDiarias(env, agora);
    console.log(`cron metricas: ${dias} dia(s) agregados`);
    resultado.metricasDias = dias;
  } catch (e) {
    console.error("cron metricas: erro", e);
  }

  try {
    const diasBruto = Number.parseInt(env.RETENCAO_DIAS ?? "", 10);
    const diasRetencao =
      Number.isInteger(diasBruto) && diasBruto >= 1 ? diasBruto : undefined;
    const limpeza = await limparChamadosAntigos(env, agora, diasRetencao);
    console.log(
      `cron limpeza: ${limpeza.chamadosRemovidos} chamado(s), ${limpeza.fotosRemovidas} foto(s) removidos`,
    );
    resultado.limpeza = limpeza;
  } catch (e) {
    console.error("cron limpeza: erro", e);
  }

  // Relatório mensal por e-mail no dia 1º (só se o e-mail estiver configurado).
  if (agora.getUTCDate() === 1 && env.ALERTA_EMAIL_TO) {
    try {
      const { results } = await env.DB.prepare(
        "SELECT dia, payload FROM metricas_diarias ORDER BY dia DESC LIMIT 31",
      ).all<{ dia: string; payload: string }>();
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
      );
      console.log("cron relatorio: e-mail mensal enviado");
      resultado.relatorioEnviado = true;
    } catch (e) {
      console.error("cron relatorio: erro", e);
    }
  }

  return resultado;
}
