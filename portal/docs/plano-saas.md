# Plano SaaS — NetLens (retomável)

> **Como retomar:** diga **“executar plano”** (ou “continuar o plano SaaS”).
> Leia, nesta ordem: este arquivo → `CONTINUAR.md` (handoff histórico) →
> `AGENTS.md`. O **próximo passo exato** está na seção 7 e no registro de
> execução (seção 6). Não recomece do zero nem descarte o working tree.
>
> Criado em 2026-12-14 a pedido do dono. Este arquivo é a fonte do plano;
> `CONTINUAR.md` aponta para cá. Se divergirem sobre o futuro (SaaS), vale
> este plano; sobre o passado do piloto, vale o `CONTINUAR.md`.

---

## 1. Snapshot verificado da baseline (2026-12-14, início da Fase A)

Conferido nesta sessão — não assuma sem reconferir (`git status`, porta, testes):

| Item | Valor verificado |
|---|---|
| Branch atual | `develop` @ `29455f5` (= `origin/develop`), limpa de commits locais |
| `main` / tag | `main` @ `311db32`, tag `v0.1.0` |
| Remote | `origin` = `github.com/saimonsp/netlens-portal` |
| Working tree | **Sujo, propositadamente preservado:** 23 arquivos modificados + 20 não rastreados; `git diff --stat` dos rastreados: +3905/−328 |
| Conteúdo não commitado | migrations `0006`–`0010`, `src/auth.ts` (+teste), `src/notificacao.ts` (+teste), login próprio + Google, coletor (`portal/coletor/`), `portal/scripts/`, wizard do Novo chamado, router por hash/sidebar no painel, docs de simulação |
| Testes | `npm test` em `portal/`: **52/52** (7 arquivos), TypeScript limpo (`npm run typecheck`) — reverificado em 2026-12-14 |
| Servidor local | **No ar** nesta conferência (workerd ouvindo em `127.0.0.1:8899`). O `AGENTS.md`/`CONTINUAR.md` dizem “parada” — estão desatualizados nesse ponto; confira a porta ao retomar, não assuma |
| GitFlow já existente | `README.md` (raiz) já documenta `main`/`develop`/`feature`/`release`/`hotfix`; falta `refactor/*` e `chore/*` |
| CHANGELOG já existente | Keep a Changelog + SemVer, com `[0.1.0]`; seção `[Não lançado]` é placeholder e **não descreve a baseline não commitada** — será atualizada na Fase A |
| Código (tamanhos) | `src/atendimento.ts` 1257 linhas, `src/auth.ts` 806, `src/cliente-main.ts` 1206, `public/atendimento/atendimento.js` 1839 — concentração que motiva a Fase C |

**Arquivos que nunca entram em commit:** `.dev.vars`, `.run/`, `.wrangler/`,
`node_modules/`, `public/cliente-bundle.js` (gerado). O `.gitignore` cobre.

---

## 2. Decisões (não reabrir sem registrar aqui)

### 2.1 Herdadas do piloto (de `CONTINUAR.md`, continuam valendo)

- Local-first: desenvolver/testar tudo local (`wrangler dev`); produção só na
  Fase F, com domínio.
- Stack Cloudflare mínima, TS vanilla sem framework de front; sem IA no
  diagnóstico (regras puras em `src/diagnostico.ts`).
- Speedtest pela lib oficial **só nos endpoints do próprio Worker**
  (`/__down`, `/__up`), `logAimApiUrl: null` (nada para `speed.cloudflare.com`).
- Retenção de 30 dias **da criação** do chamado (cron limpa D1 + R2).
- WhatsApp só depois de o chamado ser gravado (dois passos de propósito).
- `DEV_MODE=1` só no `.dev.vars` local — **nunca** em produção.
- Token do cliente: hash SHA-256 no D1, 48h, um único envio; foto validada
  por magic bytes, servida só pela rota do atendente (`private, no-store`).

### 2.2 Novas (2026-12-14, dono do projeto)

