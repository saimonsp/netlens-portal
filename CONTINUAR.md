# NetLens — continuar o projeto (handoff)

> Para um agente (OpenCode/Claude) ou humano retomando este trabalho numa
> sessão nova: leia este arquivo, depois `portal/README.md` e
> `portal/docs/roteiro-teste-manual.md`.

> **Plano SaaS (2026-12-14):** o caminho daqui em diante — checkpoint da
> baseline, limpeza, refactor clean architecture, multi-tenant por
> `tenant_id`, assinatura com bloqueio automático, campo offline-first com
> aprovação e só então produção com domínio — está em
> [`portal/docs/plano-saas.md`](portal/docs/plano-saas.md) (checklist por
> fases A–F, registro de execução e próximo passo exato). Dizer
> **“executar plano”** retoma lá. Este arquivo segue como handoff do piloto.
> ⚠️ O “aplicação PARADA” abaixo está desatualizado: em 2026-12-14 o
> servidor estava no ar na 8899 — confira a porta ao retomar.
> ⚠️ Também desatualizado: o projeto **é** um repositório git (branch
> `develop` de integração, `main` de releases) e os testes já passam de
> 200. Estado atual na seção 7 do `plano-saas.md` e no `AGENTS.md`.

## Ponto de retomada (2026-12-21)

- **Release atual:** 0.24.3 (`main` + tag `v0.24.3`), deployada em
  `https://netlens-portal.netlens-portal.workers.dev`.
- **Qualidade:** `npm test` 270/270, typecheck limpo, auditoria axe
  (WCAG 2.1 AA) sem violações, PWA offline no `/campo` validado.
- **Integração:** `develop` limpa e sincronizada; árvore sem alterações.
- **Servidor local:** `./iniciar.sh` em `portal/` sobe em
  http://localhost:8899/atendimento (confira antes a porta 8899).
- **Dados locais:** `portal/scripts/seed-local.sql` popula o D1 local
  (usuários `admin/joao/maria@netguara.ex`, senha `amostra123`).
- **Próximo passo:** a seção 7 do `portal/docs/plano-saas.md` (itens do
  dono: piloto, ASN, segredos, domínio, Asaas real, coletor, teste de
  usabilidade). Dizer **“prossiga”** retoma por lá.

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
- **Melhorias aplicadas em 2026-12-13** (plano da simulação de operação,
  `portal/docs/simulacao-provedor-analise.md`): alerta no dashboard com som
  + atualização automática a cada 15s para novo envio/novo chamado (botão
  liga/desliga persistido); logo do painel clicável para `/`; regras
  corrigidas — ENTR-01 precede APAR-01 quando o cabo vai mal, limiar de
  60% inclusivo e novo código **RADIO-01** (fallback de sinal de rádio);
  campo **bairro** opcional na criação (migration 0006; CSV agora 41
  colunas com responsável/prioridade/prazo da 0007); endpoint
  **`/atendimento/api/analytics`** com cards de inteligência operacional
  no painel (acurácia, INC-01, evidências, reincidência, tempos, mensagens,
  bairros, SLA); `PROVIDER_ASN` aceita vários ASNs; `WEBHOOK_URL` notifica
  o provedor a cada envio; `RETENCAO_DIAS` configurável; **ícone de câmera**
  nos cards de chamados com fotos (`temFotos` na lista); **acompanhamento
  do cliente pós-envio** (`/api/public/<token>/status` + widget na tela de
  sucesso/reabertura); **responsável/prioridade/prazo de SLA** (migration
  0007; atribuição pelo detalhe; quem fecha vira responsável via Access).
  **Fase final (migration 0008):** paginação/filtros server-side na lista;
  integração com equipamentos — endpoint `POST /api/equipamentos/snapshot`
  (segredo fail-closed), coletor em `portal/coletor/coletor.py` (CSV/SNMP),
  regras FIBRA-01 pela OLT (LOS remoto/≤−27 dBm) e RADIO-01 pelo sinal da
  CPE; auditoria de ações do atendente; métricas diárias persistentes +
  relatório mensal por e-mail no Cron; alertas opcionais por e-mail
  (Resend) e WhatsApp Cloud API além do webhook; branding via
  `PROVIDER_NAME` (Worker primeiro nos assets) e `MEDICAO_URL` opcional.
  `npm test` **44/44**, typecheck limpo; banco local **zerado e refeito**
  na rerodada final da simulação (48 chamados; acurácia 69,2% — ver
  `portal/docs/simulacao-provedor.md`).
