# NetLens — Portal de Triagem (piloto)

Projeto em `portal/`. **Leia `CONTINUAR.md` na raiz antes de qualquer
codificação** — é o handoff completo (estado, decisões tomadas, mapa de
arquivos, limitações e próximos passos).

## Resumo rápido

- Piloto concluído localmente (Etapas 1–5): Cloudflare Workers (TypeScript)
  + Static Assets, D1, R2 (fotos privadas), Cron de exclusão 30 dias,
  Cloudflare Access em produção. Interface pt-BR, mobile-first, sem
  framework de front. Sem IA no diagnóstico (regras puras em
  `portal/src/diagnostico.ts`).
- **Estado ao encerrar a última sessão:** aplicação **parada** (porta 8899
  livre), banco local vazio/remigrado, `npm test` 32/32 verde.
  Não assuma que o servidor está no ar ao retomar.

## Comandos (em `portal/`)

```bash
./iniciar.sh     # sobe em http://localhost:8899/atendimento (log: .run/wrangler.log)
./parar.sh       # para tudo, inclusive órfãos na 8899 (idempotente)
npm test         # Vitest (regras, token, resumo/WhatsApp, limpeza)
npm run typecheck
npm run build:client   # gera public/cliente-bundle.js (o iniciar.sh já roda)
```

## Regras para quem continuar

- Não reabrir decisões já tomadas sem voltar ao `CONTINUAR.md`
  (local-first; speedtest da lib oficial só nos endpoints do próprio
  Worker com logs desligados; retenção de 30 dias da criação; WhatsApp
  só depois de gravar o chamado).
- `DEV_MODE=1` só no `.dev.vars` local — nunca em produção; lá quem
  protege `/atendimento/*` é o Cloudflare Access.
- Após editar `public/` com servidor antigo no ar, reinicie
  (`./parar.sh && ./iniciar.sh`) — assets podem ficar velhos.
- Antes de publicar: seguir `portal/README.md` (criar D1/R2 reais,
  trocar IDs no `wrangler.jsonc`, `PROVIDER_ASN` e `WHATSAPP_NUMBER`
  reais, migrations remotas, Access só para e-mails dos atendentes).
- Seguir o teste manual em `portal/docs/roteiro-teste-manual.md`
  (Android/iPhone, ≤5 min por chamado) antes de calibrar limites.

## Documentos

- `CONTINUAR.md` — handoff completo (leia primeiro)
- `portal/README.md` — rodar local, publicar, limitações
- `portal/docs/roteiro-teste-manual.md` — roteiro e critérios de aceite do piloto