1. **SaaS multi-tenant por `tenant_id`** — cada provedor é um tenant isolado
   (dados, usuários, fotos, métricas, configurações).
2. **Testes de velocidade reais no Worker** — em produção, os endpoints do
   próprio Worker medem de verdade; localmente os valores são loopback e não
   servem para diagnóstico (só para smoke do fluxo).
3. **Cobrança/assinatura com bloqueio automático** — tenant inadimplente é
   bloqueado pelo sistema (cron + verificação em runtime), não manualmente.
4. **Tela de campo offline-first com aprovação** — técnico em campo coleta
   sem rede, sincroniza depois; o envio fica sujeito à aprovação do atendente.
5. **Tudo local primeiro.** Produção/domínio são a última fase (F).

### 2.3 Decisões pendentes (resolver na fase indicada, registrar aqui)

| Decisão | Fase | Estado |
|---|---|---|
| Gateway de pagamento (Stripe/Asaas/outro), planos, trial e período de graça do bloqueio | E | ✅ gateway decidido 2026-12-17: **Asaas** (adaptador `src/http/assinatura-asaas.ts`; comparativo em `portal/docs/comparativo-gateways.md`). Preço do plano, trial e graça seguem configuráveis/pendentes de definição comercial |
| E-mail único global ou único por tenant; slug/domínio por tenant | D | ✅ decidido 2026-12-14: **único por tenant**; **sem slug agora** (tenant pelo usuário/token; slug/domínio só na Fase F) |
| Cloudflare Access: vira camada opcional/legada ou sai? Hoje protege produção; o login próprio (0009) já é a identidade principal em dev | D | ✅ decidido 2026-12-14: **opcional por tenant** (`tenants.access_ativo`, padrão desligado); login próprio é a identidade principal — nunca ligar `DEV_MODE` em prod |
| Papéis do fluxo de aprovação em campo (quem aprova/rejeita) | E | ✅ MVP 2026-12-14: atendente/admin logado aprova (técnico usa a mesma conta); papel dedicado fica para depois |
| `PROVIDER_*`/ASN/WhatsApp/webhook por tenant (tabela de configuração vs env) | D | ✅ decidido 2026-12-14: **colunas na tabela `tenants`** (nome/asn/whatsapp/webhook/medição); env do Worker só p/ segredos globais |

---

## 3. Arquitetura-alvo (Fase C entrega o desenho; D/E a estendem)

Clean architecture gradual, **sem trocar URLs nem comportamento** na Fase C:

```
portal/src/
├── domain/        # regras puras, sem D1/R2/Request: diagnostico (já puro ✅),
│                  #   tipos de chamado/usuário/tenant/assinatura, SLA/prioridade
├── application/   # casos de uso (criar chamado, submeter, fechar, login,
│                  #   verificar assinatura): recebem portas (interfaces),
│                  #   não conhecem HTTP nem SQL
├── infra/         # adaptadores: repositórios D1 (SQL sai de atendimento.ts/
│                  #   auth.ts), fotos R2, notificações (notificacao.ts já é
│                  #   quase isso ✅), endpoints de medição, cron/limpeza
└── http/          # index.ts fino = roteador; handlers traduzem
                   #   Request→caso de uso→Response; guardas de papel (auth)
                   #   e de assinatura (bloqueio) moram aqui decidindo
                   #   *se* chama, nunca a regra em si
```

- `src/diagnostico.ts` já é domain puro — preservar como está.
- Front (vanilla em `public/`) fica fora do refactor de backend; modularizar
  `atendimento.js` (1839 linhas) é backlog opcional da Fase C, em commit
  separado, sem misturar com mudanças de API.
- Toda fatia da Fase C: comportamento idêntico, `npm test` + `typecheck` +
  `build:client` + smoke local verdes antes do próximo passo.

---

## 4. Fases (checklist)

### Fase A — Baseline: GitFlow + CHANGELOG + checkpoint lógico

Preservar o working tree; checkpoint em commits convencionais separados,
**sem commit/push sem mostrar o diff resumido ao dono antes**.

