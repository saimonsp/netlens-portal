# NetLens — Portal de Triagem (piloto)

Piloto para testar, com poucos chamados reais de um provedor pequeno, se o
cliente consegue enviar sozinho as informações de um problema de internet
pelo celular e se isso ajuda o atendente. Não é um produto comercial.

> Ferramenta de apoio à coleta de informações. Não substitui a análise do provedor.

O serviço, o atendimento e os prazos continuam sendo do provedor. O NetLens
só coleta e sugere uma causa provável com regras explícitas (sem IA).

## Status

- [x] **Etapa 1** — estrutura, banco (D1), fluxo do atendente e link único (48h)
- [x] **Etapa 2** — fluxo do cliente: consentimento, sintomas, fotos reduzidas sem EXIF, revisão e envio
- [x] **Etapa 3** — testes de velocidade (`@cloudflare/speedtest`, perfil reduzido) e checagem de rede (ASN)
- [x] **Etapa 4** — regras de diagnóstico (`src/diagnostico.ts`), resumo, botão do WhatsApp, testes
- [x] **Etapa 5** — fechamento do atendente, CSV, Cron de exclusão (30 dias), este README e roteiro manual

Roteiro completo de teste manual (inclui critérios de aceite): [`docs/roteiro-teste-manual.md`](docs/roteiro-teste-manual.md).

## Como funciona (resumo)

1. **Atendente** (`/atendimento`, protegido pelo Cloudflare Access) cria o
   chamado com código do contrato, tecnologia (fibra/rádio) e plano, e
   recebe um link único e aleatório válido por 48 horas.
2. **Cliente** abre o link no celular (sem login): aceita o consentimento
   (sem aceite, nada é coletado), responde o sintoma (incl. luz vermelha
   LOS), envia fotos opcionais da ONU/roteador (reduzidas no aparelho, sem
   EXIF; nunca etiquetas com senha) e pode fazer testes opcionais de
   velocidade: computador por cabo no roteador, Wi-Fi ao lado do roteador e
   Wi-Fi no cômodo com problema — cada um com download, upload, latência e
   jitter, e checagem do ASN da conexão.
3. Ao enviar, o servidor grava respostas, fotos (R2 privado) e resultados,
   calcula o **diagnóstico inicial automático** e monta o resumo. A tela
   do cliente mostra o diagnóstico e um botão para
   `https://wa.me/<número>?text=<resumo>` — o envio **não depende** de o
   WhatsApp abrir; o chamado já está gravado. A própria tela permite ao
   cliente acompanhar o status (recebido / em análise / concluído) pelo
   mesmo link (`GET /api/public/<token>/status`).
4. **Atendente** acompanha lista/detalhe (respostas, fotos, testes,
   diagnóstico), vê indicadores operacionais agregados no servidor
   (`/atendimento/api/analytics`: acurácia diagnóstico×causa real, taxa de
   INC-01, % com teste por cabo/foto, reincidência por contrato, tempos
   médios e bairros), fecha marcando causa real, nº de mensagens e se o
   resumo ajudou, e exporta tudo em CSV (41 colunas, com bairro,
   responsável, prioridade e prazo de SLA).
5. Um **Cron diário** agrega métricas por dia (histórico que sobrevive à
   retenção), limpa sessões/tokens expirados, exclui chamados e fotos
   vencidos e, no dia 1º, envia o relatório mensal por e-mail se configurado.

**Login e usuários:** a raiz `/` cai direto no painel quando há sessão
(sem sessão, redireciona para `/login`; `/atendimento` continua valendo).
O login (`/login`) segue o padrão dos sites: cartão centralizado com
**“Continuar com Google” sempre visível** no topo, divisor “ou”, e-mail +
senha (olho de mostrar/ocultar), “Esqueci minha senha” e botão Entrar;
sem nenhum usuário cadastrado aparece um aviso com link para **criar o
primeiro acesso** (sem troca surpresa de formulário). As telas auxiliares
(primeiro acesso, recuperar, redefinir) têm próprio cabeçalho e “← Voltar”.
A sessão usa cookie HttpOnly, senha PBKDF2 e papéis `admin`/`atendente`.

