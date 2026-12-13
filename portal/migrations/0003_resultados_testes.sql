-- Etapa 3: resultados dos testes opcionais de velocidade por chamado.

CREATE TABLE IF NOT EXISTS resultados_testes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('cabo', 'wifi_lado', 'wifi_comodo')),
  download_mbps REAL NOT NULL,
  upload_mbps REAL NOT NULL,
  latencia_ms REAL NOT NULL,
  jitter_ms REAL NOT NULL,
  fora_da_rede INTEGER NOT NULL DEFAULT 0 CHECK (fora_da_rede IN (0, 1)),
  asn_origem INTEGER,
  criado_em TEXT NOT NULL,
  UNIQUE (chamado_id, tipo)
);

CREATE INDEX IF NOT EXISTS idx_resultados_chamado ON resultados_testes(chamado_id);
