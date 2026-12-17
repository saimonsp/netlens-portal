-- Rate-limit genérico de endpoints públicos (janela fixa por chave)
-- e histórico de entregas dos webhooks de saída (com assinatura HMAC).

CREATE TABLE IF NOT EXISTS limites_requisicao (
  chave TEXT PRIMARY KEY,
  contagem INTEGER NOT NULL DEFAULT 0,
  janela_inicio TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

ALTER TABLE tenants ADD COLUMN webhook_secret TEXT;

CREATE TABLE IF NOT EXISTS webhook_entregas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  tipo TEXT NOT NULL,
  url TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'entregue', 'falhou')),
  tentativas INTEGER NOT NULL DEFAULT 0,
  ultima_tentativa_em TEXT,
  proxima_tentativa_em TEXT,
  resposta_status INTEGER,
  erro TEXT,
  criado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_entregas_tenant
  ON webhook_entregas(tenant_id, status, proxima_tentativa_em);