A navegação do painel é **menu lateral esquerdo** com blocos **Menu**
(Visão geral, Chamados com badge, Novo chamado), **Administração**
(Usuários — só admin) e **Conta** (Alterar senha), com as telas à direita;
no celular vira drawer com botão hambúrguer. Cada tela tem **endereço
próprio na URL com hash** (`#/`, `#/chamados`, `#/chamado/<id>`,
`#/novo`, `#/usuarios`, `#/conta`): refresh mantém a tela e o
voltar/avançar do navegador funciona. O rodapé da lateral traz o usuário
atual, os toggles **Som** e **Tema** e **Sair**. Usuários é uma tela
(listagem com busca, papel em select, switch ativo/inativo com confirmação,
 edição de nome/e-mail e redefinição de senha em painel inline) — só
admin cadastra/edita/desativa (a API `/atendimento/api/usuarios` responde
403/401 para atendente). Sem sessão válida, a API responde 401 — em
produção o Access continua como fator adicional, mas o e-mail precisa
estar cadastrado. Localmente, `DEV_MODE=1` libera o painel sem login
(só desenvolvimento).
O login usa **e-mail como usuário**
e oferece **Entrar com Google** (`/api/auth/google` → callback com
verificação RS256/JWKS do `id_token`): conta Google de e-mail já cadastrado
entra direto; com `GOOGLE_PERMITIR_CADASTRO=1`, o primeiro acesso cria o
atendente automaticamente — sem isso, qualquer conta Google tentaria
entrar, então o padrão é não cadastrar. Para ligar: criar projeto no
Google Cloud, OAuth consent + credenciais Web, redirect
`https://<dominio>/api/auth/google/callback`, e definir
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (secret).
Segurança do login: 5 falhas em 15 min bloqueiam o e-mail (HTTP 429),
“Esqueci minha senha” envia link de 1h por e-mail (Resend; resposta sempre
genérica) e dá para trocar a própria senha em **Conta → Alterar senha**
(menu lateral).
Operação: no detalhe de chamado não enviado dá para **gerar novo link**
(invalida o anterior); ao digitar um contrato conhecido, o formulário sugere
plano/bairro do último cadastro/coletor; `GET /saude` é o healthcheck para
monitoramento externo e `npm run verificar:producao` confere placeholders
de config antes do deploy.

**Integração com equipamentos (opcional):** o Worker não alcança a rede
local do provedor, então um coletor roda lá dentro (`portal/coletor/coletor.py`,
modos CSV — planilha do NMS/ERP — e SNMP com OIDs informados pelo operador)
e envia snapshots por contrato (`sinal_dbm`, `nivel_optico_dbm`, `los`,
modelo, uptime, clientes/canal Wi-Fi) para `POST /api/equipamentos/snapshot`
com o segredo `EQUIPAMENTOS_SECRET`. Com snapshot fresco, `FIBRA-01` pode
disparar pela OLT (LOS remoto ou nível ≤ −27 dBm) e `RADIO-01` ganha
confiança pelo sinal da CPE (≤ −75 dBm = alta; > −68 dBm descarta a antena
com evidência), sem depender de foto/teste do cliente. As listas do painel
aceitam paginação server-side (`?limite&deslocamento&busca&status&tecnologia`),
ações do atendente ficam em auditoria, e o nome do provedor vem de
`PROVIDER_NAME` (aplicado ao HTML pelo Worker).

## Rodar local (sem conta Cloudflare)

Pré-requisito: Node.js 22+.

```bash
cd portal
./iniciar.sh   # instala dependências se faltar, aplica migrations, sobe em http://localhost:8899
./parar.sh     # para o portal (porta 8899)
```

Ou manualmente:

```bash
npm install
cp .dev.vars.example .dev.vars   # apenas DEV_MODE=1, só para uso local
npm run db:migrate:local         # cria o D1 local em .wrangler/state
npm run dev                      # http://localhost:8899
```

Abra o painel em <http://localhost:8899/atendimento>. Crie um chamado,
copie o link e percorra o fluxo do cliente. Um token falso mostra a página
genérica “Link inválido ou expirado”. O `npm run dev` gera o bundle do
cliente (`public/cliente-bundle.js`, via esbuild) antes de subir o Worker.

Observações do ambiente local:

- A porta **8899** foi escolhida porque a 8787 já estava em uso na máquina
  de desenvolvimento. Outra porta: `npx wrangler dev --local --port <porta>`.
