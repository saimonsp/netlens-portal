# NetLens — continuar o projeto (handoff)

> Para um agente (OpenCode/Claude) ou humano retomando este trabalho numa
> sessão nova: leia este arquivo, depois `portal/README.md` e
> `portal/docs/roteiro-teste-manual.md`.

## Estado atual (conferido em 2026-12-13)

- **Piloto completo localmente (Etapas 1–5), aplicação PARADA.**
- Porta 8899 livre, nenhum processo Wrangler rodando.
- Tudo do portal está em `portal/` (a raiz só tem `portal/` e este arquivo).
  Não há repositório git inicializado aqui.
- Banco local foi resetado e remigrado (0001–0005): **está vazio** (0 chamados;
  os dados do smoke abaixo foram apagados no reset).
- `npm test` na última conferência: **32/32 testes passando** (5 arquivos;
  os 3 novos cobrem o fail-closed do atendente em `src/atendimento.test.ts`).
- **UX do cliente redesenhada em 2026-12-13** (sem remover nenhum campo do
  diagnóstico): consentimento com resumo + texto completo em detalhes
  (texto/versão inalterados), perguntas de sintomas como botões grandes com
  contador “X de 6” e Continuar só libera completo, barra de progresso,
  testes em acordeão com status/Mbps no cabeçalho e “pular” em destaque,
  revisão com atalhos “Alterar”, e **tema escuro** automático
  (`prefers-color-scheme`) + botão Tema nas telas do cliente e do
  atendente, persistido em `localStorage` (`netlens-tema`).
- **Assistente guiado em 2026-12-13:** balão do assistente fixo que muda por
  etapa/resposta, trilha visual clicável das 5 etapas, sintomas **uma
  pergunta por vez** com avanço automático ao tocar + pontos 1–6, ícones
  SVG por pergunta/teste, ilustrações de exemplo (ONU com LOS, roteador),
  sucesso com check animado, e guia **“Precisa de ajuda? Onde olhar e como
  fazer”** (`#ajuda` na página do cliente) com links contextuais por
  pergunta (ONU/LOS, foto, reiniciar, cabo, Wi-Fi, “não sei”). Coleta e
  payload inalterados. Refinamento visual posterior: botões-pílula de
  42 px, chips de largura natural, ações em linha (Voltar como texto),
  fieldsets sem caixa, trilha fina, sombras leves, e animações
  demonstrativas leves no guia (LOS piscando, fluxo do cabo, ondas do
  Wi-Fi, giro do reiniciar, mira da foto), todas desligadas com
  `prefers-reduced-motion`.
- **Painel do atendente virou dashboard em abas (2026-12-13):** Visão geral
  (em aberto, realizados hoje/7 dias, aguardando, expirados, taxa de
  resposta, donut de tecnologia, barras de 7 dias, “precisam de atenção”),
  Chamados (busca + filtros status/tecnologia, badges, tempos relativos,
  detalhe com chips e diagnóstico destacado) e Novo chamado; visual suave
  estilo ControlApps (navy, cartões arredondados, gradiente azul→roxo nas
  ações primárias, atalhos 1–3/`/`/R), aplicado também ao formulário do
  cliente. Métricas calculadas no cliente a partir da lista (máx. 200).
  Banco local está com dados de exemplo dos smokes (SMOKE-*/CEN-*/TESTE-*,
  16 chamados) para ver o dashboard cheio — para zerar: parar, apagar
  `.wrangler/state` e `./iniciar.sh`.
- **Smoke E2E automatizado executado em 2026-12-13** (servidor local real,
  via HTTP, sem browser): fluxo atendente→link→cliente→diagnóstico→
  fechamento→CSV, os 8 cenários do roteiro (FIBRA-01/APAR-01/ENTR-01/
  WIFI-01/WIFI-02 alta e média/INC-01/rádio com passo da antena), token
  inválido e expirado, recusa de consentimento sem gravar nada, foto
  JPEG inválida recusada e foto válida servida só pela rota do atendente
  (`private, no-store`), reenvio → 409, fechamento atualizar sem duplicar,
  CSV com 37 colunas, `/__down`/`/__up` e Cron de 30 dias local
  (antigo removido, recente preservado). Nenhum bug de aplicação foi
  encontrado. O que continua dependendo do usuário está em
  “O que falta” abaixo; `npx wrangler whoami` → **não autenticado**.

