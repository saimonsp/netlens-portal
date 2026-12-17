/**
 * Repositório D1 de usuários/sessões (Fase C4 da clean architecture).
 *
 * Concentra o SQL de usuarios, sessoes, tentativas_login e
 * tokens_recuperacao que vivia em auth.ts (e a limpeza de vencidos no
 * Cron de index.ts). Regras (papel, rate-limit, expiração) ficam nos
 * casos de uso em application/; aqui só persiste/lê.
 */

export interface UsuarioRow {
  funcao: string;
  grupo_id: number | null;
  id: number;
  nome: string;
  email: string;
  senha_hash: string;
  papel: string;
  ativo: number;
  criado_em: string;
  atualizado_em: string;
  tenant_id: number;
}

export interface UsuarioResumo {
  funcao: string;
  grupoId: number | null;
  id: number;
  nome: string;
  email: string;
  papel: string;
  ativo: boolean;
  criadoEm: string;
}

export function resumoUsuario(u: UsuarioRow): UsuarioResumo {
  return {
    funcao: u.funcao ?? "",
    grupoId: u.grupo_id ?? null,
    id: u.id,
    nome: u.nome,
    email: u.email,
    papel: u.papel,
    ativo: u.ativo === 1,
    criadoEm: u.criado_em,
  };
}

export async function contarUsuarios(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM usuarios")
    .first<{ n: number }>()
    .catch(() => null);
  return row?.n ?? 0;
}

/** Usuários ativos × inativos (dashboard da plataforma). */
export async function contarUsuariosPorAtivo(
  db: D1Database,
): Promise<{ ativos: number; inativos: number }> {
  const { results } = await db
    .prepare("SELECT ativo, COUNT(*) AS n FROM usuarios GROUP BY ativo")
    .all<{ ativo: number; n: number }>();
  let ativos = 0;
  let inativos = 0;
  for (const r of results) {
    if (r.ativo === 1) ativos += r.n;
    else inativos += r.n;
  }
  return { ativos, inativos };
}