- [ ] A1. Este plano salvo + ponteiro no `CONTINUAR.md` ✅ (2026-12-14)
- [x] A2. Branch do checkpoint criada a partir de `develop` (ver §5) — trocar
      de branch com `git switch -c` **preserva** o working tree sujo; nada de
      `stash`/`reset`/`checkout` destrutivo ✅ (2026-12-14)
- [x] A3. Diff resumido por grupo lógico apresentado e granularidade aprovada ✅
- [x] A4. Commits do checkpoint (§5.3), um grupo por vez, testes ao final ✅
- [x] A5. `CHANGELOG.md`: preencher `[Não lançado]` com a baseline
      (0006–0010, auth/Google, notificações, coletor, wizard, navegação);
      `README.md` raiz: adicionar `refactor/*` e `chore/*` ao GitFlow ✅
- [x] A6. Merge `--no-ff` do checkpoint em `develop` (local; push só com OK) ✅

**Aceite:** `git log --oneline develop` mostra o checkpoint em commits
legíveis; working tree limpo; 52/52 + typecheck verdes; nenhuma divergência
de conteúdo (diff total antes/depois idêntico).

### Fase B — Auditoria/limpeza (só código comprovadamente morto)

- [x] B1. `painel-pill-total` em `public/atendimento/atendimento.js:671` —
      o elemento `#painel-pill-total` **não existe** em nenhum HTML (só a
      classe `.painel-pill`, usada no cliente, está viva). Bloco guardado
      `if (pill)` é morto → removido ✅ (2026-12-14)
- [x] B2. Varrer mais mortos com evidência: símbolos/export não usados
      (`grep` + typecheck), ids referenciados no JS sem elemento no HTML,
      arquivos não referenciados. Cada remoção com a evidência escrita no
      commit; na dúvida, **mantém** ✅ — removidos: CSS órfão da UI de abas
      (`.abas`, `button.aba`, `.atalhos-hint`, `.barra-seg`, `.card-topo`,
      `.container-painel`) e `public/index.html` (órfão da rota raiz).
      Examinados e **mantidos** (vivos por uso interno/dinâmico):
      exports usados só no próprio arquivo (`Identidade`,
      `CodigoDiagnostico`, `verificarRede`…), ids `titulo-*`
      (`aria-labelledby`), ids do cliente montados por template
      (`iniciar-${tipo}`) e classes dinâmicas (`badge-${status}`,
      `card-${status}`, `confianca-${nivel}`)
- [x] B3. Rodar suíte completa + smoke após cada remoção ✅

**Aceite:** zero mudança de comportamento visível; testes ≥52 (só cai se o
teste cobria código morto, justificando); diff pequeno e revisável.
Branch: `chore/limpeza-sem-mudanca` a partir de `develop`.

### Fase C — Clean architecture gradual (domain/application/infra/http)

Fatias independentes, cada uma mergeável sozinha (ordem sugerida):

- [x] C1. Extrair repositórios D1 de leitura (listar/detalhar chamados) ✅
      `src/infra/chamado-repository.ts` (inclui busca por token); handlers
      mantêm HTTP/auditoria/mapa de resposta; +8 testes (60/60)
- [x] C2. Extrair repositórios D1 de escrita (criar/fechar/atribuir, submissão) ✅
      `src/infra/chamado-write-repository.ts` (inserir/fechar/atribuir/token/
      envio completo em batch); handlers mantêm validação, auditoria, R2 e
      notificações; +12 testes (72/72)
- [x] C3. Casos de uso de aplicação para chamado/submissão (atrás das portas) ✅
      `src/application/` (criar/fechar/atribuir/novo-link + enviar com
      `PortasEnvio`); handlers só traduzem HTTP/auditoria; +21 testes (93/93)
- [x] C4. Auth como application+infra (sessões/usuários), HTTP só traduz;
      autorização por papel decide no caso de uso, não no handler ✅
      `infra/usuario-repository.ts` + `application/identidade|sessao|
      usuarios|google.ts` (3 commits); `auth.ts` sem SQL direto;
      +24 testes (117/117)
