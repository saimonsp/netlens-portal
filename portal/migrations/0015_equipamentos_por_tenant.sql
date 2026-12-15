-- Fase D3: equipamentos_snapshot único por (tenant_id, contrato, tipo)
-- — a UNIQUE(codigo_contrato, tipo) da 0008 era global: o snapshot do
-- tenant 2 sobrescreveria o do tenant 1. Recria a tabela no padrão das
-- anteriores. Também adiciona os destinatários de alerta por tenant
-- (e-mail/WhatsApp do provedor; segredos seguem globais no Worker).

CREATE TABLE equipamentos_snapshot_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  codigo_contrato TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('olt', 'radio', 'roteador', 'gw')),
  sinal_dbm REAL,
  nivel_optico_dbm REAL,
  los INTEGER CHECK (los IS NULL OR los IN (0, 1)),
  modelo TEXT,
  uptime_seg INTEGER,
  clientes_wifi INTEGER,
  canal_wifi INTEGER,
  origem TEXT,
  atualizado_em TEXT NOT NULL,
  plano_mbps INTEGER,
  bairro TEXT,
  UNIQUE (tenant_id, codigo_contrato, tipo)
);

INSERT INTO equipamentos_snapshot_new
  (id, tenant_id, codigo_contrato, tipo, sinal_dbm, nivel_optico_dbm, los, modelo,
   uptime_seg, clientes_wifi, canal_wifi, origem, atualizado_em, plano_mbps, bairro)
SELECT id, tenant_id, codigo_contrato, tipo, sinal_dbm, nivel_optico_dbm, los, modelo,
   uptime_seg, clientes_wifi, canal_wifi, origem, atualizado_em, plano_mbps, bairro
  FROM equipamentos_snapshot;

DROP TABLE equipamentos_snapshot;
ALTER TABLE equipamentos_snapshot_new RENAME TO equipamentos_snapshot;

CREATE INDEX idx_equip_tenant_contrato ON equipamentos_snapshot(tenant_id, codigo_contrato);

ALTER TABLE tenants ADD COLUMN alerta_email_to TEXT;
ALTER TABLE tenants ADD COLUMN alerta_whatsapp_to TEXT;
