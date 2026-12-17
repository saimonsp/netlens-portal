-- Configuração de integrações da plataforma editável pelo painel /admin
-- (API key/token do Asaas etc.). Os valores do banco têm precedência sobre
-- as variáveis de ambiente do Worker; segredos nunca são devolvidos pelo GET
-- (só mascarados). Ver application/integracoes-plataforma.ts.

CREATE TABLE config_plataforma (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