export async function buscarUsuarioPorEmail(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<UsuarioRow | null> {
  return db
    .prepare("SELECT * FROM usuarios WHERE email = ? AND tenant_id = ?")
    .bind(email, tenantId)
    .first<UsuarioRow>();
}

/** E-mail sem contexto de tenant (login/Google): primeiro tenant por id. */
export async function buscarUsuarioPorEmailGlobal(
  db: D1Database,
  email: string,
): Promise<UsuarioRow | null> {
  return db
    .prepare("SELECT * FROM usuarios WHERE email = ? ORDER BY tenant_id LIMIT 1")
    .bind(email)
    .first<UsuarioRow>();
}

export async function buscarUsuarioPorId(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<UsuarioRow | null> {
  return db
    .prepare("SELECT * FROM usuarios WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<UsuarioRow>();
}

export async function buscarUsuarioAtivoPorEmail(
  db: D1Database,
  email: string,
): Promise<{ id: number; tenantId: number } | null> {
  const row = await db
    .prepare(
      "SELECT id, tenant_id FROM usuarios WHERE email = ? AND ativo = 1 ORDER BY tenant_id LIMIT 1",
    )
    .bind(email)
    .first<{ id: number; tenant_id: number }>();
  return row ? { id: row.id, tenantId: row.tenant_id } : null;
}

export interface IdentidadeUsuarioRow {
  id: number;
  nome: string;
  email: string;
  papel: string;
  tenant_id: number;
  funcao: string;
  grupo_id: number | null;
}

export async function buscarIdentidadePorEmailAtivo(
  db: D1Database,
  email: string,
): Promise<IdentidadeUsuarioRow | null> {
  return db
    .prepare("SELECT id, nome, email, papel, tenant_id, funcao, grupo_id FROM usuarios WHERE email = ? AND ativo = 1")
    .bind(email)
    .first<IdentidadeUsuarioRow>();
}

export async function listarUsuarios(
  db: D1Database,
  tenantId: number,
): Promise<UsuarioRow[]> {
  const { results } = await db
    .prepare(
      "SELECT id, nome, email, senha_hash, papel, ativo, criado_em FROM usuarios WHERE tenant_id = ? ORDER BY nome",
    )
    .bind(tenantId)
    .all<UsuarioRow>();
  return results;
}

export async function inserirUsuario(
  db: D1Database,
  dados: {
    nome: string;
    email: string;
    senhaHash: string;
    papel: string;
    funcao: string;
    grupoId: number | null;
    tenantId: number;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      "INSERT INTO usuarios (nome, email, senha_hash, papel, ativo, criado_em, atualizado_em, tenant_id, funcao, grupo_id) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)",
    )
    .bind(dados.nome, dados.email, dados.senhaHash, dados.papel, dados.agora, dados.agora, dados.tenantId, dados.funcao, dados.grupoId)
    .run();
  return Number(inserido.meta.last_row_id);
}

/** UPDATE dinâmico já montado pelo caso de uso (campos/valores com `?`). */
export async function atualizarUsuario(
  db: D1Database,
  id: number,
  tenantId: number,
  campos: string[],
  valores: unknown[],
): Promise<void> {
  await db
    .prepare(`UPDATE usuarios SET ${campos.join(", ")} WHERE id = ? AND tenant_id = ?`)
    .bind(...valores, tenantId)
    .run();
}

export async function atualizarSenha(
  db: D1Database,
  id: number,
  tenantId: number,
  senhaHash: string,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE usuarios SET senha_hash = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?")
    .bind(senhaHash, agora, id, tenantId)
    .run();
}

// ---- Sessões ----------------------------------------------------------------

export async function criarSessao(
  db: D1Database,
  dados: { tokenHash: string; usuarioId: number; tenantId: number; agora: string; expiraEm: string },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO sessoes (token_hash, usuario_id, criado_em, expira_em, ultimo_acesso_em, tenant_id) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(dados.tokenHash, dados.usuarioId, dados.agora, dados.expiraEm, dados.agora, dados.tenantId)
    .run();
}

export async function buscarIdentidadePorSessao(
  db: D1Database,
  tokenHash: string,
  agora: string,
): Promise<IdentidadeUsuarioRow | null> {
  return db
    .prepare(
      `SELECT u.id, u.nome, u.email, u.papel, u.tenant_id, u.funcao, u.grupo_id
         FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.token_hash = ? AND s.expira_em > ? AND u.ativo = 1`,
    )
    .bind(tokenHash, agora)
    .first<IdentidadeUsuarioRow>();
}

export async function registrarAcessoSessao(
  db: D1Database,
  tokenHash: string,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE sessoes SET ultimo_acesso_em = ? WHERE token_hash = ?")
    .bind(agora, tokenHash)
    .run();
}

export async function destruirSessao(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare("DELETE FROM sessoes WHERE token_hash = ?").bind(tokenHash).run();
}

/** Apaga sessões do usuário; com `excetoTokenHash`, mantém a sessão atual. */
export async function apagarSessoesDoUsuario(
  db: D1Database,
  usuarioId: number,
  tenantId: number,
  excetoTokenHash?: string,
): Promise<void> {
  if (excetoTokenHash) {
    await db
      .prepare("DELETE FROM sessoes WHERE usuario_id = ? AND tenant_id = ? AND token_hash != ?")
      .bind(usuarioId, tenantId, excetoTokenHash)
      .run();
  } else {
    await db
      .prepare("DELETE FROM sessoes WHERE usuario_id = ? AND tenant_id = ?")
      .bind(usuarioId, tenantId)
      .run();
  }
}

// ---- Rate-limit do login -----------------------------------------------------

export async function buscarTentativasLogin(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<{ tentativas: number; atualizadoEm: string } | null> {
  const row = await db
    .prepare("SELECT tentativas, atualizado_em FROM tentativas_login WHERE email = ? AND tenant_id = ?")
    .bind(email, tenantId)
    .first<{ tentativas: number; atualizado_em: string }>()
    .catch(() => null);
  return row ? { tentativas: row.tentativas, atualizadoEm: row.atualizado_em } : null;
}

export async function registrarTentativaLogin(
  db: D1Database,
  email: string,
  tenantId: number,
  tentativas: number,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO tentativas_login (email, tenant_id, tentativas, atualizado_em) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET tentativas = excluded.tentativas, atualizado_em = excluded.atualizado_em`,
    )
    .bind(email, tenantId, tentativas, agora)
    .run();
}

export async function limparTentativasLogin(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<void> {
  await db
    .prepare("DELETE FROM tentativas_login WHERE email = ? AND tenant_id = ?")
    .bind(email, tenantId)
    .run();
}

// ---- Recuperação de senha ----------------------------------------------------

export async function inserirTokenRecuperacao(
  db: D1Database,
  dados: { tokenHash: string; usuarioId: number; tenantId: number; agora: string; expiraEm: string },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO tokens_recuperacao (token_hash, usuario_id, criado_em, expira_em, tenant_id) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(dados.tokenHash, dados.usuarioId, dados.agora, dados.expiraEm, dados.tenantId)
    .run();
}

export async function buscarTokenRecuperacao(
  db: D1Database,
  tokenHash: string,
): Promise<{ usuarioId: number; tenantId: number; expiraEm: string; usadoEm: string | null } | null> {
  const row = await db
    .prepare("SELECT * FROM tokens_recuperacao WHERE token_hash = ?")
    .bind(tokenHash)
    .first<{ usuario_id: number; tenant_id: number; expira_em: string; usado_em: string | null }>();
  return row
    ? { usuarioId: row.usuario_id, tenantId: row.tenant_id, expiraEm: row.expira_em, usadoEm: row.usado_em }
    : null;
}

/** Redefinição completa num batch: nova senha + uso único do token + derruba sessões. */
export async function aplicarRedefinicaoSenha(
  db: D1Database,
  dados: { usuarioId: number; tenantId: number; senhaHash: string; agora: string; tokenHash: string },
): Promise<void> {
  await db.batch([
    db
      .prepare("UPDATE usuarios SET senha_hash = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?")
      .bind(dados.senhaHash, dados.agora, dados.usuarioId, dados.tenantId),
    db
      .prepare("UPDATE tokens_recuperacao SET usado_em = ? WHERE token_hash = ?")
      .bind(dados.agora, dados.tokenHash),
    db.prepare("DELETE FROM sessoes WHERE usuario_id = ? AND tenant_id = ?").bind(dados.usuarioId, dados.tenantId),
  ]);
}

// ---- Limpeza (Cron) -----------------------------------------------------------

export async function limparSessoesETokensVencidos(
  db: D1Database,
  agora: string,
  corteTokensRecuperacao: string,
): Promise<void> {
  await db.prepare("DELETE FROM sessoes WHERE expira_em < ?").bind(agora).run();
  await db
    .prepare("DELETE FROM tokens_recuperacao WHERE expira_em < ? OR usado_em IS NOT NULL")
    .bind(corteTokensRecuperacao)
    .run();
}

export async function atualizarAtivoUsuario(
  db: D1Database,
  id: number,
  tenantId: number,
  ativo: boolean,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE usuarios SET ativo = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?")
    .bind(ativo ? 1 : 0, agora, id, tenantId)
    .run();
}