- [x] C5. Cron/limpeza como job de infra chamando application ✅
      `src/infra/cron.ts` (`executarCron(env, agora)`), `index.ts` só faz
      o wiring; +5 testes (122/122)
- [x] C6. `index.ts` vira roteador fino sobre handlers em `http/` ✅
      `atendimento/auth/submissao/medicao` → `src/http/` (git mv),
      `servirAsset`/página de link inválido → `http/assets.ts`;
      **Fase C concluída**

**Aceite por fatia:** testes verdes, typecheck limpo, `build:client` ok,
smoke local do fluxo afetado ok, nenhuma URL/contrato de API alterado.
Branch: `refactor/clean-architecture` (commits por fatia).

### Fase D — SaaS multi-tenant (`tenant_id`)

- [x] D1. Migration: tabela `tenants` + `tenant_id` em chamados, usuários,
      sessões, fotos (metadado), equipamentos, auditoria, métricas,
      tokens/links; backfill com tenant-semente (provedor atual) e só então
      `NOT NULL` + índices compostos `(tenant_id, …)` ✅ migration `0011`
      (`DEFAULT 1` = backfill; escopo explícito é a D3)
- [x] D1b. Antes do 2º tenant: recriar `usuarios` trocando o
      `UNIQUE(email)` global (0009) por `UNIQUE(tenant_id, email)` ✅ migration `0012`
- [x] D2. Resolver pendências §2.3 (e-mail único, slug, Access, config por tenant) ✅ 2026-12-14
- [x] D3. Toda query/rota escopada por tenant; sessão carrega `tenant_id` ✅
      identidade com tenantId, repositórios/casos de uso/handlers escopados,
      snapshot por segredo do tenant, config por tenant (branding/ASN/
      medição/WhatsApp/webhook/alertas), Cron por tenant (migrations 0012/0015)
- [x] D4. Testes de isolamento: recurso de outro tenant = 404 (IDOR),
      token de cliente de outro tenant não vaza, coletor com segredo de
      outro tenant recusado, CSV/analytics/cron escopados ✅ (testes de
      repositório/casos de uso + smoke com 2 tenants: lista/detalhe isolados,
      snapshot do tenant 2 visível só no detalhe dele)
- [x] D5. Admin de plataforma (criar tenant/provedor) mínimo viável ✅
      `GET/POST /api/admin/tenants` (só admin do tenant padrão)

**Aceite:** suíte verde incluindo testes cross-tenant; banco 0001–0005
atual sobe até a nova migration com dados preservados; smoke com 2 tenants
locais sem vazamento entre eles.

### Fase E — Assinatura/bloqueio + campo offline-first (+ speedtest por tenant)

Trilhas paralelizáveis; E1 bloqueia antes de E2 ser construída sobre ela.

- [x] E1. **Assinatura:** entidades plano/assinatura/status
      (`trial`/`ativa`/`past_due`/`bloqueada`), gateway escolhido (§2.3),
      webhook de pagamento idempotente, cron de verificação →
      **bloqueio automático** (guarda em `http/` nega API do tenant
      bloqueado, fail-closed; tela de bloqueio com caminho de pagamento;
      leitura/exportação: decisão §2.3) ✅ webhook fail-closed + bloqueio automático; gateway concreto pendente (§2.3)
- [x] E2. **Campo offline-first:** fila local (IndexedDB) na tela do técnico,
      sincronização idempotente ao reconectar (chave do cliente), fotos
      coletadas offline, estado `aguardando aprovação` → atendente
      aprova/rejeita — nenhum registro de campo entra sem aprovação ✅ (v1 sem fotos offline: só dados; aprovação pelo atendente logado)
- [x] E3. **Speedtest por tenant:** ASN/`MEDICAO_URL`/provedor configuráveis
      por tenant ✅ (contexto/rede leem `tenants` do chamado; precedência sobre
      o env) — invariante dos logs desligados reverificada na F4 em produção

