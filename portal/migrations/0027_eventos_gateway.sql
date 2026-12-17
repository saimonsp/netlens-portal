-- Hardening do webhook de assinaturas, agnóstico de gateway (comparativo em
-- docs/comparativo-gateways.md): os gateways entregam eventos "at least once"
-- e fora de ordem, então guardamos o id de cada evento (idempotência) e o
-- instante do último evento aplicado ao tenant (para descartar eventos velhos).

CREATE TABLE eventos_gateway (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gateway TEXT NOT NULL,
  event_id TEXT NOT NULL,
  tenant_id INTEGER,
  recebido_em TEXT NOT NULL,
  UNIQUE (gateway, event_id)
);

CREATE INDEX idx_eventos_gateway_tenant ON eventos_gateway (tenant_id, recebido_em);

ALTER TABLE tenants ADD COLUMN gateway_evento_em TEXT;
