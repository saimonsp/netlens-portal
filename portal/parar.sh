#!/usr/bin/env bash
# Para o portal NetLens local (porta 8899). Uso: ./parar.sh
set -uo pipefail

cd "$(dirname "$0")"
PORTA=8899
RUN_DIR=".run"
PID_FILE="$RUN_DIR/wrangler.pid"

parou=0

# 1) Grupo de processos registrado pelo iniciar.sh (setsid).
if [ -f "$PID_FILE" ]; then
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "${pid:-}" ]; then
    kill -TERM -- "-${pid}" 2>/dev/null && parou=1
    kill -TERM "${pid}" 2>/dev/null && parou=1
  fi
fi

# 2) Qualquer processo wrangler dev deste portal na porta (órfãos inclusos).
for pid in $(pgrep -f "wrangler-dist/cli.js dev --local --port ${PORTA}" 2>/dev/null || true); do
  [ "$pid" = "$$" ] && continue
  kill -TERM "$pid" 2>/dev/null && parou=1
done

# 3) Quem estiver escutando na porta.
if command -v fuser >/dev/null 2>&1; then
  fuser -k "${PORTA}/tcp" >/dev/null 2>&1 && parou=1
fi

# Espera liberar (com reforço SIGKILL se precisar).
for _ in $(seq 1 10); do
  ss -ltn 2>/dev/null | grep -q ":${PORTA} " || break
  sleep 1
done
if ss -ltn 2>/dev/null | grep -q ":${PORTA} "; then
  if command -v fuser >/dev/null 2>&1; then
    fuser -kill "${PORTA}/tcp" >/dev/null 2>&1 || true
  fi
  for pid in $(pgrep -f "wrangler-dist/cli.js dev --local --port ${PORTA}" 2>/dev/null || true); do
    kill -9 "$pid" 2>/dev/null || true
  done
  sleep 2
fi

rm -f "$PID_FILE"

if ss -ltn 2>/dev/null | grep -q ":${PORTA} "; then
  echo "Ainda há algo na porta ${PORTA}. Verifique com: ss -ltnp | grep ${PORTA}" >&2
  exit 1
fi

if [ "$parou" = 1 ]; then
  echo "Portal parado (porta ${PORTA} livre)."
else
  echo "O portal já estava parado (porta ${PORTA} livre)."
fi
