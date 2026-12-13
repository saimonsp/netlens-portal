-- Etapa 1: tabela de chamados.
-- Tabelas de submissão/testes/fotos/fechamento entram nas etapas seguintes.

CREATE TABLE IF NOT EXISTS chamados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  protocolo TEXT NOT NULL UNIQUE,
  codigo_contrato TEXT NOT NULL,
  tecnologia TEXT NOT NULL CHECK (tecnologia IN ('fibra', 'radio')),
  plano_download_mbps INTEGER,
  token_hash TEXT NOT NULL UNIQUE,
  token_expira_em TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aguardando'
    CHECK (status IN ('aguardando', 'enviado', 'fechado')),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chamados_token_hash ON chamados(token_hash);
CREATE INDEX IF NOT EXISTS idx_chamados_criado_em ON chamados(criado_em);
