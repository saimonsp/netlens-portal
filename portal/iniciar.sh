#!/usr/bin/env bash
# Sobe o portal NetLens localmente (http://localhost:8899/atendimento).
# Uso: ./iniciar.sh
set -euo pipefail

cd "$(dirname "$0")"
PORTA=8899
RUN_DIR=".run"
mkdir -p "$RUN_DIR"

portal_no_ar() {
  curl -fsS -m 2 "http://127.0.0.1:${PORTA}/atendimento/api/chamados" 2>/dev/null | grep -q '"chamados"'
}

if portal_no_ar; then
  echo "Portal já está rodando: http://localhost:${PORTA}/atendimento"
  exit 0
fi

# Dependências e banco local (migrations são idempotentes).
if [ ! -d node_modules ]; then
  echo "Instalando dependências (primeira vez)…"
  npm install
fi
if [ ! -f .dev.vars ]; then
  cp .dev.vars.example .dev.vars
fi
echo "Aplicando migrations locais…"
npm run db:migrate:local >/dev/null 2>&1 || npm run db:migrate:local
echo "Gerando o bundle do cliente…"
npm run build:client >/dev/null
npm run build:atendimento >/dev/null

if ss -ltn 2>/dev/null | grep -q ":${PORTA} "; then
  echo "A porta ${PORTA} está ocupada por outro processo. Pare-o antes (ex.: ./parar.sh)." >&2
  exit 1
fi

echo "Iniciando o portal…"
setsid nohup npx wrangler dev --local --port "$PORTA" > "$RUN_DIR/wrangler.log" 2>&1 &
echo $! > "$RUN_DIR/wrangler.pid"

for _ in $(seq 1 60); do
  if portal_no_ar; then
    echo ""
    echo "Portal no ar:"
    echo "  Atendimento: http://localhost:${PORTA}/atendimento"
    echo "  (para parar: ./parar.sh | log: $RUN_DIR/wrangler.log)"
    exit 0
  fi
  sleep 1
done

echo "O portal não respondeu a tempo. Últimas linhas do log ($RUN_DIR/wrangler.log):" >&2
tail -30 "$RUN_DIR/wrangler.log" >&2 || true
exit 1
