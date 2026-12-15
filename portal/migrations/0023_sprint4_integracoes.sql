-- Sprint 4 do gap service desk:
--  * regras de automação por tenant (escalonamento/notificação)
--  * tokens de API pública por tenant (integrações ERP/CRM)
--  * tokens do portal do cliente (link mágico por contrato)
--  * controles de escalonamento/alertas no chamado

CREATE TABLE IF NOT EXISTS regras_automacao (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  nome TEXT NOT NULL,
  evento TEXT NOT NULL CHECK (evento IN ('sla_vencido', 'sem_responsavel_24h')),
  acao TEXT NOT NULL DEFAULT 'notificar' CHECK (acao IN ('notificar', 'atribuir_grupo')),
  grupo_id INTEGER REFERENCES grupos_atendimento(id),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  nome TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  escopos TEXT NOT NULL DEFAULT '["chamados:ler","chamados:criar"]',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  ultimo_uso_em TEXT,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE INDEX idx_api_tokens_hash ON api_tokens(token_hash);

CREATE TABLE IF NOT EXISTS portal_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  codigo_contrato TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE INDEX idx_portal_tokens_hash ON portal_tokens(token_hash);

ALTER TABLE chamados ADD COLUMN sla_escalado_em TEXT;
ALTER TABLE chamados ADD COLUMN sem_responsavel_avisado_em TEXT;

-- Regras padrão do tenant-semente (comportamento atual preservado).
INSERT INTO regras_automacao (tenant_id, nome, evento, acao, ativo, criado_em) VALUES
  (1, 'SLA vencido: avisar', 'sla_vencido', 'notificar', 1, '2026-12-15T00:00:00.000Z'),
  (1, 'Sem responsável há 24h: avisar', 'sem_responsavel_24h', 'notificar', 1, '2026-12-15T00:00:00.000Z');
