-- Etapa 8: integração com equipamentos, auditoria e histórico analítico.
-- equipamentos_snapshot: último estado coletado por contrato+tipo, enviado
-- pelo coletor do provedor (segredo compartilhado) — ver portal/coletor/.
-- auditoria: quem (Access) fez o quê no painel.
-- metricas_diarias: agregados por dia que sobrevivem à retenção de 30 dias.

CREATE TABLE IF NOT EXISTS equipamentos_snapshot (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  UNIQUE (codigo_contrato, tipo)
);
CREATE INDEX IF NOT EXISTS idx_equip_contrato ON equipamentos_snapshot(codigo_contrato);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  atendente TEXT NOT NULL,
  acao TEXT NOT NULL,
  chamado_id INTEGER REFERENCES chamados(id),
  detalhe TEXT,
  criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auditoria_criado ON auditoria(criado_em);

CREATE TABLE IF NOT EXISTS metricas_diarias (
  dia TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
