-- Subconjunto de amostra para o D1 local (idempotente).
-- Uso: npx wrangler d1 execute netlens-portal --local --file=scripts/seed-local.sql
-- Senha dos usuários de amostra: amostra123

-- Subconjunto de amostra para o banco local (tenant 1 já existe)
INSERT OR IGNORE INTO usuarios (id, nome, email, senha_hash, papel, ativo, criado_em, atualizado_em, tenant_id, funcao, grupo_id) VALUES
 (1,'Admin NetLens','admin@netguara.ex','pbkdf2$100000$9PHvrudVjmlXIOXABnS4Ng==$qtYbePgFYLgogBkBPA9ocuHxSbxpRMFMxG59T9DCPbw=','admin',1,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z',1,'',NULL),
 (2,'João Técnico','joao@netguara.ex','pbkdf2$100000$9PHvrudVjmlXIOXABnS4Ng==$qtYbePgFYLgogBkBPA9ocuHxSbxpRMFMxG59T9DCPbw=','atendente',1,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z',1,'',NULL),
 (3,'Maria Atendente','maria@netguara.ex','pbkdf2$100000$9PHvrudVjmlXIOXABnS4Ng==$qtYbePgFYLgogBkBPA9ocuHxSbxpRMFMxG59T9DCPbw=','atendente',1,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z',1,'',NULL);

INSERT OR IGNORE INTO problemas (id, tenant_id, titulo, descricao, status, criado_por, criado_em, resolvido_em) VALUES
 (1,1,'Rompamento OLT-SIM-01 (amostra)',NULL,'aberta','admin@netguara.ex','2026-12-10T00:00:00.000Z',NULL);

INSERT OR IGNORE INTO chamados (id, protocolo, codigo_contrato, tecnologia, plano_download_mbps, token_hash, token_expira_em, status, criado_em, atualizado_em, bairro, responsavel, prioridade, prazo_atendimento_em, tenant_id, tipo, categoria, subcategoria, tags)
VALUES
 (1,'NL-AAAA0001','1001','fibra',300,'th-aaa-0001','2027-01-01T00:00:00.000Z','aguardando','2026-12-15T08:00:00.000Z','2026-12-15T08:00:00.000Z','Centro',NULL,'normal',NULL,1,'incidente','Rede','Fibra','[]'),
 (2,'NL-BBBB0002','1002','fibra',200,'th-bbb-0002','2027-01-01T00:00:00.000Z','enviado','2026-12-16T09:00:00.000Z','2026-12-16T09:00:00.000Z','Jardins','joao@netguara.ex','alta',NULL,1,'incidente','Rede','Fibra','[]'),
 (3,'NL-CCCC0003','1003','radio',100,'th-ccc-0003','2027-01-01T00:00:00.000Z','fechado','2026-12-14T10:00:00.000Z','2026-12-14T10:00:00.000Z','Alto da Serra','maria@netguara.ex','normal',NULL,1,'incidente','Rede','Rádio','[]'),
 (4,'NL-DDDD0004','3001','fibra',500,'th-ddd-0004','2027-01-01T00:00:00.000Z','fechado','2026-12-12T08:00:00.000Z','2026-12-12T08:00:00.000Z','Centro',NULL,'normal',NULL,1,'incidente','Rede','Fibra','[]'),
 (5,'NL-EEEE0005','3002','fibra',300,'th-eee-0005','2027-01-01T00:00:00.000Z','aguardando','2026-12-18T14:00:00.000Z','2026-12-18T14:00:00.000Z','Centro',NULL,'normal',NULL,1,'incidente','Rede','Fibra','[]'),
 (6,'NL-FFFF0006','3003','radio',150,'th-fff-0006','2027-01-01T00:00:00.000Z','aguardando','2026-12-19T16:00:00.000Z','2026-12-19T16:00:00.000Z','Jardins',NULL,'normal',NULL,1,'incidente','Rede','Rádio','[]');

INSERT OR IGNORE INTO submissoes (id, chamado_id, sintoma, desde_quando, horario, afeta_todos, ja_reiniciou, luz_vermelha_los, consentimento, consentimento_versao, criado_em, diagnostico_json, tenant_id) VALUES
 (1,1,'lenta','ontem','manha',1,0,'nao',1,'1','2026-12-15T08:30:00.000Z',NULL,1),
 (2,5,'sem_internet','ha_dois_tres_dias','noite',0,1,'nao_sei',1,'1','2026-12-18T14:30:00.000Z',NULL,1);

INSERT OR IGNORE INTO visitas_tecnicas (id, tenant_id, chamado_id, tecnico, janela_inicio, janela_fim, observacao, status, criado_por, criado_em, atualizado_em, reagendada_para_id, reagendada_de_id, motivo_reagendamento) VALUES
 (1,1,1,'joao@netguara.ex','2026-12-22T09:00:00.000Z','2026-12-22T11:00:00.000Z',NULL,'concluida','joao@netguara.ex','2026-12-22T08:00:00.000Z','2026-12-22T08:00:00.000Z',NULL,NULL,NULL),
 (2,1,4,'maria@netguara.ex','2026-12-24T09:00:00.000Z','2026-12-24T11:00:00.000Z',NULL,'concluida','maria@netguara.ex','2026-12-24T08:00:00.000Z','2026-12-24T08:00:00.000Z',NULL,NULL,NULL),
 (3,1,6,'joao@netguara.ex','2026-12-26T09:00:00.000Z','2026-12-26T11:00:00.000Z',NULL,'agendada','joao@netguara.ex','2026-12-26T08:00:00.000Z','2026-12-26T08:00:00.000Z',NULL,NULL,NULL);

INSERT OR IGNORE INTO registros_campo (id, tenant_id, client_uuid, codigo_contrato, tipo, observacao, status, criado_em, chamado_id, cliente_presente) VALUES
 (1,1,'amostra-campo-01','1001','medicao','Aguardando alinhamento da antena (amostra).','pendente','2026-12-15T20:00:00.000Z',1,1),
 (2,1,'amostra-campo-02','1002','visita','Registro de visita (amostra).','pendente','2026-12-16T21:00:00.000Z',2,1);

INSERT OR IGNORE INTO artigos_kb (id, tenant_id, titulo, conteudo, tags, chamado_id, ativo, criado_por, criado_em, atualizado_em) VALUES
 (1,1,'Guia massa: Cobertura mesh','Conteúdo de amostra (massa): passos de verificação e quando abrir chamado.','["amostra"]',NULL,1,'admin@netguara.ex','2026-12-10T00:00:00.000Z','2026-12-10T00:00:00.000Z'),
 (2,1,'Como verificar OLT-SIM-01','Como verificar o rompimento do OLT-SIM-01 passo a passo (amostra).','["amostra"]',NULL,1,'admin@netguara.ex','2026-12-10T00:00:00.000Z','2026-12-10T00:00:00.000Z'),
 (3,1,'Rádio: sintomas comuns','Sintomas comuns de rádio e o que verificar primeiro (amostra).','["amostra"]',NULL,1,'admin@netguara.ex','2026-12-10T00:00:00.000Z','2026-12-10T00:00:00.000Z');

INSERT OR IGNORE INTO fechamentos (id, chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em, tenant_id) VALUES
 (1,3,'FIBRA-01',2,'sim','2026-12-15T12:00:00.000Z',1);