**Aceite:** tenant bloqueado não acessa API (teste), desbloqueio via webhook
demostrado localmente (gateway falso/seed); campo sem rede → sincroniza →
aparece só após aprovação; suíte + smoke verdes.

### Fase F — Produção com domínio (só no fim)

- [x] F0. Preparação local ✅: migrations até 0017 aplicadas e smoke completo
      verdes; `verificar:producao` roda e aponta só os placeholders de infra
      (database_id, ASN/WhatsApp reais) — ver §7
- [x] F1. D1/R2 reais, `database_id`s no `wrangler.jsonc` ✅ (2026-12-14:
      D1 `94b8190e…` + bucket `netlens-portal-fotos` criados, Worker no ar em
      `netlens-portal.netlens-portal.workers.dev`)
- [ ] F1b. Domínio próprio + DNS/HTTPS e `workers_dev` desligado (aguarda o domínio do dono)
- [ ] F2. Secrets reais (Google, Resend/WhatsApp, gateway, coletor),
      `PROVIDER_ASN`/`WHATSAPP_NUMBER` reais, **sem** `DEV_MODE`
- [ ] F3. `db:migrate:remote` do zero + `npm run verificar:producao`
      (`scripts/verificar-producao.mjs`)
- [ ] F4. Smoke completo em produção (roteiro manual em
      `portal/docs/roteiro-teste-manual.md`, Android/iPhone) + plano de
      rollback (tag/versão anterior identificável)

**Aceite:** piloto com ~10 chamados reais do primeiro tenant pagante;
critérios do roteiro manual atendidos; `GET /saude` e headers ok.

---

## 5. GitFlow e checkpoint proposto (Fase A)

### 5.1 Branches

- `main` (tag `vX.Y.Z` por release) ← `release/*`, `hotfix/*`
- `develop` — integração
- `feature/<nome>`, `refactor/<nome>`, `chore/<nome>` — de `develop`, volta
  com merge `--no-ff`

### 5.2 Branch do checkpoint (proposta — aguardando OK)

**`chore/baseline-pre-refactor`**, criada de `develop` (`29455f5`) com
`git switch -c chore/baseline-pre-refactor` (preserva o working tree sujo).

### 5.3 Commits lógicos executados (2026-12-14)

Partição por arquivo inteiro, em ordem de dependência (fundação → topo),
para cada commit isolado compilar: `atendimento.ts`+`index.ts` foram juntos
porque `exigirAtendente` saiu de `atendimento.ts` para `auth.ts` (mover um
sem o outro quebra o import). Dividir por hunks (`git add -p`) foi
descartado: criaria histórico falso e arriscado para ganho nulo.

| # | Commit | Conteúdo principal |
|---|---|---|
| 1 | `feat(db): migrations 0006-0010 (bairro/SLA/equipamentos/auth)…` | `migrations/0006…0010` |
| 2 | `feat(diagnostico): RADIO-01, bairro e precedências …` | `diagnostico.ts`(+teste) |
| 3 | `feat(infra): prioridade/SLA/senha em util e env de integrações …` | `util.ts`(+teste), `env.ts` |
| 4 | `feat(notificacao): webhook/e-mail/WhatsApp, coletor e scripts …` | `notificacao.ts`(+teste), `coletor/`, `scripts/`, `package.json`, `wrangler.jsonc`, `.dev.vars.example` |
| 5 | `feat(auth): login próprio, Google e recuperação de senha …` | `auth.ts`(+teste), `login.html/js` |
| 6 | `feat(api): limpeza/medição/resumo operacionais …` | `limpeza.ts`, `medicao.ts`, `resumo.ts` |
| 7 | `feat(atendimento): SLA/analytics/novo-link e fiação HTTP …` | `atendimento.ts`(+teste), `submissao.ts`, `index.ts` |
| 8 | `feat(painel): sidebar, router por hash, wizard e fluxo do cliente …` | `atendimento.js/html`, `cliente-main.ts`, `cliente.html`, `style.css` |
| 9 | `docs: simulação, README e roteiro atualizados …` | `docs/simulacao-*`, `portal/README.md`, `roteiro-teste-manual.md`, `CONTINUAR.md` |
| 10 | `chore(release): changelog da baseline, GitFlow e plano SaaS …` | `CHANGELOG.md`, `README.md` (raiz), este plano |

