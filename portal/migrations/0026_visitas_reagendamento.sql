-- Agenda operacional: reagendamento rastreado. A visita antiga ganha
-- reagendada_para_id (e status cancelada, exibida como "reagendada");
-- a nova visita nasce com reagendada_de_id e o motivo registrado.
-- Sem rebuild da tabela: o CHECK de status permanece o mesmo.

ALTER TABLE visitas_tecnicas ADD COLUMN reagendada_para_id INTEGER REFERENCES visitas_tecnicas(id);
ALTER TABLE visitas_tecnicas ADD COLUMN reagendada_de_id INTEGER REFERENCES visitas_tecnicas(id);
ALTER TABLE visitas_tecnicas ADD COLUMN motivo_reagendamento TEXT;
