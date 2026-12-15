/**
 * Repositório D1 da operação de service desk (Sprint 3): grupos/filas,
 * problema-mestre e anexos do chamado.
 */

export interface GrupoRow {
  id: number;
  tenant_id: number;
  nome: string;
  descricao: string | null;
  ativo: number;
  criado_em: string;
}

export async function inserirGrupo(
  db: D1Database,
  dados: { tenantId: number; nome: string; descricao: string | null; agora: string },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO grupos_atendimento (tenant_id, nome, descricao, ativo, criado_em)
       VALUES (?, ?, ?, 1, ?)`,
    )
    .bind(dados.tenantId, dados.nome, dados.descricao, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarGrupos(db: D1Database, tenantId: number): Promise<GrupoRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM grupos_atendimento WHERE tenant_id = ? AND ativo = 1 ORDER BY nome",
    )
    .bind(tenantId)
    .all<GrupoRow>();
  return results;
}

export async function buscarGrupo(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<GrupoRow | null> {
  return db
    .prepare("SELECT * FROM grupos_atendimento WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<GrupoRow>();
}

export interface ProblemaRow {
  id: number;
  tenant_id: number;
  titulo: string;
  descricao: string | null;
  status: string;
  criado_por: string;
  criado_em: string;
  resolvido_em: string | null;
}

export interface ProblemaComContagem extends ProblemaRow {
  chamados_vinculados: number;
}

export async function inserirProblema(
  db: D1Database,
  dados: {
    tenantId: number;
    titulo: string;
    descricao: string | null;
    criadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO problemas (tenant_id, titulo, descricao, status, criado_por, criado_em)
       VALUES (?, ?, ?, 'aberta', ?, ?)`,
    )
    .bind(dados.tenantId, dados.titulo, dados.descricao, dados.criadoPor, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarProblemas(
  db: D1Database,
  tenantId: number,
): Promise<ProblemaComContagem[]> {
  const { results } = await db
    .prepare(
      `SELECT p.*, COUNT(c.id) AS chamados_vinculados
         FROM problemas p
         LEFT JOIN chamados c ON c.problema_id = p.id AND c.tenant_id = p.tenant_id
        WHERE p.tenant_id = ?
        GROUP BY p.id
        ORDER BY p.status ASC, p.criado_em DESC`,
    )
    .bind(tenantId)
    .all<ProblemaComContagem>();
  return results;
}

export async function buscarProblema(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<ProblemaRow | null> {
  return db
    .prepare("SELECT * FROM problemas WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<ProblemaRow>();
}

export async function vincularProblemaAoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  problemaId: number | null,
): Promise<void> {
  await db
    .prepare("UPDATE chamados SET problema_id = ? WHERE id = ? AND tenant_id = ?")
    .bind(problemaId, chamadoId, tenantId)
    .run();
}

export async function resolverProblema(
  db: D1Database,
  id: number,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE problemas SET status = 'resolvida', resolvido_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(agora, id, tenantId)
    .run();
}

export interface AnexoRow {
  id: number;
  tenant_id: number;
  chamado_id: number;
  nome: string;
  content_type: string;
  tamanho_bytes: number;
  r2_key: string;
  enviado_por: string;
  criado_em: string;
}

export async function inserirAnexo(
  db: D1Database,
  dados: {
    tenantId: number;
    chamadoId: number;
    nome: string;
    contentType: string;
    tamanhoBytes: number;
    r2Key: string;
    enviadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO anexos_chamado
         (tenant_id, chamado_id, nome, content_type, tamanho_bytes, r2_key, enviado_por, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.chamadoId,
      dados.nome,
      dados.contentType,
      dados.tamanhoBytes,
      dados.r2Key,
      dados.enviadoPor,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarAnexosDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<AnexoRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM anexos_chamado WHERE chamado_id = ? AND tenant_id = ? ORDER BY criado_em ASC",
    )
    .bind(chamadoId, tenantId)
    .all<AnexoRow>();
  return results;
}

export async function buscarAnexo(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<AnexoRow | null> {
  return db
    .prepare("SELECT * FROM anexos_chamado WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<AnexoRow>();
}
