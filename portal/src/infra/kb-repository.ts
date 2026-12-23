/** Base de conhecimento por tenant (artigos de suporte). */

export interface ArtigoRow {
  id: number;
  tenant_id: number;
  titulo: string;
  conteudo: string;
  tags: string;
  chamado_id: number | null;
  ativo: number;
  criado_por: string;
  criado_em: string;
  atualizado_em: string;
}

export async function inserirArtigo(
  db: D1Database,
  dados: {
    tenantId: number;
    titulo: string;
    conteudo: string;
    tagsJson: string;
    chamadoId: number | null;
    criadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO artigos_kb
         (tenant_id, titulo, conteudo, tags, chamado_id, ativo, criado_por, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.titulo,
      dados.conteudo,
      dados.tagsJson,
      dados.chamadoId,
      dados.criadoPor,
      dados.agora,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarArtigos(
  db: D1Database,
  tenantId: number,
  busca: string | null,
): Promise<ArtigoRow[]> {
  if (busca) {
    const like = `%${busca}%`;
    const { results } = await db
      .prepare(
        `SELECT * FROM artigos_kb
          WHERE tenant_id = ? AND ativo = 1
            AND (titulo LIKE ? OR conteudo LIKE ? OR tags LIKE ?)
          ORDER BY atualizado_em DESC LIMIT 50`,
      )
      .bind(tenantId, like, like, like)
      .all<ArtigoRow>();
    return results;
  }
  const { results } = await db
    .prepare(
      "SELECT * FROM artigos_kb WHERE tenant_id = ? AND ativo = 1 ORDER BY atualizado_em DESC LIMIT 50",
    )
    .bind(tenantId)
    .all<ArtigoRow>();
  return results;
}

export async function listarArtigosDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<ArtigoRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM artigos_kb WHERE chamado_id = ? AND tenant_id = ? AND ativo = 1 ORDER BY criado_em DESC",
    )
    .bind(chamadoId, tenantId)
    .all<ArtigoRow>();
  return results;
}

export async function atualizarArtigo(
  db: D1Database,
  dados: {
    tenantId: number;
    id: number;
    titulo: string;
    conteudo: string;
    tagsJson: string;
    agora: string;
  },
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE artigos_kb SET titulo = ?, conteudo = ?, tags = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(dados.titulo, dados.conteudo, dados.tagsJson, dados.agora, dados.id, dados.tenantId)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function excluirArtigo(
  db: D1Database,
  tenantId: number,
  id: number,
): Promise<boolean> {
  const r = await db
    .prepare("DELETE FROM artigos_kb WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .run();
  return (r.meta.changes ?? 0) > 0;
}