- **Visualização + login (2026-12-14):** cards de chamados em 2 linhas
  (protocolo/badge, meta com contrato/tecnologia/plano/bairro/responsável,
  chips de prioridade/SLA/reincidente, rodapé com tempo/foto/ações; cartão
  inteiro clicável e focável), detalhe com testes e fotos em grade e
  `dl.detalhes` responsivo. **Login próprio** em `/login`: usuários/sessões
  (migration 0009, senha PBKDF2), primeiro-admin automático, papéis
  admin/atendente, menu de configurações (engrenagem) no topo do painel
  para o admin cadastrar usuários, sair; identidade sessão > DEV_MODE >
  Access cadastrado; auditoria usa a identidade real. `npm test` **48/48**;
  smoke completo (login/CRUD/403/desativar derruba sessões) verde e base
  final sem usuários de teste (primeiro acesso cria o admin).
- **Login com Google (2026-12-14):** botão na tela de login com fluxo
  OAuth2/OIDC completo (`/api/auth/google` + callback; troca de código,
  verificação RS256 via JWKS e claims do `id_token`, `state` em cookie).
  E-mail Google já cadastrado entra; auto-cadastro como atendente só com
  `GOOGLE_PERMITIR_CADASTRO=1` (padrão desligado). Smoke com IdP falso
  local (chave RS256/JWKS próprios) cobriu as 3 fases: auto-cadastro,
  existente com cadastro desligado e desconhecido recusado
  (`?erro=google_nao_cadastrado`). `npm test` **52/52**. Para ligar em
  produção: credenciais no Google Cloud + redirect
  `https://<dominio>/api/auth/google/callback` + secret no Worker.
- **Segurança, operação e navegação (2026-12-14):** rate-limit de login
  (5 falhas/15 min → 429, migration 0010), recuperação de senha por e-mail
  (link 1h, uso único), trocar a própria senha pelo menu, limpeza de
  sessões/tokens no Cron; **novo link** para chamado não enviado; sugestão
  de plano/bairro por contrato (snapshot do coletor com `plano_mbps`/`bairro`
  ou último chamado); limites 60/50/40 configuráveis por env
  (`LIMITE_*_PCT`); `GET /saude` + headers de segurança; scripts versionados
  (`scripts/verificar-producao.mjs`, `fake-google.py`, `smoke-google.py`).
  **Navegação refatorada:** Som/Tema foram para dentro da engrenagem
  (com “Alterar minha senha”), contador duplicado removido, aba Chamados
  com badge de enviados para fechar, usuários em modal, “Voltar aos
  chamados” no detalhe, correção do atalho R (só atualiza; restauração da
  aba agora ocorre na inicialização) e logo do cliente também clicável.
  `npm test` **52/52**; banco zerado/remigrado (0001–0010) e smoke completo
  (rate-limit, recuperação via e-mail capturado, novo link, sugestão,
  health/headers, Cron) verde; base final limpa (48 da simulação, sem
  usuários de teste).
- **Navegação/login refeitos (2026-12-14):** raiz `/` serve o dashboard
  direto quando há sessão (sem sessão → `/login`); layout com **menu
  lateral esquerdo** (Visão geral/Chamados com badge/Novo chamado +
  Configurações: usuários, trocar senha, som, tema, sair) e telas à
  direita com topbar de título; usuários em modal; login no padrão dos
  sites (telas separadas entrar/primeiro-admin/recuperar/redefinir, olho
  de senha, alertas no topo, confirmar senha no cadastro/redefinição) e
  cadastro de usuários com busca, avatar/status e redefinição inline
  (sem `prompt()`). `npm test` **52/52**; smoke da raiz nos dois modos
  (DEV on/off) verde; base final limpa (48 chamados, sem usuários).
- **UX de login/navegação/usuarios (2026-12-14, 2ª rodada):**
  - **Login padrão de site:** “Continuar com Google” **sempre visível**
    (sem `GOOGLE_CLIENT_ID` o clique cai em `?erro=google_nao_configurado`),
    divisor “ou”, e-mail/senha com olho, “Esqueci minha senha”; sem
    usuários cadastrados só um **aviso com link** para criar o primeiro
    acesso (sem trocar a tela sozinho); telas auxiliares com “← Voltar”;
    `/login` com sessão redireciona para `/` (igual à raiz).
  - **Router por hash** em `atendimento.js` (`#/`, `#/chamados`,
    `#/chamado/<id>`, `#/novo`, `#/usuarios`, `#/conta`): refresh e
    voltar/avançar funcionam; `mostrarAba` virou `irPara`/`processarRota`;
    detalhe do chamado é sub-tela (lista oculta, “Voltar” navega).
  - **Sidebar em blocos:** Menu / Administração (Usuários, só admin) /
    Conta (Alterar senha — **tela com form, `prompt()` eliminado**) /
    rodapé com usuário + toggles Som/Tema (switch) + Sair; mobile <860px
    vira **drawer** com hambúrguer e overlay; topbar com título +
    ações contextuais (Atualizar/Exportar) e sem dica de atalhos.
  - **Tela de Usuários** (antes modal): form em coluna própria
    (abre/fecha por “+ Novo usuário”), lista com busca, **select de papel
    inline**, **switch ativo/inativo com confirmação**, edição de
    nome/e-mail e redefinição de senha em painéis inline.
  - Verificação: `npm test` **52/52**, typecheck limpo, smoke de API
    (login/CRUD usuários/trocar-senha/401) e **Google fake 3 fases**
    (callback agora cai em `/`); temporários removidos (restou só o
    usuário real do dono no banco local).
