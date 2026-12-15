/** Categorias configuráveis por tenant (classificação de chamados). */

export interface CategoriaRow {
  id: number;
  tenant_id: number;
  categoria: string;
  subcategoria: string;
  ativo: number;
  criado_em: string;
}

export async function listarCategorias(
  db: D1Database,
  tenantId: number,
): Promise<CategoriaRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM categorias_tenant WHERE tenant_id = ? AND ativo = 1 ORDER BY categoria, subcategoria",
    )
    .bind(tenantId)
    .all<CategoriaRow>();
  return results;
}

export async function inserirCategoria(
  db: D1Database,
  dados: { tenantId: number; categoria: string; subcategoria: string; agora: string },
): Promise<number> {
  const inserido = await db
    .prepare(
      "INSERT INTO categorias_tenant (tenant_id, categoria, subcategoria, ativo, criado_em) VALUES (?, ?, ?, 1, ?)",
    )
    .bind(dados.tenantId, dados.categoria, dados.subcategoria, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}
