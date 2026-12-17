#!/usr/bin/env bash
# Configura o Asaas no .dev.vars local a partir da área de transferência
# (wl-paste/xclip/xsel), da variável ASAAS_API_KEY ou de entrada oculta.
# Gera o token do webhook e nunca imprime a API key.
#
# Uso:
#   ./scripts/configurar-asaas.sh                # sandbox (padrão)
#   ./scripts/configurar-asaas.sh --producao     # produção
set -euo pipefail
cd "$(dirname "$0")/.."

ARQUIVO=.dev.vars
MODO=${1:---sandbox}
case "$MODO" in
  --sandbox) URL=https://api-sandbox.asaas.com/v3 ;;
  --producao) URL=https://api.asaas.com/v3 ;;
  *) echo "uso: $0 [--sandbox|--producao]" >&2; exit 1 ;;
esac

if [ ! -f "$ARQUIVO" ]; then
  cp .dev.vars.example "$ARQUIVO"
fi

# 1) Origem da chave: env > área de transferência > entrada oculta.
CHAVE=${ASAAS_API_KEY:-}
if [ -z "$CHAVE" ] && [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-paste >/dev/null; then
  CHAVE=$(wl-paste --no-newline 2>/dev/null || true)
fi
if [ -z "$CHAVE" ] && [ -n "${DISPLAY:-}" ] && command -v xclip >/dev/null; then
  CHAVE=$(xclip -o -selection clipboard 2>/dev/null || true)
fi
if [ -z "$CHAVE" ]; then
  read -r -s -p "Cole a API key do Asaas (não aparece na tela): " CHAVE
  echo
fi
CHAVE=$(printf '%s' "$CHAVE" | tr -d '[:space:]')
if [ "${#CHAVE}" -lt 20 ]; then
  echo "Chave inválida (curta demais). Copie a chave no painel do Asaas e rode de novo." >&2
  exit 1
fi

# 2) Token do webhook: mantém o existente (estável entre execuções);
#    gera um novo só se ainda não houver. Cole o mesmo no painel do Asaas.
TOKEN=$(grep '^ASAAS_WEBHOOK_TOKEN=' "$ARQUIVO" 2>/dev/null | cut -d= -f2- || true)
if [ -z "$TOKEN" ]; then
  TOKEN=$(openssl rand -hex 32)
fi

# 3) Reescreve só as três linhas do Asaas (sem backup em disco).
grep -vE '^(ASAAS_API_KEY|ASAAS_API_URL|ASAAS_WEBHOOK_TOKEN)=' "$ARQUIVO" > "$ARQUIVO.tmp"
{
  printf 'ASAAS_API_KEY=%s\n' "$CHAVE"
  printf 'ASAAS_API_URL=%s\n' "$URL"
  printf 'ASAAS_WEBHOOK_TOKEN=%s\n' "$TOKEN"
} >> "$ARQUIVO.tmp"
mv "$ARQUIVO.tmp" "$ARQUIVO"

echo "OK: Asaas configurado em $ARQUIVO ($MODO)."
echo "Para colar no painel do Asaas (Integrações -> Webhooks):"
echo "  URL:   <url-publica>/api/assinaturas/webhook/asaas"
echo "  Token: $TOKEN"
