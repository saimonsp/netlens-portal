-- Sprint 1 do gap service desk: linha do tempo do chamado (mensagens
-- do cliente/atendente e notas internas), CSAT opcional na confirmação
-- de resolução e controle do alerta de SLA vencendo.

CREATE TABLE IF NOT EXISTS eventos_chamado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('mensagem_cliente', 'mensagem_atendente', 'nota_interna', 'sistema')),
  autor TEXT NOT NULL,
  texto TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE INDEX idx_eventos_chamado ON eventos_chamado(chamado_id, criado_em ASC);

ALTER TABLE chamados ADD COLUMN confirmacao_nota INTEGER
  CHECK (confirmacao_nota IS NULL OR confirmacao_nota BETWEEN 1 AND 5);
ALTER TABLE chamados ADD COLUMN sla_avisado_em TEXT;