- Dados locais em `.wrangler/state/` (D1/R2 simulados pelo Miniflare).
  Para recomeçar do zero, apague essa pasta e rode `npm run db:migrate:local`.
- Localmente **não há Cloudflare Access** — o `.dev.vars` libera o painel
  com `DEV_MODE=1`. **Nunca** defina `DEV_MODE=1` em produção.
- O `request.cf.asn` local reflete a rede de saída da máquina; com
  `PROVIDER_ASN=0` (não configurado) a comparação retorna “não medida”.
  Os testes de velocidade locais medem até `localhost` — valores de
  loopback não representam nenhum link real.
- **Reinicie o `wrangler dev` após mudar arquivos em `public/`** se a tela
  servida parecer antiga: assets podem ficar com a versão do start.

Comandos úteis:

```bash
npm test             # testes unitários (regras, token, resumo, limpeza)
npm run typecheck    # tipos do Worker e do cliente
npm run build:client # gera public/cliente-bundle.js
```

## Configuração

Não há segredos no repositório. Valores não sensíveis ficam em `vars` no
`wrangler.jsonc`; ajuste antes de publicar:

| Variável | Significado | Padrão atual |
|---|---|---|
| `PROVIDER_NAME` | Nome exibido (não use nome/logo de empresa real sem autorização) | `Provedor Teste` |
| `PROVIDER_ASN` | ASN(s) público(s) do provedor (vários separados por vírgula), para marcar teste “fora da rede” | `0` (não configurado) |
| `WHATSAPP_NUMBER` | WhatsApp do provedor, só dígitos com DDI/DDD (ex.: `5511999999999`) | vazio (botão não aparece) |
| `WEBHOOK_URL` | URL que recebe `POST` JSON quando o cliente envia um chamado (notificação ao provedor) | vazio (desligado) |
| `RETENCAO_DIAS` | Dias até a exclusão automática de chamados/fotos | `30` |
| `EQUIPAMENTOS_SECRET` | Segredo do coletor de equipamentos (header `x-netlens-secret`); defina via secret em produção | vazio (ingestão desligada) |
| `MEDICAO_URL` | Origem de servidor de medição compatível (`/__down`, `/__up`) na rede do provedor | vazio (mede neste portal) |
| `RESEND_API_KEY` / `ALERTA_EMAIL_FROM` / `ALERTA_EMAIL_TO` | E-mail de alerta de novo chamado e relatório mensal (API Resend) | vazios (desligado) |
| `WHATSAPP_API_TOKEN` / `WHATSAPP_PHONE_ID` / `ALERTA_WHATSAPP_TO` | WhatsApp Cloud API para alerta de novo chamado | vazios (desligado) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Login com Google (OAuth2/OIDC do Google Cloud); segredo via `wrangler secret put` | vazios (botão some) |
| `GOOGLE_PERMITIR_CADASTRO` | `1` auto-cadastra atendente no primeiro login Google; senão só e-mails já cadastrados entram | vazio (não cadastra) |
| `LIMITE_CABO_PCT` / `LIMITE_WIFI_LADO_PCT` / `LIMITE_WIFI_COMODO_PCT` | Limiares (%) das regras de diagnóstico, para calibrar pós-piloto sem redeploy | vazios (= 60/50/40) |

Outras configurações no código:

- Limites das regras: `LIMITES_PADRAO` em `src/diagnostico.ts`
  (cabo até 60% do plano — fronteira inclusiva —, Wi-Fi ao lado <50% do
  cabo, cômodo <40% do ao lado; ENTR-01 precede APAR-01 quando o cabo vai
  mal; rádio sem evidência nas regras vira `RADIO-01`)
  — valores iniciais, **ainda não calibrados**.
- Retenção: `DIAS_RETENCAO` em `src/config.ts`, sobrescrevível pela var
  `RETENCAO_DIAS` (padrão 30 dias, da criação do chamado).
- Versão do texto de consentimento: `CONSENTIMENTO_VERSAO` em `src/config.ts`
  (mude o texto em `public/cliente.html` e incremente a versão juntos).
- O plano de cada cliente é informado pelo atendente na criação do chamado
  (velocidade de download em Mbps), não há tabela de planos.

## Publicar em produção (passo a passo)

Pré-requisitos: conta Cloudflare e Node.js 22+. Esteja na pasta `portal/`.