- **Assistente no Novo chamado (2026-12-14):**
  - **Wizard em 4 passos** (Contrato → Plano → Atendimento → Enviar) com
    balão do assistente que muda por etapa, **trilha visual clicável**
    (mesmas classes `.assistente`/`.trilha` do cliente), validação ao
    avançar (contrato obrigatório) e **resumo em `dl`** antes de criar.
    Enter no meio do wizard avança em vez de criar; submit só no passo 4.
  - **Pré-preenchimento:** sugestão do contrato agora devolve também
    `tecnologia`/`prioridade` do último chamado (além de plano/bairro);
    último uso do atendente em `localStorage` (`netlens-novo-ultimo`);
    **responsável pré-preenchido com o e-mail logado**. Campos tocados
    pelo atendente não são sobrescritos (`dataset.tocado`).
  - **Após criar:** botão **“Enviar e-mail com resumo”** (`mailto:` com
    assunto/protocolo/contrato/link/validade; destino = responsável se
    tiver `@`), pré-visualização em `<details>`, “Copiar link” renomeado,
    “Criar outro” volta ao passo 1 reaplicando o último uso.
  - Corrigido bug: `processarRota()` tinha sido aninhado dentro do
    handler da tecla `R` e **não rodava na carga** (telas com hash caíam
    sempre na Visão geral); restaurado no fim do script junto com
    `carregarLista()`. Marcadores de debug de screenshot removidos
    (`MARKER-V2`, `#debug-hash`, `hash-test.html`).
  - Verificação: `npm test` **52/52**, typecheck limpo, smoke de API
    (criar + `/sugerir` com tecnologia/prioridade) e screenshot headless
    de `#/novo` com trilha/assistente renderizando.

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
4. **Regras/resumo/WhatsApp:** `src/diagnostico.ts` puro (FIBRA-01, ENTR-01,
   APAR-01, WIFI-01, WIFI-02, RADIO-01, INC-01; precedências ajustadas —
   ENTR-01 antes de APAR-01 com cabo ruim; rádio sempre ganha “conferir o
   sinal da antena no sistema do provedor”), limites em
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
| `src/http/atendimento.ts` | Criar/listar/detalhar, foto privada, fechamento, CSV, token |
| `src/http/submissao.ts` | Envio do cliente (consentimento, fotos, testes → grava tudo) |
| `src/http/medicao.ts` | `/__down`, `/__up`, verificação de rede (ASN) |
| `src/diagnostico.ts` + `diagnostico.test.ts` | Regras puras + limites |
| `src/resumo.ts` | Texto do resumo e link `wa.me` |
| `src/limpeza.ts` | Cron de 30 dias (D1 + R2) |
| `src/cliente-main.ts` | Fluxo do cliente (bundle via esbuild → `public/cliente-bundle.js`) |
| `src/config.ts` | Consentimento (versão), limites de tamanho, retenção |
| `public/cliente.html`, `public/atendimento/` | Telas (pt-BR, mobile-first) |
| `migrations/0001–0009` | Schema completo (0006: bairro + RADIO-01; 0007: responsável/prioridade/SLA; 0008: equipamentos/auditoria/métricas; 0009: usuários/sessões) |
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
4. (Opcional) Ligar a integração de equipamentos em produção: definir
   `EQUIPAMENTOS_SECRET` (secret) e rodar `portal/coletor/coletor.py` na
   rede do provedor; idem alertas por e-mail/WhatsApp e `MEDICAO_URL`.

## Limitações a lembrar

- Velocidade mede até a borda Cloudflare mais próxima (em local, até
  `localhost` — valores de loopback não servem para diagnosticar link).
  Celular no Wi-Fi baixo **não** prova falha do provedor; sem cabo, confiança ≤ média.
- Vários `PROVIDER_ASN` são aceitos (lista por vírgula), mas ASN não
  listado (parceiro/upstream) ainda marca tudo como “fora da rede” —
  validar nos primeiros testes reais.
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

Ao retomar: rode `./iniciar.sh`, abra http://localhost:8899 (a raiz cai no
painel com sessão/DEV_MODE; sem sessão abre o login) e siga o roteiro
manual. Se algo falhar ao subir, o log está em `portal/.run/wrangler.log`.