## Como subir / parar (só rodar)

```bash
cd /home/saimon/projects/netlens/portal
./iniciar.sh   # aplica migrations locais, gera bundle, sobe e imprime o link
./parar.sh     # para tudo (inclusive órfãos na porta 8899); idempotente
```

- Link do painel: **http://localhost:8899/atendimento** (válido nesta máquina).
- Automático pelo script: dependências (`npm install` só se faltar
  `node_modules`), `.dev.vars` a partir do exemplo, migrations locais,
  `build:client`. Log em `portal/.run/wrangler.log`; PID em `portal/.run/wrangler.pid`.
- Manual equivalente: `npm install && cp .dev.vars.example .dev.vars &&
  npm run db:migrate:local && npm run dev`.
- **Não assuma que o servidor está no ar ao retomar** — confira a porta ou rode `./iniciar.sh`.
- Após editar arquivos em `public/` com o servidor de uma sessão antiga no ar,
  ele pode servir assets velhos: reinicie com `./parar.sh && ./iniciar.sh`.

## O que foi construído (Etapas 1–5, todas concluídas)

1. **Estrutura/atendente/link:** Worker TS + Static Assets na Cloudflare,
   D1, token do cliente com hash SHA-256 (48h, um único envio), painel
   `/atendimento` (criar chamado: contrato + tecnologia fibra/rádio + plano opcional).
2. **Cliente:** consentimento gates tudo (sem aceite = nada coletado/enviado),
   sintomas (incl. luz vermelha LOS), fotos opcionais ONU/roteador com
   aviso “não fotografe etiquetas com senha”, redução via canvas + JPEG sem
   EXIF, revisão e envio multipart. Foto no R2 privado; leitura só pela
   rota do atendente.
3. **Velocidade + rede:** `@cloudflare/speedtest` v1.17 com alvos no próprio
   Worker (`/__down`, `/__up`), **logs da lib desligados**
   (`logAimApiUrl: null` — verificado no navegador: nenhuma requisição a
   `speed.cloudflare.com`), perfil reduzido (~83 MB down + ~48 MB up por
   ponto). Três testes opcionais: cabo no computador (mesmo link), Wi-Fi ao
   lado, Wi-Fi no cômodo. Antes de cada um, checagem `request.cf.asn` ×
   `PROVIDER_ASN`; fora da rede é avisado e marcado. Sem teste por cabo,
   confiança no máximo média; sintoma “sem internet” recomenda pular testes.
4. **Regras/resumo/WhatsApp:** `src/diagnostico.ts` puro (FIBRA-01, APAR-01,
   ENTR-01, WIFI-01, WIFI-02, INC-01; precedência nessa ordem; rádio sempre
   ganha “conferir o sinal da antena no sistema do provedor”), limites em
   `LIMITES_PADRAO` (60%/50%/40%, iniciais, não calibrados). Servidor calcula
   ao submeter, grava `diagnostico_json`, e a tela de sucesso mostra
   diagnóstico + botão `wa.me` — **o chamado grava antes** de abrir o WhatsApp.
5. **Fechamento/CSV/Cron/docs:** fechamento do atendente (causa real, nº de
   mensagens, resumo ajudou sim/em parte/não), exportação CSV (37 colunas),
   Cron diário 03:00 UTC excluindo chamados+fotos com >30 dias da criação,
   README de publicação e roteiro de teste manual.

## Mapa rápido de arquivos (`portal/`)

| Caminho | Papel |
|---|---|
| `src/index.ts` | Rotas do Worker (atendente, cliente, `/__down`, `/__up`, Cron) |
| `src/atendimento.ts` | Criar/listar/detalhar, foto privada, fechamento, CSV, token |
| `src/submissao.ts` | Envio do cliente (consentimento, fotos, testes → grava tudo) |
| `src/medicao.ts` | `/__down`, `/__up`, verificação de rede (ASN) |
| `src/diagnostico.ts` + `diagnostico.test.ts` | Regras puras + limites |
| `src/resumo.ts` | Texto do resumo e link `wa.me` |
| `src/limpeza.ts` | Cron de 30 dias (D1 + R2) |
| `src/cliente-main.ts` | Fluxo do cliente (bundle via esbuild → `public/cliente-bundle.js`) |
| `src/config.ts` | Consentimento (versão), limites de tamanho, retenção |
| `public/cliente.html`, `public/atendimento/` | Telas (pt-BR, mobile-first) |
| `migrations/0001–0005` | Schema completo |
| `wrangler.jsonc` | Bindings (DB/PHOTOS/ASSETS), Cron, `vars` do provedor |
| `iniciar.sh` / `parar.sh` | Sobe/para o app local (ver acima) |

