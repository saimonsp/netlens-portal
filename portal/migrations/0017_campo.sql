-- Fase E2: registros de campo coletados offline pelo técnico e
-- sincronizados depois; entram como 'pendente' e só viram registro
-- oficial após aprovação do atendente. client_uuid idempotente por
-- tenant: reenviar o mesmo registro nunca duplica.

CREATE TABLE IF NOT EXISTS registros_campo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  client_uuid TEXT NOT NULL,
  codigo_contrato TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'visita',
  leitura TEXT,
  observacao TEXT,
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovado', 'rejeitado')),
  criado_em TEXT NOT NULL,
  decidido_em TEXT,
  decidido_por TEXT,
  UNIQUE (tenant_id, client_uuid)
);

CREATE INDEX idx_campo_tenant_status ON registros_campo(tenant_id, status, criado_em DESC);
