-- Etapa 10: proteção do login, recuperação de senha e plano/bairro no coletor.

CREATE TABLE IF NOT EXISTS tentativas_login (
  email TEXT PRIMARY KEY,
  tentativas INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens_recuperacao (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  usado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_recuperacao_usuario ON tokens_recuperacao(usuario_id);

ALTER TABLE equipamentos_snapshot ADD COLUMN plano_mbps INTEGER;
ALTER TABLE equipamentos_snapshot ADD COLUMN bairro TEXT;
