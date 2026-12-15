-- Finalização só após confirmação do cliente (Fase F4):
-- o atendente solicita a confirmação (gera link novo de acompanhamento)
-- e o cliente responde se o problema foi resolvido. Status continua
-- 'enviado' até o fechamento — a confirmação é estado derivado destas
-- colunas, sem mexer no CHECK de status da 0001.

ALTER TABLE chamados ADD COLUMN confirmacao_solicitada_em TEXT;
ALTER TABLE chamados ADD COLUMN confirmacao_resolvido INTEGER
  CHECK (confirmacao_resolvido IS NULL OR confirmacao_resolvido IN (0, 1));
ALTER TABLE chamados ADD COLUMN confirmacao_comentario TEXT;
ALTER TABLE chamados ADD COLUMN confirmacao_em TEXT;
-- Prazo do cliente confirmar (72h da solicitação): vencido sem resposta,
-- o Cron encerra o chamado automaticamente (motivo em finalizacao_motivo).
ALTER TABLE chamados ADD COLUMN confirmacao_expira_em TEXT;
ALTER TABLE chamados ADD COLUMN confirmacao_avisada_em TEXT;
ALTER TABLE chamados ADD COLUMN finalizacao_motivo TEXT;
