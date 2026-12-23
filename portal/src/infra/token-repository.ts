/** Tokens de API pública e tokens do portal do cliente (hash SHA-256 no D1). */

export interface ApiTokenRow {
  id: number;
  tenant_id: number;
  nome: string;
  token_hash: string;
  escopos: string;
  ativo: number;
  ultimo_uso_em: string | null;
  criado_por: string;
  criado_em: string;
}

export async function inserirApiToken(
  db: D1Database,
  dados: {
    tenantId: number;
    nome: string;
    tokenHash: string;
    escoposJson: string;
    criadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO api_tokens (tenant_id, nome, token_hash, escopos, ativo, criado_por, criado_em)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(dados.tenantId, dados.nome, dados.tokenHash, dados.escoposJson, dados.criadoPor, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarApiTokens(db: D1Database, tenantId: number): Promise<ApiTokenRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM api_tokens WHERE tenant_id = ? ORDER BY criado_em DESC")
    .bind(tenantId)
    .all<ApiTokenRow>();
  return results;
}

export async function buscarApiTokenPorHash(
  db: D1Database,
  tokenHash: string,
): Promise<ApiTokenRow | null> {
  return db
    .prepare("SELECT * FROM api_tokens WHERE token_hash = ? AND ativo = 1")
    .bind(tokenHash)
    .first<ApiTokenRow>();
}

export async function revogarApiToken(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<void> {
  await db
    .prepare("UPDATE api_tokens SET ativo = 0 WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .run();
}

export async function excluirApiTokenRevogado(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<boolean> {
  const r = await db
    .prepare("DELETE FROM api_tokens WHERE id = ? AND tenant_id = ? AND ativo = 0")
    .bind(id, tenantId)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function tocarUsoApiToken(db: D1Database, id: number, agora: string): Promise<void> {
  await db
    .prepare("UPDATE api_tokens SET ultimo_uso_em = ? WHERE id = ?")
    .bind(agora, id)
    .run();
}

export interface PortalTokenRow {
  id: number;
  tenant_id: number;
  codigo_contrato: string;
  token_hash: string;
  expira_em: string;
  criado_por: string;
  criado_em: string;
}

export async function inserirPortalToken(
  db: D1Database,
  dados: {
    tenantId: number;
    codigoContrato: string;
    tokenHash: string;
    expiraEm: string;
    criadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO portal_tokens (tenant_id, codigo_contrato, token_hash, expira_em, criado_por, criado_em)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(dados.tenantId, dados.codigoContrato, dados.tokenHash, dados.expiraEm, dados.criadoPor, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function buscarPortalTokenPorHash(
  db: D1Database,
  tokenHash: string,
): Promise<PortalTokenRow | null> {
  return db
    .prepare("SELECT * FROM portal_tokens WHERE token_hash = ?")
    .bind(tokenHash)
    .first<PortalTokenRow>();
}
