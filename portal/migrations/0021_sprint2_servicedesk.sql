-- Sprint 2 do gap service desk:
--  * classificação do chamado (tipo/categoria/subcategoria/tags)
--  * pausa do SLA enquanto aguarda confirmação do cliente
--  * categorias configuráveis por tenant
--  * agenda de visitas técnicas
--  * artigos de base de conhecimento (vínculo opcional com chamado)

ALTER TABLE chamados ADD COLUMN tipo TEXT NOT NULL DEFAULT 'incidente'
  CHECK (tipo IN ('incidente', 'requisicao', 'informacao'));
ALTER TABLE chamados ADD COLUMN categoria TEXT;
ALTER TABLE chamados ADD COLUMN subcategoria TEXT;
ALTER TABLE chamados ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE chamados ADD COLUMN sla_pausado_em TEXT;

CREATE TABLE IF NOT EXISTS categorias_tenant (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  categoria TEXT NOT NULL,
  subcategoria TEXT NOT NULL DEFAULT '',
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  UNIQUE (tenant_id, categoria, subcategoria)
);

CREATE TABLE IF NOT EXISTS visitas_tecnicas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id),
  tecnico TEXT NOT NULL,
  janela_inicio TEXT NOT NULL,
  janela_fim TEXT NOT NULL,
  observacao TEXT,
  status TEXT NOT NULL DEFAULT 'agendada'
    CHECK (status IN ('agendada', 'concluida', 'cancelada')),
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE INDEX idx_visitas_tenant_inicio ON visitas_tecnicas(tenant_id, janela_inicio);

CREATE TABLE IF NOT EXISTS artigos_kb (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  titulo TEXT NOT NULL,
  conteudo TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  chamado_id INTEGER REFERENCES chamados(id),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_por TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE INDEX idx_kb_tenant_titulo ON artigos_kb(tenant_id, titulo);
