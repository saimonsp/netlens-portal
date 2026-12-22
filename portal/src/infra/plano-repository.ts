/** Catálogo de planos do SaaS (preços definidos pelo admin da plataforma). */

export interface PlanoRow {
  id: number;
  codigo: string;
  nome: string;
  valor_mensal: number;
  descricao: string | null;
  ativo: number;
  ordem: number;
  criado_em: string;
  atualizado_em: string;
}

export async function listarPlanos(
  db: D1Database,
  incluirInativos = false,
): Promise<PlanoRow[]> {
  const sql = incluirInativos
    ? "SELECT * FROM planos ORDER BY ordem, nome"
    : "SELECT * FROM planos WHERE ativo = 1 ORDER BY ordem, nome";
  const { results } = await db.prepare(sql).all<PlanoRow>();
  return results;
}

export async function buscarPlanoPorCodigo(
  db: D1Database,
  codigo: string,
): Promise<PlanoRow | null> {
  return db
    .prepare("SELECT * FROM planos WHERE codigo = ?")
    .bind(codigo)
    .first<PlanoRow>();
}

export async function inserirPlano(
  db: D1Database,
  dados: {
    codigo: string;
    nome: string;
    valorMensal: number;
    descricao: string | null;
    ordem: number;
    agora: string;
  },
): Promise<number> {
  const r = await db
    .prepare(
      "INSERT INTO planos (codigo, nome, valor_mensal, descricao, ativo, ordem, criado_em, atualizado_em) VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
    )
    .bind(
      dados.codigo,
      dados.nome,
      dados.valorMensal,
      dados.descricao,
      dados.ordem,
      dados.agora,
      dados.agora,
    )
    .run();
  return Number(r.meta.last_row_id);
}

export async function atualizarPlano(
  db: D1Database,
  id: number,
  dados: {
    nome: string;
    valorMensal: number;
    descricao: string | null;
    ativo: boolean;
    ordem: number;
    agora: string;
  },
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE planos SET nome = ?, valor_mensal = ?, descricao = ?, ativo = ?, ordem = ?, atualizado_em = ? WHERE id = ?",
    )
    .bind(
      dados.nome,
      dados.valorMensal,
      dados.descricao,
      dados.ativo ? 1 : 0,
      dados.ordem,
      dados.agora,
      id,
    )
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function excluirPlano(db: D1Database, id: number): Promise<boolean> {
  const r = await db.prepare("DELETE FROM planos WHERE id = ?").bind(id).run();
  return (r.meta.changes ?? 0) > 0;
}

export async function contarTenantsComPlano(
  db: D1Database,
  codigo: string,
): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM tenants WHERE plano = ?")
    .bind(codigo)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