Testes: `npm test` (Vitest: regras, token/util, resumo/WhatsApp, limpeza, auth do atendente),
`npm run typecheck`, `npm run build:client`.

## Decisões já tomadas (não reabrir sem motivo)

- **Local-first:** desenvolver/testar tudo local (`wrangler dev`), publicar depois.
- Stack Cloudflare mínima, sem framework de front (JS/TS vanilla + esbuild só para o cliente).
- Teste de velocidade pela lib oficial apontando para o próprio Worker
  (não LibreSpeed: exigiria servidor PHP do provedor; fica como evolução).
- Retenção conta da **criação** do chamado; plano é digitado pelo atendente
  na criação (não há tabela de planos); duas fotos separadas e opcionais;
  opções fechadas para “desde quando”/“horário”.
- WhatsApp em dois passos de propósito (grava primeiro; botão depois) para
  não depender de popup do navegador.
- `DEV_MODE=1` só no `.dev.vars` local (ignorado pelo git); em produção quem
  protege `/atendimento/*` é o Cloudflare Access — **nunca** ligar DEV_MODE lá.

## O que falta / próximos passos sugeridos

1. **Teste manual pelo usuário** com `portal/docs/roteiro-teste-manual.md`
   (Android + iPhone; foto/orientação, fluxo ≤5 min, cenários por código).
   Ajustar o que aparecer (principalmente limites de diagnóstico com dados reais).
2. **Publicar em produção** — passo a passo completo em `portal/README.md`, seção
   “Publicar em produção”. Precisa do usuário: login `wrangler login`, criar
   D1 (trocar `database_id`/`preview_database_id` no `wrangler.jsonc`) e o
   bucket R2, preencher `PROVIDER_ASN` (real) e `WHATSAPP_NUMBER` (dígitos
   com DDI/DDD) em `vars`, depois `db:migrate:remote` + `deploy` e o app do
   Access em `/atendimento/*` só para os e-mails dos atendentes (Zero Trust
   gratuito ≤50 usuários; R2/Zero Trust podem pedir cadastro de pagamento
   mesmo no free tier). Fazer o smoke test do roteiro em produção.
3. Rodar o piloto com ~10 chamados reais e preencher a ficha do roteiro
   (tempo do cliente, concluiu sozinho?, mensagens, ajudou?, diagnóstico × causa real).

## Limitações a lembrar

- Velocidade mede até a borda Cloudflare mais próxima (em local, até
  `localhost` — valores de loopback não servem para diagnosticar link).
  Celular no Wi-Fi baixo **não** prova falha do provedor; sem cabo, confiança ≤ média.
- Um único `PROVIDER_ASN`: se os clientes saem por ASN de parceiro/upstream,
  tudo será marcado “fora da rede” — validar nos primeiros testes reais.
- `request.cf.asn`/Access só existem de verdade em produção; localmente o
  ASN é o da máquina de desenvolvimento e a comparação fica “não medida”
  enquanto `PROVIDER_ASN=0`.
- Foto: redução via `<img>`+canvas reencoda sem EXIF, mas Safari antigo pode
  divergir na orientação — validar com iPhone real (está no roteiro).
- O token vai na URL do link: não compartilhe logs/links completos fora do
  fluxo; expira em 48h e só acessa aquele chamado.
- Limites 60/50/40% são iniciais, sem calibração de campo.

## Arquivos que NÃO devem ser commitados/compartilhados

`.dev.vars` (local), `.run/` (logs/PID), `.wrangler/` (estado local),
`node_modules/`, `public/cliente-bundle.js` (gerado pelo build).
O `.gitignore` em `portal/` já cobre isso.

---

Ao retomar: rode `./iniciar.sh`, abra http://localhost:8899/atendimento e
siga o roteiro manual. Se algo falhar ao subir, o log está em
`portal/.run/wrangler.log`.
