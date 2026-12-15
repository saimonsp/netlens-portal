-- Fase 2 do atendimento em campo: foto do equipamento coletada offline
-- no aparelho e enviada na sincronização, guardada no R2 (bucket de
-- fotos) com a chave nesta coluna.

ALTER TABLE registros_campo ADD COLUMN foto_r2_key TEXT;
