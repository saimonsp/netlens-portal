-- Etapa 6 (melhorias operacionais): bairro do chamado e causa RADIO-01.
-- O bairro permite identificar regiões com mais problemas (ex.: rompimento
-- de fibra); RADIO-01 deixa de esconder o sinal de rádio dentro de "outra"/INC-01.

ALTER TABLE chamados ADD COLUMN bairro TEXT;

CREATE TABLE fechamentos_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamado_id INTEGER NOT NULL UNIQUE REFERENCES chamados(id),
  causa_real TEXT NOT NULL CHECK (causa_real IN (
    'FIBRA-01', 'APAR-01', 'ENTR-01', 'WIFI-01', 'WIFI-02', 'RADIO-01', 'INC-01',
    'outra', 'nao_identificada'
  )),
  numero_mensagens INTEGER NOT NULL CHECK (numero_mensagens >= 0),
  resumo_ajudou TEXT NOT NULL CHECK (resumo_ajudou IN ('sim', 'parcial', 'nao')),
  fechado_em TEXT NOT NULL
);

INSERT INTO fechamentos_new
  (id, chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em)
SELECT id, chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em
  FROM fechamentos;

DROP TABLE fechamentos;
ALTER TABLE fechamentos_new RENAME TO fechamentos;
CREATE INDEX idx_fechamentos_chamado ON fechamentos(chamado_id);
