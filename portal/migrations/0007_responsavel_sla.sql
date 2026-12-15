-- Etapa 7: responsável, prioridade e prazo de SLA por chamado.
-- O prazo (prazo_atendimento_em) é calculado na criação/atribuição a partir
-- da prioridade (urgente 4h, alta 8h, normal 24h, baixa 48h — ver util.ts).

ALTER TABLE chamados ADD COLUMN responsavel TEXT;
ALTER TABLE chamados ADD COLUMN prioridade TEXT NOT NULL DEFAULT 'normal'
  CHECK (prioridade IN ('baixa', 'normal', 'alta', 'urgente'));
ALTER TABLE chamados ADD COLUMN prazo_atendimento_em TEXT;