---

## 6. Registro de execução

| Data | Etapa | Resultado / evidência |
|---|---|---|
| 2026-12-14 | Passo 1 (plano) | Este arquivo criado; ponteiro adicionado no `CONTINUAR.md`; baseline reconferida: 52/52 testes, typecheck limpo, `develop` @ `29455f5`, working tree preservado (23 mod. + 20 untracked), servidor no ar na 8899 |
| 2026-12-14 | Fase A2–A6 | ✅ Branch `chore/baseline-pre-refactor` criada de `develop` (working tree intacto; backup patch+untracked em `/tmp/opencode/netlens-backup/`); checkpoint executado nos 10 commits do §5.3 (partição por dependência, changelog/GitFlow atualizados); merge `--no-ff` em `develop` **local, sem push** (push aguarda OK do dono). Testes/typecheck/build reverificados ao final |
| 2026-12-14 | Fase B | ✅ Branch `chore/limpeza-sem-mudanca`: 3 remoções comprovadas (`painel-pill-total`, CSS órfão da UI de abas, `public/index.html`) mergeadas em `develop` local sem push; candidatos restantes auditados e mantidos por uso interno/dinâmico (ver B2). 52/52 + typecheck + smoke |
| 2026-12-14 | Fase C1 | ✅ `refactor/clean-architecture`: leitura de chamados em `src/infra/chamado-repository.ts` (listar/detalhar/token/detalhe), `ChamadoResumo` re-exportado, +8 testes; 60/60, typecheck e smoke (lista/filtros/detalhe/404) verdes; merge local sem push |
| 2026-12-14 | Fase C2 | ✅ `refactor/clean-architecture`: escrita de chamados/envio em `src/infra/chamado-write-repository.ts`, +12 testes; 72/72, typecheck e smoke de escrita (criar→atribuir→novo-link→enviar→409→fechar, teste removido do DB local) verdes; merge local sem push |
| 2026-12-14 | Fase C3 | ✅ `refactor/clean-architecture`: casos de uso em `src/application/` (2 commits: chamados do atendente e envio do cliente com portas), +21 testes; 93/93, typecheck e smoke completo (criar→atribuir→status→enviar→409→fechar, teste removido do DB local) verdes; merge local sem push |
| 2026-12-14 | Fase C4 | ✅ `refactor/clean-architecture`: auth em `infra/usuario-repository.ts` + casos de uso `application/` (identidade/sessão/usuários/Google, 3 commits), +24 testes; 117/117, typecheck e smoke (login/CRUD/403-por-cookie/trocar-senha/desativar/Google-503, usuário de teste removido) verdes; merge local sem push |
| 2026-12-14 | Fase C5 | ✅ `refactor/clean-architecture`: `executarCron` em `src/infra/cron.ts`, +5 testes; 122/122, typecheck e smoke via `__scheduled` local (`--test-scheduled`: logs de sessões/métricas/limpeza idênticos) verdes; merge local sem push |
| 2026-12-14 | Fase C6 | ✅ `refactor/clean-architecture`: handlers em `src/http/`, `index.ts` roteador fino (232 linhas), mapa do CONTINUAR atualizado; smoke completo (páginas/assets/lista/detalhe/cliente/medição `?bytes=`/login) verde, teste removido do DB local. **Fase C concluída** (122/122); merge local sem push |
| 2026-12-14 | Fase D (D2+D1) | ✅ Decisões da §2.3 respondidas pelo dono (e-mail por tenant, sem slug agora, Access opcional por tenant, config em `tenants`); `feature/multi-tenant`: migration `0011_tenants` (tenant-semente, `tenant_id` DEFAULT 1, métricas PK composta) validada em sqlite scratch e no D1 local (cron gravando com tenant); merge local sem push |
| 2026-12-14 | Fase D3–D5 | ✅ `feature/multi-tenant`: D1b (0012), escopo por tenant em repos/casos de uso/handlers/config/Cron (0015), admin de tenants; smoke 2 tenants (isolamento de lista/detalhe, login do tenant 2, snapshot por segredo) verde; teste removido |
| 2026-12-14 | Fase E1–E3 | ✅ Assinatura (0016: trial 14d, graça 3d, bloqueio no Cron, guarda 403/página, webhook fail-closed), campo offline-first com aprovação (0017, IndexedDB + sync idempotente) e speedtest/config por tenant; smoke de bloqueio (login entra, API/campo 403, raiz vira página de bloqueio) verde |
| 2026-12-14 | Fase F (prep.) | ✅ Local: `verificar:producao` OK exceto placeholders (database_id, ASN/WhatsApp reais) |
| 2026-12-14 | Fase F (deploy) | ✅ R2 ativado pelo dono; bucket criado, migrations 0001–0017 no remoto, deploy em `netlens-portal.netlens-portal.workers.dev` (smoke: /saude, /login, 302→login, API 401, tenant semente ativa, 0 usuários). ⏳ Falta do dono: criar o 1º admin no /login, domínio, segredos e config real do provedor — ver §7 |

