-- Etapa 31: catálogo de planos do SaaS (2026-12-22).
-- Preços são configurados pelo admin da plataforma; nada fixo no código.
-- tenants.plano guarda o código do plano (texto, sem FK para não quebrar
-- tenants antigos). valor_mensal = 0 significa "usar PLANO_VALOR_MENSAL".
CREATE TABLE planos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  valor_mensal REAL NOT NULL DEFAULT 0 CHECK (valor_mensal >= 0),
  descricao TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  ordem INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

INSERT INTO planos (codigo, nome, valor_mensal, descricao, ativo, ordem, criado_em, atualizado_em)
VALUES ('basico', 'Básico', 0, NULL, 1, 1, '2026-12-22T00:00:00.000Z', '2026-12-22T00:00:00.000Z');
