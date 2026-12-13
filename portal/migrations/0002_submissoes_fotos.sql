-- Etapa 2: submissão do cliente (respostas + aceite) e fotos privadas.
-- Testes de velocidade e diagnóstico chegam nas Etapas 3/4.

CREATE TABLE IF NOT EXISTS submissoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamado_id INTEGER NOT NULL UNIQUE REFERENCES chamados(id),
  sintoma TEXT NOT NULL CHECK (sintoma IN ('sem_internet', 'lenta', 'caindo', 'um_aparelho')),
  desde_quando TEXT NOT NULL CHECK (desde_quando IN ('hoje', 'ontem', 'ha_dois_tres_dias', 'ha_mais_tempo', 'nao_sei')),
  horario TEXT NOT NULL CHECK (horario IN ('manha', 'tarde', 'noite', 'madrugada', 'qualquer', 'nao_sei')),
  afeta_todos INTEGER CHECK (afeta_todos IS NULL OR afeta_todos IN (0, 1)),
  ja_reiniciou INTEGER CHECK (ja_reiniciou IS NULL OR ja_reiniciou IN (0, 1)),
  luz_vermelha_los TEXT NOT NULL CHECK (luz_vermelha_los IN ('sim', 'nao', 'nao_sei')),
  consentimento INTEGER NOT NULL CHECK (consentimento = 1),
  consentimento_versao TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fotos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('onu', 'roteador')),
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  tamanho_bytes INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  UNIQUE (chamado_id, tipo)
);

CREATE INDEX IF NOT EXISTS idx_fotos_chamado ON fotos(chamado_id);