| 2026-12-14 | Pós-F | ✅ Zoom de foto + animação de fluxo nos testes, análise do operador com comparativo ANATEL (40%/80%) e alertas RGC, **finalização após confirmação do cliente (48h, com encerramento automático por decurso de prazo)** e **coleta técnica remota** (equipamentos do provedor + coletor); deploy workers.dev a cada fatia, 158/158 testes |

| 2026-12-14 | Gap Sprint 1–2 | ✅ Timeline/notas/reabertura/CSAT/duplicidade/visões/alertas SLA (S1) e status derivados com pausa de SLA, taxonomia configurável, agenda de visitas e KB (S2); deploy workers.dev a cada fatia, 167/167 testes |

| 2026-12-14 | Gap Sprint 3 | ✅ Grupos/filas + função operacional (técnico/financeiro/visualizador) com guardas, problema-mestre vinculável, SLA em horário comercial por tenant, anexos (JPEG/PNG/PDF), resumo semanal de SLA no Cron; deploy + 175/175 testes |

| 2026-12-15 | Gap Sprint 4 | ✅ Automações/escalonamento no Cron (regras por tenant), tokens de API com escopos, portal do cliente por contrato e telemetria externa por segredo; E2E em produção 9/9 (token/portal/telemetria) com limpeza verificada; 183/183 testes |

| 2026-12-15 | Pós-F (Sprint 5) | ✅ Portal `/admin` separado (provedores/config/export LGPD/health só do admin da plataforma), KB no portal do cliente, exportação completa sem segredos; 188/188 testes, deploy workers.dev |

| 2026-12-15 | Pós-F (Sprint 6) | ✅ Portal `/admin` com menu (Dashboard KPIs/uso, Provedores, Cobrança/bloqueio/trial, Usuários por provedor, Saúde); 194/194 testes, smoke local 14/14, deploy workers.dev |

| 2026-12-17 | Conferência de retomada | ✅ `develop` @ `8ba5e4b` limpo e sincronizado com `origin` (versão 0.12.0); **219/219 testes** (33 arquivos), typecheck e `build:client` verdes; servidor local no ar (8899) e produção (`workers.dev`) respondendo `/saude` 200; smoke de API local (criar→listar→detalhe) verde e registro de teste removido do D1 local; `verificar:producao` aponta só os placeholders do dono (ASN, WhatsApp, branding). Resta só a operação do §7 |

| 2026-12-17 | Gateway Asaas | ✅ Decidido **Asaas** (comparativo em `docs/comparativo-gateways.md`); webhook interno com idempotência/ordem (0027), adaptador do webhook do Asaas, cliente da API, criação de assinatura pelo Admin → Cobrança e reconciliação diária no Cron; **241/241 testes**, smoke local E2E com Asaas falso e 503 fail-closed sem API key; migration 0027 aplicada no D1 remoto e deploy workers.dev com smoke de produção verde (`/saude`, `/login`, `/` 302, API 401, webhook 503). Falta a conta real do Asaas para `ASAAS_API_KEY`/`ASAAS_WEBHOOK_TOKEN` |

