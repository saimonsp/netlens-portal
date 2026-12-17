import { DIAS_RETENCAO } from "./config";
import type { Env } from "./env";

/** Data de corte (ISO) para a retenção: criado antes disso é excluído. */
export function dataDeCorte(dias: number, agora: Date = new Date()): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

/**
 * Exclui chamados criados há mais de DIAS_RETENCAO dias: primeiro os
 * arquivos no R2 (fotos e anexos), depois TODAS as linhas filhas
 * (timeline, auditoria, visitas, coletas, registros de campo) e o
 * chamado no D1. Artigos da KB só perdem o vínculo (chamado_id = NULL).
 * Chamados com link ainda vigente também saem se já passaram do prazo
 * (o prazo é da criação).
 */
export async function limparChamadosAntigos(
  env: Env,
  agora: Date = new Date(),
  diasRetencao: number = DIAS_RETENCAO,
  tenantId = 1,
): Promise<{ chamadosRemovidos: number; fotosRemovidas: number }> {
  const corte = dataDeCorte(diasRetencao, agora);
  const { results } = await env.DB.prepare(
    "SELECT id FROM chamados WHERE criado_em < ? AND tenant_id = ? ORDER BY criado_em ASC LIMIT 200",
  )
    .bind(corte, tenantId)
    .all<{ id: number }>();
  const ids = results.map((r) => r.id);
  if (ids.length === 0) return { chamadosRemovidos: 0, fotosRemovidas: 0 };

  const placeholders = ids.map(() => "?").join(", ");
  const [{ results: fotos }, { results: anexos }] = await Promise.all([
    env.DB.prepare(`SELECT r2_key FROM fotos WHERE chamado_id IN (${placeholders})`)
      .bind(...ids)
      .all<{ r2_key: string }>(),
    env.DB.prepare(`SELECT r2_key FROM anexos_chamado WHERE chamado_id IN (${placeholders})`)
      .bind(...ids)
      .all<{ r2_key: string }>(),
  ]);
  const chaves = [...fotos.map((f) => f.r2_key), ...anexos.map((a) => a.r2_key)].filter(Boolean);
  if (chaves.length > 0) {
    await env.PHOTOS.delete(chaves);
  }

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM fotos WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM anexos_chamado WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM resultados_testes WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM submissoes WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM fechamentos WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM eventos_chamado WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM auditoria WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM visitas_tecnicas WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM coletas_tecnicas WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM registros_campo WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`UPDATE artigos_kb SET chamado_id = NULL WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM chamados WHERE id IN (${placeholders})`).bind(...ids),
  ]);

  return { chamadosRemovidos: ids.length, fotosRemovidas: chaves.length };
}

/**
 * Exclui registros de campo criados há mais de DIAS_RETENCAO dias
 * (decididos ou ainda pendentes): primeiro a foto no R2, depois a linha.
 * Registros ligados a chamados já saem pela limpeza de chamados acima;
 * aqui pegam os avulsos e os que envelheceram no caminho.
 */
export async function limparRegistrosCampoAntigos(
  env: Env,
  agora: Date = new Date(),
  diasRetencao: number = DIAS_RETENCAO,
  tenantId = 1,
): Promise<{ registrosRemovidos: number; fotosRemovidas: number }> {
  const corte = dataDeCorte(diasRetencao, agora);
  const { results } = await env.DB.prepare(
    "SELECT id, foto_r2_key FROM registros_campo WHERE criado_em < ? AND tenant_id = ? ORDER BY criado_em ASC LIMIT 200",
  )
    .bind(corte, tenantId)
    .all<{ id: number; foto_r2_key: string | null }>();
  if (results.length === 0) return { registrosRemovidos: 0, fotosRemovidas: 0 };

  const chaves = results.map((r) => r.foto_r2_key).filter((c): c is string => !!c);
  if (chaves.length > 0) {
    await env.PHOTOS.delete(chaves);
  }
  const placeholders = results.map(() => "?").join(", ");
  await env.DB.prepare(`DELETE FROM registros_campo WHERE id IN (${placeholders})`)
    .bind(...results.map((r) => r.id))
    .run();
  return { registrosRemovidos: results.length, fotosRemovidas: chaves.length };
}

/** Retenção dos eventos de gateway (idempotência/histórico do webhook). */
export const DIAS_RETENCAO_EVENTOS = 180;

/**
 * Remove eventos de gateway recebidos há mais de `diasRetencao` dias.
 * Sem isso a tabela eventos_gateway cresce para sempre. Uma reentrega
 * tardia (após a retenção) pode ser reprocessada; o Asaas retenta por
 * horas, não meses.
 */
export async function limparEventosGatewayAntigos(
  db: D1Database,
  agora: Date = new Date(),
  diasRetencao: number = DIAS_RETENCAO_EVENTOS,
): Promise<number> {
  const corte = dataDeCorte(diasRetencao, agora);
  const r = await db.prepare("DELETE FROM eventos_gateway WHERE recebido_em < ?").bind(corte).run();
  return r.meta.changes ?? 0;
}

/**
 * Grava/atualiza os agregados por dia (total, fechados, enviados,
 * distribuição de diagnóstico) — esse histórico sobrevive à exclusão de
 * 30 dias e alimenta tendência e o relatório mensal.
 */
export async function registrarMetricasDiarias(
  env: Env,
  agora: Date = new Date(),
  tenantId = 1,
): Promise<number> {
  const [chamadosRes, subsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT substr(criado_em, 1, 10) AS dia, COUNT(*) AS total,
              SUM(CASE WHEN status = 'fechado' THEN 1 ELSE 0 END) AS fechados,
              SUM(CASE WHEN status = 'enviado' THEN 1 ELSE 0 END) AS enviados
         FROM chamados WHERE tenant_id = ? GROUP BY dia`,
    )
      .bind(tenantId)
      .all<{ dia: string; total: number; fechados: number | null; enviados: number | null }>(),
    env.DB.prepare(
      "SELECT substr(criado_em, 1, 10) AS dia, diagnostico_json FROM submissoes WHERE tenant_id = ?",
    )
      .bind(tenantId)
      .all<{ dia: string; diagnostico_json: string | null }>(),
  ]);

  const diagPorDia = new Map<string, Record<string, number>>();
  for (const s of subsRes.results) {
    if (!s.diagnostico_json) continue;
    try {
      const d = JSON.parse(s.diagnostico_json) as { codigo?: string };
      if (!d.codigo) continue;
      if (!diagPorDia.has(s.dia)) diagPorDia.set(s.dia, {});
      const dist = diagPorDia.get(s.dia)!;
      dist[d.codigo] = (dist[d.codigo] ?? 0) + 1;
    } catch {
      // diagnóstico ilegível não entra no agregado
    }
  }

  const atualizado = agora.toISOString();
  const statements = chamadosRes.results.map((r) =>
    env.DB.prepare(
      `INSERT INTO metricas_diarias (dia, tenant_id, payload, atualizado_em) VALUES (?, ?, ?, ?)
       ON CONFLICT(dia, tenant_id) DO UPDATE SET payload = excluded.payload, atualizado_em = excluded.atualizado_em`,
    ).bind(
      r.dia,
      tenantId,
      JSON.stringify({
        total: r.total,
        fechados: r.fechados ?? 0,
        enviados: r.enviados ?? 0,
        diagnostico: diagPorDia.get(r.dia) ?? {},
      }),
      atualizado,
    ),
  );
  if (statements.length) await env.DB.batch(statements);
  return chamadosRes.results.length;
}
