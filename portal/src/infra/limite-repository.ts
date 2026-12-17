/**
 * Rate-limit genérico em D1 (janela fixa por chave). Usado nos endpoints
 * públicos (link do cliente, portal, webhook) além do rate-limit de login.
 */

export interface ContagemLimite {
  contagem: number;
  janelaInicio: string;
}

export async function buscarContagemLimite(
  db: D1Database,
  chave: string,
): Promise<ContagemLimite | null> {
  const row = await db
    .prepare("SELECT contagem, janela_inicio FROM limites_requisicao WHERE chave = ?")
    .bind(chave)
    .first<{ contagem: number; janela_inicio: string }>()
    .catch(() => null);
  return row ? { contagem: row.contagem, janelaInicio: row.janela_inicio } : null;
}

export async function salvarContagemLimite(
  db: D1Database,
  chave: string,
  contagem: number,
  janelaInicio: string,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO limites_requisicao (chave, contagem, janela_inicio, atualizado_em)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET
         contagem = excluded.contagem,
         janela_inicio = excluded.janela_inicio,
         atualizado_em = excluded.atualizado_em`,
    )
    .bind(chave, contagem, janelaInicio, agora)
    .run();
}

/** Remove janelas antigas (Cron) para a tabela não crescer sem limite. */
export async function limparLimitesAntigos(db: D1Database, corte: string): Promise<void> {
  await db.prepare("DELETE FROM limites_requisicao WHERE janela_inicio < ?").bind(corte).run();
}
