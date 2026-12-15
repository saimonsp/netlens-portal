-- Fase D1 (SaaS): tenants + tenant_id com backfill do tenant-semente.
-- Decisões (2026-12-14, ver portal/docs/plano-saas.md §2.3):
--   e-mail único POR TENANT; sem slug/domínio agora (tenant resolvido
--   pelo usuário/token; slug fica para a Fase F); Access opcional por
--   tenant (access_ativo); configuração do provedor em colunas de tenants.
--
-- tenant_id entra com DEFAULT 1: linhas existentes já nascem no tenant
-- semente e o código atual (single-tenant) segue funcionando. O
-- escopo explícito de todas as queries (e a revisão dos defaults) é a
-- fatia D3; não criar um segundo tenant antes dela.
--
-- Passo seguinte (D1b, antes do 2º tenant): recriar `usuarios` para
-- trocar o UNIQUE(email) global da 0009 por UNIQUE(tenant_id, email).
-- Por ora o índice (tenant_id, email) é não-único de propósito.

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  slug TEXT,
  asn TEXT NOT NULL DEFAULT '0',
  whatsapp_number TEXT,
  webhook_url TEXT,
  medicao_url TEXT,
  access_ativo INTEGER NOT NULL DEFAULT 0 CHECK (access_ativo IN (0, 1)),
  google_permitir_cadastro INTEGER NOT NULL DEFAULT 0
    CHECK (google_permitir_cadastro IN (0, 1)),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

INSERT INTO tenants
  (id, nome, slug, asn, whatsapp_number, webhook_url, medicao_url,
   access_ativo, google_permitir_cadastro, ativo, criado_em, atualizado_em)
VALUES
  (1, 'Provedor Teste', NULL, '0', NULL, NULL, NULL,
   0, 0, 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

ALTER TABLE chamados ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE usuarios ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessoes ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE fotos ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE submissoes ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE resultados_testes ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE fechamentos ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE equipamentos_snapshot ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE auditoria ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tentativas_login ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tokens_recuperacao ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;

CREATE INDEX idx_chamados_tenant ON chamados(tenant_id, criado_em DESC);
CREATE INDEX idx_usuarios_tenant_email ON usuarios(tenant_id, email);
CREATE INDEX idx_sessoes_tenant ON sessoes(tenant_id, usuario_id);
CREATE INDEX idx_equip_tenant_contrato ON equipamentos_snapshot(tenant_id, codigo_contrato);
CREATE INDEX idx_auditoria_tenant ON auditoria(tenant_id, criado_em DESC);
CREATE INDEX idx_fotos_tenant ON fotos(tenant_id, chamado_id);

-- metricas_diarias: PK passa a ser composta (dia, tenant_id) para o
-- histórico analítico ser por provedor. Sem FKs apontando para ela.
CREATE TABLE metricas_diarias_new (
  dia TEXT NOT NULL,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  payload TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (dia, tenant_id)
);

INSERT INTO metricas_diarias_new (dia, tenant_id, payload, atualizado_em)
SELECT dia, 1, payload, atualizado_em FROM metricas_diarias;

DROP TABLE metricas_diarias;
ALTER TABLE metricas_diarias_new RENAME TO metricas_diarias;
