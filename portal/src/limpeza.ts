import { DIAS_RETENCAO } from "./config";
import type { Env } from "./env";

/** Data de corte (ISO) para a retenção: criado antes disso é excluído. */
export function dataDeCorte(dias: number, agora: Date = new Date()): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

/**
 * Exclui chamados criados há mais de DIAS_RETENCAO dias: primeiro as fotos
 * no R2, depois as linhas filhas e o chamado no D1. Chamados com link ainda
 * vigente também saem se já passaram do prazo (o prazo é da criação).
 */
export async function limparChamadosAntigos(
  env: Env,
  agora: Date = new Date(),
): Promise<{ chamadosRemovidos: number; fotosRemovidas: number }> {
  const corte = dataDeCorte(DIAS_RETENCAO, agora);
  const { results } = await env.DB.prepare(
    "SELECT id FROM chamados WHERE criado_em < ? ORDER BY criado_em ASC LIMIT 200",
  )
    .bind(corte)
    .all<{ id: number }>();
  const ids = results.map((r) => r.id);
  if (ids.length === 0) return { chamadosRemovidos: 0, fotosRemovidas: 0 };

  const placeholders = ids.map(() => "?").join(", ");
  const { results: fotos } = await env.DB.prepare(
    `SELECT r2_key FROM fotos WHERE chamado_id IN (${placeholders})`,
  )
    .bind(...ids)
    .all<{ r2_key: string }>();
  const chaves = fotos.map((f) => f.r2_key);
  if (chaves.length > 0) {
    await env.PHOTOS.delete(chaves);
  }

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM fotos WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM resultados_testes WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM submissoes WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM fechamentos WHERE chamado_id IN (${placeholders})`).bind(...ids),
    env.DB.prepare(`DELETE FROM chamados WHERE id IN (${placeholders})`).bind(...ids),
  ]);

  return { chamadosRemovidos: ids.length, fotosRemovidas: chaves.length };
}
