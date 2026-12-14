-- Coleta técnica remota (Fase G): equipamentos ativos do provedor
-- (servidores, OLTs, switches) identificados/cadastrados pelo atendente
-- e coletas solicitadas por chamado. A coleta remota em si roda no
-- coletor dentro da rede do provedor (portal/coletor), que busca as
-- pendentes e posta o resultado — o Worker não alcança a LAN.

CREATE TABLE IF NOT EXISTS equipamentos_provedor (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  identificacao TEXT NOT NULL,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'servidor'
    CHECK (tipo IN ('servidor', 'olt', 'switch', 'roteador', 'gw', 'outro')),
  endereco TEXT,
  local TEXT,
  observacao TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (tenant_id, identificacao)
);

CREATE INDEX idx_equip_prov_tenant ON equipamentos_provedor(tenant_id, nome);

CREATE TABLE IF NOT EXISTS coletas_tecnicas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  chamado_id INTEGER REFERENCES chamados(id),
  identificacao_cliente TEXT NOT NULL,
  equipamento_provedor_id INTEGER REFERENCES equipamentos_provedor(id),
  equipamento_provedor_identificacao TEXT,
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'coletado', 'erro')),
  solicitado_por TEXT NOT NULL,
  criada_em TEXT NOT NULL,
  concluida_em TEXT,
  erro TEXT,
  resultado_json TEXT
);

CREATE INDEX idx_coletas_tenant_status ON coletas_tecnicas(tenant_id, status, criada_em ASC);
CREATE INDEX idx_coletas_chamado ON coletas_tecnicas(chamado_id, criada_em DESC);