1. **Entrar na conta:**

   ```bash
   npx wrangler login
   ```

2. **Criar o banco D1** e anotar o `database_id` impresso:

   ```bash
   npx wrangler d1 create netlens-portal
   ```

   No `wrangler.jsonc`, substitua `database_id` e `preview_database_id`
   pelo ID obtido (hoje estão como `local-dev-placeholder-…`).

3. **Criar o bucket R2** das fotos (habilitar o R2 pode pedir cadastro de um
   meio de pagamento, mesmo no nível gratuito; o piloto fica dentro do
   free tier — 10 GB-mês — mas nenhuma cobrança é esperada nesse volume):

   ```bash
   npx wrangler r2 bucket create netlens-portal-fotos
   ```

4. **Ajustar as variáveis** no `wrangler.jsonc`: `PROVIDER_NAME` (nome
   fictício até ter autorização), `PROVIDER_ASN` (ASN real do provedor) e
   `WHATSAPP_NUMBER` (só dígitos, com DDI/DDD). Chaves e segredos
   (`EQUIPAMENTOS_SECRET`, `RESEND_API_KEY`, `WHATSAPP_API_TOKEN`)
   devem ir por `wrangler secret put`, nunca no `wrangler.jsonc`.

5. **Aplicar as migrations no D1 remoto:**

   ```bash
   npm install
   npm run db:migrate:remote
   ```

6. **Publicar** (o script gera o bundle do cliente e faz o deploy):

   ```bash
   npm run deploy
   ```

   Anote a URL `https://<nome>.<subdomínio>.workers.dev` impressa pelo
   Wrangler. As mudanças de Cron podem levar alguns minutos para valer.

7. **Proteger o painel com o Cloudflare Access:**
   - Ative o **Zero Trust** na conta (o plano gratuito cobre até 50
     usuários; pode pedir cadastro de pagamento mesmo sem custo).
   - Em **Zero Trust → Access → Applications**, crie um app self-hosted
     para o hostname do Worker (ex.: `netlens-portal.voce.workers.dev`)
     com o caminho `/atendimento/*` — isso cobre a tela e a API do
     atendente, incluindo fotos e CSV. O fluxo do cliente (`/c/…`) fica
     fora, de propósito.
   - Na policy, `Allow` apenas os e-mails dos atendentes (lista explícita
     ou domínio de e-mail deles).
   - Teste em janela anônima: abrir `/atendimento` deve redirecionar ao
     login; depois de entrar, criar um chamado deve funcionar. Se a API
     responder 401 mesmo logado, confira se o app cobre o hostname/caminho
     certos e se não há outra policy mais específica liberando por cima.

8. **Smoke test em produção:** siga `docs/roteiro-teste-manual.md`,
   começando pelo fluxo completo num chamado de teste: atendimento →
   link → cliente (com um teste de velocidade) → diagnóstico → botão do
   WhatsApp → fechamento → CSV. Confira também no DevTools do navegador que
   os testes de velocidade só falam com a própria origem (nada de
   `speed.cloudflare.com`) e que, no Wi-Fi do provedor, a verificação de
   rede diz “na rede do provedor” (e, nos dados móveis, “fora da rede”).

**Atualizar depois:** `npm run db:migrate:remote` (se houver migration
nova) e `npm run deploy`. **Rollback:** pelo painel do Worker
(Deployments) ou `npx wrangler rollback`, conforme a versão do Wrangler.

**Custos:** dentro dos níveis gratuitos (Workers/D1/R2/Access free), o
piloto de ~10 chamados não deve gerar custo. R2 e Zero Trust podem exigir
cadastro de cartão para ativar, mesmo sem cobrança no volume do piloto.
Fique de olho no painel de uso/billing após publicar.

## SaaS: tenants, assinatura e campo (Fases D–E)

- **Tenant = provedor.** A tabela `tenants` guarda a configuração de cada
  um (nome, ASN(s), WhatsApp, webhook, URL de medição, destinatários de
  alerta, segredo do coletor, flags de Access/Google); essas colunas têm
  precedência sobre os `vars` do Worker (que seguem como fallback global).
  Sessões, chamados, fotos, equipamentos, auditoria e métricas são
  escopados por `tenant_id` em todas as queries.
