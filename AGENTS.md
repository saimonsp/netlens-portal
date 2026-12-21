# NetLens — Portal de Triagem (SaaS multi-tenant)

Projeto em `portal/`. **Antes de codificar, leia nesta ordem:
`CONTINUAR.md` (handoff do piloto) → `portal/docs/plano-saas.md` (plano e
registro de execução, com o próximo passo exato).**

## Resumo rápido

- Cloudflare Workers (TypeScript) + Static Assets, D1, R2 (fotos
  privadas), Cron diário. Interface pt-BR, mobile-first, sem framework de
  front. Sem IA no diagnóstico (regras puras em
  `portal/src/diagnostico.ts`).
- SaaS multi-tenant por `tenant_id`: painel do provedor (`/`), portal da
  plataforma (`/admin`), login próprio (e Google opcional), assinatura com
  bloqueio automático (webhook do Asaas) e configurações de integração
  editáveis em Admin → Integrações.
- Deployado em `https://netlens-portal.netlens-portal.workers.dev`
  (Workers Free). `develop` é a branch de integração; `main` recebe
  releases.
- **Estado em 2026-12-21:** release **0.24.0** (tag `v0.24.0`), `npm test`
  **270/270** verde, typecheck limpo, deploy em produção atualizado. Não
  assuma que o servidor local está no ar ao retomar — confira a porta
  8899 ou rode `./iniciar.sh`.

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
- `DEV_MODE=1` só no `.dev.vars` local — nunca em produção; lá a
  identidade principal é o login próprio (Cloudflare Access é opcional
  por tenant).
- Segredos nunca no chat: use `portal/scripts/configurar-asaas.sh`,
  `.dev.vars` ou `wrangler secret put`.
- Após editar `public/` com servidor antigo no ar, reinicie
  (`./parar.sh && ./iniciar.sh`) — assets podem ficar velhos.
- Antes de publicar: rodar `npm test`, `npm run typecheck` e aplicar
  migrations remotas (`npm run db:migrate:remote`) **antes** do
  `npx wrangler deploy` quando houver migration nova.
- Seguir o teste manual em `portal/docs/roteiro-teste-manual.md`
  (Android/iPhone, ≤5 min por chamado) antes de calibrar limites.

## Documentos

- `CONTINUAR.md` — handoff do piloto (histórico)
- `portal/docs/plano-saas.md` — plano SaaS, fases A–F e registro de execução
- `portal/docs/comparativo-gateways.md` — decisão do gateway (Asaas)
- `portal/README.md` — rodar local, publicar, limitações
- `portal/docs/roteiro-teste-manual.md` — roteiro e critérios de aceite do piloto