| 2026-12-17 | Admin + painel do provedor | ✅ Asaas homologado de ponta a ponta no sandbox (assinatura criada pela API, pagamento simulado, webhook 200 com idempotência comprovada); Admin → Integrações com saúde do Asaas e dados persistentes no D1 (0028); Saúde em cards por serviço + alerta no dashboard; Cobrança virou visão de pagamentos com histórico por provedor; configuração de cobrança movida para Provedores → Configurar; menus de configuração do painel do provedor separados por tela e restritos a admin (rotas também exigem admin). `develop` publicado no workers.dev, 248/248 testes |

| 2026-12-17 | Release 0.13.0 | ✅ `develop` (21 commits desde a 0.12.0: gateway Asaas, Admin → Integrações, dashboard e cobrança do /admin, configuração do painel do provedor restrita a admins) mergeada na `main` com tag `v0.13.0`; 249/249 testes, typecheck limpo e produção servindo os mesmos assets da `develop` |

| 2026-12-21 | Releases 0.14.0→0.24.3 | ✅ Segurança/UX do painel e refatoração do front, checkout e assinatura self-service no Asaas (PIX inline, eventos paginados), acesso à assinatura quando bloqueado, tema claro/escuro com identidade navy + Rubik local, P0/P1 de UX, PWA do /campo com axe zerado, menus centralizados em menu.js e alinhados à esquerda, alternador de tema padronizado; 270/270 testes, typecheck limpo, deploy atualizado |

Comandos de conferência (em `portal/`): `npm test`,
`npm run typecheck`, `npm run build:client`, `./iniciar.sh` (smoke local),
`./parar.sh`. Após editar `public/` com servidor antigo no ar: reiniciar.

---

## 7. Próximo passo exato

**Sistema no ar e completo (release 0.24.3, workers.dev). Falta só a operação do dono:**

1. **Piloto com chamados reais** — roteiro `portal/docs/roteiro-teste-manual.md`
   (Android/iPhone, ≤5 min/chamado) e calibração de limites/SLA a partir do uso.
2. **ASN real do tenant 1** em Admin → Provedores → Configurar (hoje `0` = não medido).
3. **Segredos opcionais** (`wrangler secret put`, nunca no chat): Resend,
   WhatsApp Cloud API e `ASSINATURA_WEBHOOK_SECRET`.
4. **Domínio próprio** quando disponível: anexar ao Worker, `workers_dev: false`
   e redeploy (hoje só o `workers.dev`).
5. **Conta real do Asaas**: API key/token do webhook já são configuráveis em
   Admin → Integrações (ou `ASAAS_API_KEY`/`ASAAS_WEBHOOK_TOKEN` no terminal).
6. **Coletor na rede do provedor** (`portal/coletor/coletor.py --coletas`) para
   as coletas remotas concluírem de verdade.
7. **Teste de usabilidade** com atendentes/técnicos reais antes do piloto — roteiro
   de 5 tarefas pronto em `portal/docs/roteiro-teste-usabilidade.md`.

Dados de amostra em produção (contratos 1001–1008 e 3001–3024, usuários
`@netguara.ex` com senha `amostra123`) servem para navegação/teste e devem
ser removidos antes da operação real (chamados expiram pela retenção de 30d).
Para o banco local: `portal/scripts/seed-local.sql`.

## Backlog anotado

- **Animação dos testes de velocidade ✅ implementada 2026-12-14 (pedido do dono):** em cada
  etapa de teste do cliente (cabo, Wi-Fi ao lado, Wi-Fi no cômodo), mostrar um
  fluxo animado entre o computador/roteador e a internet enquanto o teste roda
  (hoje o estado é só texto/barra). Manter `prefers-reduced-motion` desligando
  a animação, como no guia de ajuda.
