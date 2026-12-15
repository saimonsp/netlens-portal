-- Fase 1 do atendimento em campo guiado: o registro deixa de ser texto
-- solto e ganha vínculo com chamado/visita, resultado da visita (com
-- motivo quando não produtiva) e campos estruturados de equipamento e
-- medições. Tudo opcional para preservar os registros já sincronizados.

ALTER TABLE registros_campo ADD COLUMN chamado_id INTEGER REFERENCES chamados(id);
ALTER TABLE registros_campo ADD COLUMN visita_id INTEGER REFERENCES visitas_tecnicas(id);
ALTER TABLE registros_campo ADD COLUMN resultado TEXT
  CHECK (resultado IS NULL OR resultado IN ('realizada', 'parcial', 'nao_produtiva'));
ALTER TABLE registros_campo ADD COLUMN motivo_nao_produtiva TEXT;
ALTER TABLE registros_campo ADD COLUMN servico_executado TEXT;
ALTER TABLE registros_campo ADD COLUMN sinal_antes_dbm REAL;
ALTER TABLE registros_campo ADD COLUMN sinal_depois_dbm REAL;
ALTER TABLE registros_campo ADD COLUMN los_aceso TEXT
  CHECK (los_aceso IS NULL OR los_aceso IN ('sim', 'nao'));
ALTER TABLE registros_campo ADD COLUMN modelo_equipamento TEXT;
ALTER TABLE registros_campo ADD COLUMN serial_equipamento TEXT;
ALTER TABLE registros_campo ADD COLUMN serial_retirado TEXT;
ALTER TABLE registros_campo ADD COLUMN cliente_presente INTEGER
  CHECK (cliente_presente IS NULL OR cliente_presente IN (0, 1));
ALTER TABLE registros_campo ADD COLUMN download_local_mbps INTEGER;
ALTER TABLE registros_campo ADD COLUMN upload_local_mbps INTEGER;
ALTER TABLE registros_campo ADD COLUMN proxima_acao TEXT;
ALTER TABLE registros_campo ADD COLUMN iniciado_em TEXT;
ALTER TABLE registros_campo ADD COLUMN concluido_em TEXT;

CREATE INDEX idx_campo_tenant_chamado ON registros_campo(tenant_id, chamado_id, criado_em DESC);