- **Login sem slug:** o tenant é resolvido pelo e-mail (primeiro tenant
  que tem aquele usuário) ou o tenant padrão. Admin do tenant padrão
  cria provedores em `POST /api/admin/tenants` (com o primeiro admin do
  novo provedor); `GET /api/admin/tenants` lista sem segredos.
- **Assinatura:** tenant novo nasce em `trial` de 14 dias; vencida/inadimplente
  (3 dias de graça em `past_due`) o Cron bloqueia — APIs do atendente e do
  campo respondem 403 e o painel vira a página de bloqueio (login, saúde e
  fluxo do cliente por token seguem fora). O gateway fala por
  `POST /api/assinaturas/webhook` (header `x-assinatura-secret`,
  fail-closed sem o segredo); o gateway concreto é decisão de produto.
- **Campo offline-first:** em `/campo` o técnico salva no IndexedDB e
  sincroniza idempotente (`client_uuid`) quando a rede volta; o registro
  nasce `pendente` e só vale após aprovação em `/atendimento/api/campo/*`
  (aprovar/rejeita registra quem decidiu). Fotos offline ficam para depois.

- **Finalização:** o atendente pede a confirmação do cliente (link novo,
  prazo de 48h) e só finaliza após o cliente confirmar a resolução — ou com
  justificativa registrada. Sem resposta no prazo, o Cron encerra sozinho
  registrando o motivo.
- **Coleta técnica:** equipamentos do provedor são cadastrados por
  identificação e as coletas são solicitadas por chamado (equipamento do
  cliente por contrato/serial/MAC), executadas pelo `portal/coletor` na rede
  do provedor (`--coletas`, CSV ou SNMP) com resultado no detalhe.

## Limitações conhecidas

- **Teste de velocidade:** mede até a borda Cloudflare mais próxima do
  cliente (onde o portal está hospedado), não um servidor dentro do
  provedor — para isso seria preciso hospedar um LibreSpeed na rede do
  provedor (evolução futura). Mede download/upload/latência/jitter no
  navegador, com perfil reduzido (~130 MB por ponto, no máximo); velocidade
  baixa num celular no Wi-Fi **não** prova falha do provedor — por isso há
  o teste por cabo e a regra de confiança. O envio de resultados à
  Cloudflare pela lib de medição foi desligado (`logAimApiUrl: null`) e
  verificado no navegador que só a própria origem é acessada.
- **ASN:** a comparação aceita vários ASNs configurados (lista separada
  por vírgula em `PROVIDER_ASN`). Se os clientes saem para a internet por
  ASN não listado (parceiro/upstream), os testes serão marcados “fora da
  rede” — valide com clientes reais logo no início do piloto.
- **Fotos no iPhone:** a redução usa `<img>` + canvas (melhor suporte a
  orientação EXIF) e reencoda JPEG sem EXIF. Em Safari antigo a orientação
  pode divergir; valide no roteiro manual com uma foto do aparelho real.
- **Jitter/latência** são do navegador até a borda Cloudflare, não um
  diagnóstico de rede fim a fim do provedor.
- **Link do cliente na URL:** como qualquer link por URL, quem tiver o
  link completo pode abri-lo e ele aparece em logs de requisição da
  plataforma. Não compartilhe logs/links completos fora do fluxo do
  atendimento; o token expira em 48h e só dá acesso àquele chamado.
- **Cron local** não roda sozinho em `wrangler dev` (disparo manual pelo
  endpoint local, ver roteiro); em produção roda diariamente às 03:00 UTC.
- **Planos gratuitos:** Workers/D1/R2/Access free têm limites diários;
  para o volume do piloto são suficientes, mas chamadas reais extensas
  pedem revisão de custos/limites.

## Privacidade e segurança (resumo)

Sem CPF, nome ou senhas. Banco guarda o mínimo (nunca o IP completo; o ASN
numérico do teste é guardado). Fotos em R2 privado, servidas só pela rota
do atendente autenticado. Token do link com hash SHA-256 no D1, 48h, um
único envio. Todas as entradas validadas no servidor; foto limitada a
1 MiB após redução e verificada por magic bytes. Exclusão automática em
30 dias. Segredos fora do repositório (o app não usa chaves próprias: os
bindings são a permissão).

---

Ferramenta de apoio à coleta de informações. Não substitui a análise do provedor.
