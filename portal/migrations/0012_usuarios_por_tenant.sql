-- Fase D1b: e-mail único POR TENANT (decisão 2026-12-14).
-- A 0009 criou usuarios.email com UNIQUE global; recria a tabela com
-- UNIQUE(tenant_id, email). Sessões/tokens apontam para usuarios por
-- nome de tabela e seguem válidos após o rename (ids preservados).
-- Também adiciona o segredo do coletor por tenant (NULL = usa o
-- EQUIPAMENTOS_SECRET global do Worker, comportamento atual).

CREATE TABLE usuarios_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'atendente' CHECK (papel IN ('admin', 'atendente')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, email)
);

INSERT INTO usuarios_new
  (id, nome, email, senha_hash, papel, ativo, criado_em, atualizado_em, tenant_id)
SELECT id, nome, email, senha_hash, papel, ativo, criado_em, atualizado_em, tenant_id
  FROM usuarios;

-- Filhos de usuarios (FK ligada no D1): sem apagar antes, o DROP falha.
-- Efeito aceito da migração: sessões e tokens de recuperação em aberto
-- são encerrados; todo mundo entra de novo.
DELETE FROM sessoes;
DELETE FROM tokens_recuperacao;

DROP TABLE usuarios;
ALTER TABLE usuarios_new RENAME TO usuarios;

ALTER TABLE tenants ADD COLUMN equipamentos_secret TEXT;
CREATE UNIQUE INDEX idx_tenants_equip_secret
  ON tenants(equipamentos_secret) WHERE equipamentos_secret IS NOT NULL;
