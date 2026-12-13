-- Etapa 5: fechamento preenchido pelo atendente ao concluir o chamado.

CREATE TABLE IF NOT EXISTS fechamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamado_id INTEGER NOT NULL UNIQUE REFERENCES chamados(id),
  causa_real TEXT NOT NULL CHECK (causa_real IN (
    'FIBRA-01', 'APAR-01', 'ENTR-01', 'WIFI-01', 'WIFI-02', 'INC-01',
    'outra', 'nao_identificada'
  )),
  numero_mensagens INTEGER NOT NULL CHECK (numero_mensagens >= 0),
  resumo_ajudou TEXT NOT NULL CHECK (resumo_ajudou IN ('sim', 'parcial', 'nao')),
  fechado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fechamentos_chamado ON fechamentos(chamado_id);
