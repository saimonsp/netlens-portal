-- Sprint 3 do gap service desk:
--  * grupos/filas de atendimento e função operacional do usuário
--  * problema-mestre ligando vários chamados à mesma causa raiz
--  * anexos do chamado (além das 2 fotos da triagem)
--  * configuração de SLA em horário comercial por tenant

CREATE TABLE IF NOT EXISTS grupos_atendimento (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  nome TEXT NOT NULL,
  descricao TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  UNIQUE (tenant_id, nome)
);

CREATE TABLE IF NOT EXISTS problemas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  titulo TEXT NOT NULL,
  descricao TEXT,
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'resolvida')),
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  resolvido_em TEXT
);

CREATE INDEX idx_problemas_tenant_status ON problemas(tenant_id, status, criado_em DESC);

ALTER TABLE chamados ADD COLUMN grupo_id INTEGER REFERENCES grupos_atendimento(id);
ALTER TABLE chamados ADD COLUMN problema_id INTEGER REFERENCES problemas(id);

CREATE INDEX idx_chamados_grupo ON chamados(tenant_id, grupo_id);
CREATE INDEX idx_chamados_problema ON chamados(problema_id);

ALTER TABLE usuarios ADD COLUMN funcao TEXT NOT NULL DEFAULT ''
  CHECK (funcao IN ('', 'tecnico', 'financeiro', 'visualizador'));
ALTER TABLE usuarios ADD COLUMN grupo_id INTEGER REFERENCES grupos_atendimento(id);

CREATE TABLE IF NOT EXISTS anexos_chamado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id),
  nome TEXT NOT NULL,
  content_type TEXT NOT NULL,
  tamanho_bytes INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  enviado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE INDEX idx_anexos_chamado ON anexos_chamado(chamado_id, criado_em ASC);

ALTER TABLE tenants ADD COLUMN sla_horario_inicio TEXT;
ALTER TABLE tenants ADD COLUMN sla_horario_fim TEXT;
ALTER TABLE tenants ADD COLUMN sla_dias TEXT;
ALTER TABLE tenants ADD COLUMN sla_fuso TEXT;
