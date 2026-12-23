# Changelog

Todas as mudanças relevantes deste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [0.27.1] - 2026-12-23

### Alterado

- **Admin → Usuários:** a tela agora lista somente os **administradores
  do provedor** (os demais usuários são gerenciados no painel do próprio
  provedor) e o formulário cria apenas administradores. +1 teste.

## [0.27.0] - 2026-12-22

### Adicionado

- **Editar e excluir em todos os cadastros:** grupos/filas, artigos da
  base de conhecimento, regras de automação, problemas-mestre,
  equipamentos do provedor, anexos e tokens de API revogados agora têm
  edição/exclusão na interface, com validação no servidor:
  grupo em uso (chamados/usuários/regras), problema com chamados
  vinculados, equipamento com coletas e token ainda ativo respondem 409;
  excluir anexo apaga também o objeto no R2. +12 testes.

## [0.26.2] - 2026-12-22

### Removido

- **Código morto:** `listarTimeline` (a tela de detalhe já monta a
  timeline inline); o teste restante cobre só o que é usado
  (`filtrarEventosDoCliente`).

### Documentação

- **Roteiro de teste de usabilidade** (`portal/docs/roteiro-teste-usabilidade.md`):
  preparação, regras do mediador, 5 tarefas com critério de sucesso,
  folha de observação e consolidação por severidade.

## [Não lançado]

## [0.26.1] - 2026-12-22

### Corrigido

- **Acessibilidade do painel (WCAG A/AA):** na lista de chamados, o
  cartão não é mais `role="button"` com checkbox e botão dentro
  (interativos aninhados); o clique do mouse continua abrindo o chamado
  e o botão "Detalhes" segue focável. Badges vermelhos usam
  `--cor-sobre-erro`, com contraste correto no tema escuro.
- Auditoria axe ampliada: 36 telas (todas as rotas do painel e seções do
  admin, temas claro e escuro) sem violações.

## [0.26.0] - 2026-12-22

### Adicionado

- **Catálogo de planos:** o admin da plataforma cadastra planos (código,
  nome, valor mensal, descrição, ordem e ativo) em Admin → Integrações,
  com edição e exclusão (bloqueada se houver provedor usando ou se for o
  último ativo). O plano de cada provedor (Provedores → Configurar)
  sugere os códigos do catálogo, e o valor mensal da assinatura passa a
  vir do plano do tenant, com fallback ao valor único antigo. Migration
  0031 (tabela `planos`, aplicada local e remota). +7 testes.

## [0.25.0] - 2026-12-21

### Adicionado

- **Editar e excluir categorias:** na tela Categorias do administrador,
  cada item ganhou **Editar** (preenche o formulário, que passa a
  "Salvar alterações" com opção de cancelar) e **Excluir** (com diálogo
  de confirmação estilizado). Novos endpoints
  `POST /atendimento/api/categorias/:id/atualizar` e `/:id/excluir`,
  restritos ao admin do provedor e isolados por tenant (404 fora dele);
  a listagem passou a devolver o `id` de cada categoria. +2 testes.

### Alterado

- **Refatoração do front:** o wizard de novo chamado (passos, resumo,
  e-mail e link gerado) saiu do `main.js` para
  `front/atendimento/wizard.js`; helpers compartilhados
  (`textoTecnologia`) foram para `ui.js`. O `main.js` chega a 2.765
  linhas (eram 3.636 no início do ciclo).

## [0.24.10] - 2026-12-21

### Corrigido

- **Favicon 404 em todas as páginas:** o console registrava um 404 de
  `/favicon.ico`; agora há `public/favicon.svg` (marca NetLens)
  referenciado em todas as telas.
- **Botão de tema no login:** o texto "Tema escuro" quebrava em duas
  linhas no celular; agora fica em uma linha (`nowrap`).

## [0.24.9] - 2026-12-21

### Corrigido

- **Menu lateral sem ação:** desde a centralização do menu em
  `menu.js`, os itens eram injetados no `DOMContentLoaded` — depois de
  `admin.js`/`atendimento.js` ligarem os cliques nos itens (que ainda não
  existiam). O `menu.js` agora injeta imediatamente quando os contêineres
  já estão no DOM (script no fim do body), antes dos demais scripts.

## [0.24.8] - 2026-12-21

### Alterado

- **Refatoração do front:** o cache de grupos/filas saiu do `main.js`
  para `front/atendimento/grupos.js` (`carregarGrupos`/`obterGrupos`),
  consumido pelos selects do painel e pela lista de usuários via
  injeção. Sem mudança de comportamento.

## [0.24.7] - 2026-12-21

### Alterado

- **Refatoração do front:** as telas de Categorias e Base de
  conhecimento do admin saíram do `main.js` para
  `front/atendimento/categorias-kb.js` (módulo ES com
  `iniciarCategoriasKb()`). Sem mudança de comportamento.

## [0.24.6] - 2026-12-21

### Alterado

- **Refatoração do front:** a lista de usuários (renderização, painel de
  edição/senha por usuário, filtro de busca e `carregarUsuarios`) saiu do
  `main.js` para `front/atendimento/usuarios.js`; `gruposCache` entra por
  injeção (`obterGrupos`). Sem mudança de comportamento.

## [0.24.5] - 2026-12-21

### Alterado

- **Refatoração do front:** os formulários de usuário e grupo e a lista
  de grupos saíram do `main.js` para `front/atendimento/usuarios.js`
  (módulo ES com `iniciarUsuarios({ carregarGrupos, carregarUsuarios })`).
  Sem mudança de comportamento.

## [0.24.4] - 2026-12-21

### Alterado

- **Refatoração do front:** as telas de Automações e Tokens de API saíram
  do `main.js` para `front/atendimento/integracoes.js` (módulo ES com
  `iniciarIntegracoes()`), seguindo o padrão de agenda/analytics/
  assinatura. Sem mudança de comportamento.

## [0.24.3] - 2026-12-21

### Corrigido

- **Portal do cliente sem link:** abrir `/portal` direto mostrava
  "Erro 404"; agora a página explica que o link é inválido ou expirou e
  pede um novo ao provedor.
- **Controles nativos no tema escuro:** radios e checkboxes usam a cor
  de destaque (`accent-color`), mantendo o contraste nos dois temas.

### Documentação

- Handoff atualizado (seção 7 do `plano-saas.md` e `CONTINUAR.md`) para o
  estado real: sistema completo e no ar; restam os itens de operação do
  dono.

## [0.24.2] - 2026-12-21

### Corrigido

- **Alternador de tema padronizado:** o botão solto abaixo da barra
  superior saiu. Na Administração ele foi para o rodapé da sidebar (com
  switch, igual ao painel), no login para o cabeçalho do card, e em
  campo/portal alinhado à direita. O `cliente.html` tinha dois
  alternadores duplicados — ficou só o do cabeçalho. O `tema.js` agora
  também acende o switch quando o tema escuro está ativo.

## [0.24.1] - 2026-12-21

### Corrigido

- **Alinhamento dos itens do menu lateral:** a regra global de `button`
  centralizava o conteúdo dos itens `<button>` (só o link "Registro de
  campo" ficava à esquerda). `.menu-item` agora força
  `justify-content: flex-start`, deixando ícone, rótulo e badges
  alinhados à esquerda em todas as telas e no drawer do celular.

## [0.24.0] - 2026-12-21

### Alterado

- **Menus das sidebars centralizados:** os itens do menu do painel de
  atendimento e da Administração agora vivem em um único
  `public/menu.js`, renderizado nos contêineres `data-menu-container` de
  `admin.html` e `atendimento/index.html` — fim do markup duplicado.

### Adicionado

- **Dados de amostra locais reproduzíveis:** `scripts/seed-local.sql`
  popula o D1 local com usuários, chamados, visitas, registros de campo,
  artigos de KB e um problema-mestre para navegar a interface.

## [0.23.0] - 2026-12-17

### Adicionado

- **Histórico de eventos do gateway com "ver mais":** em Minha
  assinatura, a lista mostra 10 eventos e o botão carrega mais 10 por vez
  até 50 (o total vem do servidor; ?eventos= é validado entre 10 e 50).

## [0.22.0] - 2026-12-17

### Adicionado

- **2ª via PIX no pagamento em aberto:** o card da cobrança pendente em
  Minha assinatura mostra o QR code e o código PIX copia-e-cola (com
  validade), consultados no Asaas sob demanda. A cobrança é validada
  contra a assinatura do próprio provedor antes da consulta (id de outro
  provedor responde 404).

## [0.21.0] - 2026-12-17

### Adicionado

- **Tipografia Rubik embarcada:** a fonte da referência de identidade
  (licença OFL, arquivo variável 100–900 com o texto da licença junto)
  agora é servida pelo próprio Worker e usada em todas as telas —
  sem dependência de CDN e compatível com a CSP restrita.

## [0.20.0] - 2026-12-17

### Adicionado

- **PWA offline no `/campo`:** manifest com ícones próprios e service
  worker que guarda o shell da tela, permitindo reabrir o Registro de
  campo sem rede (a fila offline em IndexedDB continua sincronizando
  quando a conexão volta).

### Corrigido

- **Auditoria axe (WCAG 2.1 AA + boas práticas) zerada:** o painel e o
  `/admin` ganharam `h1` de página e a grade semanal da agenda virou
  região focável (`tabindex`), eliminando todas as violações nas telas
  de login, painel (visão/chamados/agenda), campo e admin.

## [0.19.0] - 2026-12-17

### Adicionado

- **Melhorias de usabilidade (P1 da análise de UX):** diálogo modal
  estilizado no lugar de `confirm`/`prompt` (com foco preso e Esc),
  link "Pular para o conteúdo", foco indo ao título ao abrir o detalhe e
  voltando ao card ao fechar, foco preso no visualizador de fotos, e
  `/campo` com seção de equipamento recolhível e barra de ações fixa
  ("Salvar neste aparelho"/"Sincronizar agora" sempre ao alcance).

### Alterado

- "Voltar ao painel" padronizado como botão secundário (não mais link
  cru) nas páginas fora do app.

## [0.18.0] - 2026-12-17

### Adicionado

- **Melhorias de usabilidade (P0 da análise de UX):** filtros recolhíveis
  no celular com contador de ativos (busca, visões e ordenação sempre
  visíveis), alvos de toque de 44px em telas touch (24px para caixas de
  seleção), esqueleto de carregamento na lista e botões em estado ocupado
  ("Salvando…"/"Finalizando…") durante atribuição e finalização.

### Alterado

- Ação "Atualizar" única (removida a duplicata da barra de filtros) e
  datas do filtro com rótulos visíveis "De" e "Até".

## [0.17.0] - 2026-12-17

### Adicionado

- **Corrigir dados de cobrança:** em Minha assinatura o administrador do
  provedor atualiza e-mail, CPF/CNPJ e forma de pagamento da assinatura
  direto no Asaas (cliente e assinatura), com validações e 502 quando o
  gateway recusa.
- **Aviso de vencimento da mensalidade:** o Cron diário avisa o provedor
  (webhook, e-mail e WhatsApp configurados) quando a assinatura vence em
  até 3 dias ou já venceu, no máximo uma vez a cada 20h por tenant.

## [0.16.0] - 2026-12-17

### Adicionado

- **Tema claro e escuro em todas as telas:** alternador compartilhado
  (`/tema.js`) no painel, `/admin`, `/campo`, portal do cliente e login,
  com preferência do sistema como padrão e escolha do usuário persistida
  por aparelho.

### Alterado

- **Nova identidade visual inspirada no padrão de sistemas de NOC de
  provedor:** navy profundo (`#0A294F`) como cor primária, cartões e
  pílulas arredondados, paletas claro e escuro completas e revisadas
  (texto, borda, destaque, avisos, erro e sucesso) em todas as variantes
  de tema.

### Corrigido

- Círculo decorativo dos KPIs cobria o ícone nos cards de métrica.

## [0.15.0] - 2026-12-17

### Adicionado

- **Assinatura acessível mesmo bloqueada:** a tela Minha assinatura e as
  rotas de pagamento seguem funcionando com a assinatura bloqueada
  (página `/assinatura` + link "Pagar e regularizar agora" na tela de
  bloqueio) — antes o provedor bloqueado não conseguia pagar.
- **Pagamento em aberto em destaque:** a cobrança pendente/vencida mais
  antiga aparece em card próprio com valor, vencimento e botão Pagar.
- **Cancelar assinatura pelo provedor:** remove a assinatura no Asaas e
  desvincula o gateway do tenant, mantendo o acesso até o fim do período
  já pago.

### Alterado

- **Minha assinatura redesenhada:** estado em cards com selo de status
  (em vez de uma linha longa), cobranças com selos de situação e links,
  últimos eventos do gateway e vencimentos do Asaas sem deslocamento de
  fuso.
- `analytics` e `assinatura` extraídos do `main.js` para módulos ES.

## [0.14.0] - 2026-12-17

### Adicionado

- **Segurança:** CSP e anti-clickjacking em páginas e APIs, rate-limit
  dos endpoints públicos (60/min por IP; webhook 300/min) e webhooks de
  saída assinados (HMAC-SHA256) com histórico de entregas e retry.
- **UX do painel:** filtro por período de abertura, seleção múltipla com
  ações em lote (grupo/responsável/prioridade, CSV da seleção), visões
  salvas de filtros e atalhos de teclado.
- **Assinatura self-service:** o administrador do provedor vê plano,
  mensalidade e cobranças, e assina direto pelo painel (checkout Asaas)
  com o valor do plano definido pela plataforma em Admin → Integrações.

### Alterado

- **Refatoração do front do painel:** `atendimento.js` passou a ser
  gerado pelo esbuild a partir de módulos ES (`front/atendimento/`,
  com a agenda extraída) mantendo o mesmo artefato publicado.

### Corrigido

- Entrega de webhooks deixou de ser best-effort silenciosa: falhas
  ficam registradas no D1 e são reenviadas pelo Cron com backoff.

## [0.13.0] - 2026-12-17

### Adicionado

- **Gateway de cobrança Asaas:** webhook interno de assinaturas com
  idempotência e ordem dos eventos de gateway (migration 0027),
  adaptador do webhook do Asaas com mapeamento de eventos de
  pagamento/assinatura, cliente da API do Asaas, criação de assinatura
  pelo Admin → Cobrança e reconciliação diária no Cron (com retenção
  dos eventos de gateway e verificação prévia por tenant).
- **Admin → Integrações:** tela com a saúde do Asaas e as configurações
  de integração persistidas no D1 (migration 0028).
- **Dashboard do `/admin`:** saúde em cards por serviço com alerta,
  card de serviços, usuários por provedor, card de usuários com total e
  ativos/inativos, cards compactos que navegam para os dados que
  mostram.
- **Cobrança no `/admin`:** visão de pagamentos por provedor com
  histórico e cards-resumo que filtram os provedores por situação.

### Alterado

- Configuração de cobrança movida para Provedores → Configurar; menus
  de configuração do painel do provedor separados por tela e restritos
  a administradores (as rotas de configuração também exigem papel
  admin).
- Mensagens de validação nativas do navegador traduzidas para pt-BR e
  títulos duplicados das telas removidos (h2 só para leitores de tela).

## [0.12.0] - 2026-12-15

### Adicionado

- **Filtros e criticidade na lista de chamados:** ordenação no servidor
  (mais críticos primeiro — pontuação de SLA vencido/vencendo,
  prioridade, link/confirmação expirando, dias de espera e reincidência;
  mais recentes/antigos/prazo de SLA/prioridade), filtros por prazo de
  SLA (vencidos, vence em até 4h) e por responsável, selo "Crítico" e
  borda de alerta nos cards que mais precisam de atenção.
- **Barra de ações fixa no detalhe:** ao rolar o chamado, uma barra
  sticky com protocolo/status/SLA e atalhos (Responder, Visita,
  Confirmação, Coleta, Atribuir, Finalizar) leva direto à seção, sem
  precisar caçar caixas na página.
- **Webhooks de saída do ciclo de vida:** `chamado_atribuido`,
  `chamado_fechado`, `visita_agendada`, `visita_reagendada`,
  `visita_concluida`, `visita_cancelada` e `registro_campo_decidido`
  para a URL do tenant (precedência) ou `WEBHOOK_URL`, com timeout de 3s
  e best-effort (falha nunca derruba a ação).

## [0.11.0] - 2026-12-15

### Adicionado

- **Portal do cliente por chamado:** na lista do contrato, "Ver" abre o
  detalhe do chamado com resumo (status, sintoma, diagnóstico, prazo),
  próxima visita agendada, conversa completa (sem notas internas),
  envio de mensagens e confirmação de resolução com CSAT — tudo pelo
  mesmo link mágico do contrato, sem senha. Novos endpoints
  `GET /api/portal/:token/chamados/:protocolo` e POST
  `.../mensagens` / `.../confirmar` (protocolo de outro contrato → 404).

### Alterado

- Inputs de todos os tipos textuais (search, e-mail, senha, datas)
  entram na regra base única de altura/borda/fundo.

## [0.10.0] - 2026-12-15

### Adicionado

- **Alerta diário de agenda no Cron:** o job diário lista as visitas que
  precisando reagendar (vencidas sem realização + não produtivas sem
  retomada) por tenant e avisa pelos canais configurados (webhook do
  tenant, e-mail Resend e WhatsApp Cloud API, com precedência da config
  do tenant). Sem canais configurados, nada é enviado (o painel segue
  como fonte). Resultado do Cron expõe `visitasPrecisandoReagendar`.

## [0.9.0] - 2026-12-15

### Adicionado

- **Agendar nova visita a partir de uma cancelada:** itens de "precisa
  reagendar" (não produtiva aprovada) e visitas canceladas no detalhe
  ganham "Agendar nova visita" — a nova nasce ligada à anterior
  (`reagendada_de_id`, migration já existente) e a cadeia fica completa.
  Validação: visita anterior precisa ser do mesmo chamado (400 caso
  contrário).

## [0.8.1] - 2026-12-15

### Corrigido

- **Admin bloqueado como "visualizador" ao reagendar:** a guarda de
  função do painel bloqueava qualquer usuário com
  `funcao='visualizador'` em ações de escrita, inclusive com papel
  admin (o admin do tenant padrão estava exatamente nesse estado).
  Agora papel admin tem acesso total no painel, função operacional só
  vale para atendente, e criar/editar usuário normaliza
  `funcao=''` para admins (inclusive ao promover atendente → admin).

## [0.8.0] - 2026-12-15

### Alterado

- **Detalhe do chamado otimizado:** grade em duas colunas no desktop
  (conteúdo à esquerda, ações/contexto à direita com atribuição e
  fechamento), informações compactas em grade de pares rotulo/valor,
  seções secundárias recolhíveis (equipamento, diagnóstico, KB, anexos,
  portal, problema relacionado) e timeline com rolagem própria.
- **Listas compactas em todo o app:** cards de chamados em duas linhas
  (protocolo/status/tempo/ações numa linha, meta na outra), espaçamentos
  menores e sem hover lift em usuários, timeline, coletas, pendências de
  campo e itens do `/admin`. Verificado com Chromium headless.

## [0.7.0] - 2026-12-15

### Alterado

- **Padronização visual em todas as telas:** sistema único de botões
  (padrão 42px alinhado aos inputs; compacto 34px para ações inline em
  listas/cartões/topbar/paginação), inputs/selects com altura única,
  chips, títulos (h1/h2) e ícones (20px) na mesma escala no painel, no
  `/campo`, no portal do cliente e no `/admin`; links com classe
  `secundario` agora renderizam como botão de verdade.

### Corrigido

- **`/campo` não salvava nada desde a 0.4.0:** o parâmetro `store` de
  `comStore` era sombreado pelo `const store` interno (TDZ) — toda a
  fila offline e a foto falhavam no navegador. Corrigido e verificado
  com Chromium headless (busca de contrato → salvar → sincronizar →
  pendente de aprovação, zero erros JS).
- Inputs sem atributo `type` no `/campo` não recebiam o estilo base e
  `[hidden]` perdia para `display:flex` (ex.: botão "Remover foto"
  visível sem foto; bloco de admin visível para não-admins).

## [0.6.1] - 2026-12-15

### Corrigido

- **Detalhe do chamado quebrava sem anexos** (`pVazia is not defined`):
  variável declarada `pVazio` e usada como `pVazia` na seção de anexos.
- **Lista de chamados vazia ("0 de N"):** o select de categoria era
  repopulado com a 1ª opção de valor `""` e o código forçava `"todos"`
  (inexistente), filtrando tudo. A 1ª opção do filtro agora vale
  `"todos"`, restauração de valor é protegida e o filtro trata `""` como
  todas. Verificado em Chromium headless (lista + detalhe + agenda).

## [0.6.0] - 2026-12-15

### Alterado

- **Agenda em calendário semanal:** a lista poluída virou grade de 7 dias
  (Seg–Dom) com navegação entre semanas, dia atual destacado, cartões de
  visita por horário/status (agendada, realizada, cancelada, reagendada
  com ↻) e painel de ações ao clicar; KPIs compactos em uma linha e
  "precisa reagendar" recolhido em detalhes. Sem mudança de backend
  (reusa `GET /atendimento/api/agenda?de=&ate=`).

## [0.5.0] - 2026-12-15

### Adicionado

- **Agenda operacional com reagendamento rastreado:** reagendar cria a
  nova visita ligada à antiga (cadeia completa + motivo, migration 0026);
  tela de Agenda com KPIs (hoje, atrasadas, precisa reagendar, realizadas
  30d), filtros (hoje, atrasadas, próximas, realizadas, não produtivas,
  reagendadas, todas), lista calculada de **precisa reagendar** (vencidas
  sem realização + não produtivas sem retorno) e ações inline
  (concluir/cancelar/reagendar); badge de atrasadas no menu lateral.

## [0.4.1] - 2026-12-15

### Corrigido

- **Retenção incompleta no Cron:** a limpeza de 30 dias só conhecia as
  tabelas originais — `eventos_chamado`, `auditoria`, `visitas_tecnicas`,
  `anexos_chamado` (arquivos no R2), `coletas_tecnicas` e
  `registros_campo` de chamados excluídos ficavam órfãos para sempre, e
  registros de campo avulsos nunca venciam. A limpeza agora cobre todas
  as filhas (artigos de KB são desvinculados, não apagados) e expira
  registros de campo antigos com suas fotos.

## [0.4.0] - 2026-12-15

### Adicionado

- **Foto do equipamento no `/campo` (Fase 2):** captura com a câmera do
  celular, redução automática no aparelho, guarda offline no IndexedDB e
  envio na sincronização (R2, chave por tenant/uuid); a fila de aprovação
  ganha "Ver foto". **Leitor de código de barras/QR** da etiqueta via
  BarcodeDetector (com fallback para digitação onde não há suporte).

## [0.3.0] - 2026-12-15

### Adicionado

- **Atendimento em campo guiado (`/campo`, Fase 1):** busca de contrato
  existente com cache offline dos recentes, contexto com chamados/
  visitas do contrato e última coleta, troca de chamado/visita durante
  o registro, resultado da visita com **motivo de visita não produtiva**,
  equipamento e medições estruturados (sinais antes/depois, LOS, modelo
  e seriais, velocidades locais, serviço executado e próxima ação). A
  aprovação fecha a visita vinculada (concluída ou cancelada).

## [0.2.1] - 2026-12-15

### Corrigido

- **Criar provedor falhava com erro 500 no D1** (`16 values for 17
  columns`): o INSERT de `tenants` tinha um placeholder a menos após a
  entrada das colunas de SLA. Corrigido e coberto por teste de regressão
  (colunas × valores × placeholders × binds) + bateria E2E local completa.

## [0.2.0] - 2026-12-15

Primeira release do NetLens como SaaS multi-tenant de service desk para
provedores (sai da versão-piloto 0.1.0): multi-tenancy com assinaturas,
triagem com confirmação do cliente e análise ANATEL/RGC, operação de
campo offline, service desk completo (timeline, SLA comercial, base de
conhecimento, visitas, grupos, automações, portal do cliente e tokens de
API) e portal de administração da plataforma em `/admin`. Deploy no
Cloudflare Workers (D1/R2) em https://netlens-portal.netlens-portal.workers.dev

### Adicionado

- **Schema (migrations 0006–0010):** bairro e RADIO-01 (0006); responsável,
  prioridade e prazo de SLA (0007); equipamentos, auditoria e métricas
  diárias (0008); usuários/sessões do login próprio (0009); rate-limit de
  login, recuperação de senha e plano/bairro no coletor (0010).
- **Diagnóstico:** RADIO-01 como código próprio, precedência ENTR-01 antes
  de APAR-01 com cabo ruim, limiar de 60% inclusivo e limites configuráveis
  por env (`LIMITE_*_PCT`).
- **Painel:** dashboard com analytics operacional (`/atendimento/api/analytics`),
  alerta sonoro/atualização automática, cards de chamados em 2 linhas,
  navegação por menu lateral + router por hash (`#/`, `#/chamados`,
  `#/novo`, `#/usuarios`, `#/conta`), tela de Usuários completa, wizard em
  4 passos no Novo chamado (sugestão por contrato, pré-preenchimento,
  envio do resumo por e-mail) e acompanhamento pós-envio do cliente.
- **Login próprio:** senha PBKDF2, primeiro-admin automático, papéis
  admin/atendente, sessão HttpOnly, **login com Google** (OAuth2/OIDC,
  auto-cadastro só com `GOOGLE_PERMITIR_CADASTRO=1`), recuperação de senha
  por e-mail, troca de senha e limpeza de sessões/tokens no Cron.
- **Integrações:** coletor de equipamentos (`portal/coletor/coletor.py`,
  CSV/SNMP) com snapshot (`/api/equipamentos/snapshot`), webhook a cada
  envio, alertas opcionais por e-mail (Resend) e WhatsApp Cloud API,
  relatório mensal por e-mail, `MEDICAO_URL`, branding por `PROVIDER_NAME`
  e vários ASNs em `PROVIDER_ASN`.
- **Operação:** `GET /saude` e headers de segurança; scripts versionados
  (`verificar-producao.mjs`, `fake-google.py`, `smoke-google.py`); simulação
  de operação documentada em `portal/docs/simulacao-provedor.md`.

- **Finalização após confirmação do cliente:** o atendente solicita a
  confirmação (link novo, prazo de 48h); o cliente responde resolvido ou não
  (+ comentário) e só então o atendimento é finalizado — finalizar sem a
  confirmação exige justificativa registrada. Sem resposta até o prazo, o
  Cron encerra automaticamente registrando o motivo.
- **Análise do operador no detalhe:** possíveis problemas por resposta/
  evidência, comparativo velocidade medida × contratada com faixas ANATEL
  (piso instantâneo 40%, meta média 80% — SCM) e alertas de conformidade do
  RGC (prazos de 7/10 dias, ressarcimento em indisponibilidade).
- **Coleta técnica remota:** cadastro de equipamentos do provedor
  (servidores/OLTs/switches por identificação) e coletas solicitadas por
  chamado identificando o equipamento do cliente (contrato/serial/MAC),
  executadas pelo coletor na rede do provedor (CSV/SNMP) com resultado no
  detalhe. Zoom nas fotos do painel e animação de fluxo durante os testes
  de velocidade do cliente.

- **Operação de service desk (Sprint 3):** grupos/filas de atendimento,
  função operacional por usuário (técnico/financeiro/visualizador com
  guardas de permissão), problema-mestre ligando chamados à mesma causa
  raiz, anexos do chamado (JPEG/PNG/PDF até 5 MB), SLA em horário
  comercial configurável por tenant e resumo semanal de SLA agendado.

- **Integrações e automações (Sprint 4):** regras de automação por tenant
  (SLA vencido escala para grupo e avisa; chamado sem responsável há 24h
  avisa), tokens de API por tenant com escopos de leitura/criação para
  ERP/CRM, portal do cliente por contrato (link mágico de 30 dias: lista
  chamados e abre problema novo) e telemetria externa por segredo
  (ACS/ERP empurra dados técnicos concluídos).

- **Visual do `/admin` no padrão do painel:** menu lateral com ícones e
  badges, barra de status no topo (banco + provedores/em atraso/bloqueados)
  e cards KPI. Telas de cadastro mostram primeiro a lista do que já existe;
  formulários só abrem nos botões Novo/Configurar/Gerenciar.

- **Portal admin com menu próprio (`/admin`):** Dashboard da plataforma
  (provedores cadastrados/ativos, mensalidades em dia, em atraso,
  bloqueados e em trial; uso de chamados, usuários, fotos e coletas por
  provedor), Cobrança (plano, status da assinatura, expiração, bloquear/
  desbloquear acesso e abrir trial) e Usuários admin por provedor
  (criar, ativar/desativar).

- **Portal de administração separado (`/admin`):** provedores, configuração
  do tenant, exportação completa (LGPD, sem segredos) e saúde detalhada —
  fora do painel operacional do tenant. KB também no portal do cliente.

### Segurança

- Rate-limit de login (5 falhas/15 min → 429); tokens de recuperação com
  hash, validade de 1h e uso único; identidade fail-closed (sessão >
  `DEV_MODE` local > Access cadastrado) e auditoria com identidade real.

## [0.1.0] - 2026-12-13

Primeira versão do portal de triagem (piloto local completo, Etapas 1–5).

### Adicionado

- **Base Cloudflare:** Worker TypeScript + Static Assets, D1 (migrations
  0001–0005), R2 privado para fotos, Cron diário de retenção de 30 dias.
- **Atendente:** criação de chamado (contrato + fibra/rádio + plano opcional),
  link único com token de 256 bits (hash SHA-256 no D1, 48h, um único envio),
  painel protegido local por `DEV_MODE`/produção por Cloudflare Access.
- **Cliente (fluxo guiado):** consentimento com resumo e detalhes, assistente
  que guia uma pergunta por vez (sintoma, luz vermelha LOS, afeta todos,
  desde quando, horário, já reiniciou), fotos opcionais reduzidas no aparelho
  via canvas (JPEG sem EXIF), revisão e envio multipart.
- **Velocidade e rede:** testes opcionais pela lib oficial apontando para o
  próprio Worker (`/__down`, `/__up`, logs desligados), perfil reduzido,
  checagem de ASN (`PROVIDER_ASN`) antes de cada teste.
- **Diagnóstico:** regras puras sem IA (`FIBRA-01`, `APAR-01`, `ENTR-01`,
  `WIFI-01`, `WIFI-02`, `INC-01`; rádio sempre pede conferir a antena),
  limites iniciais 60%/50%/40% em `LIMITES_PADRAO`, resumo e botão de
  WhatsApp exibidos só depois de o chamado ser gravado.
- **Painel em abas com dashboard:** visão geral com chamados em aberto,
  atendimentos realizados (hoje/7 dias), aguardando, expirados, taxa de
  resposta, gráfico de rosca por tecnologia, barras de 7 dias e lista
  “precisam de atenção”; aba Chamados com busca, filtros, lista compacta
  paginada (10/página) e detalhe completo; fechamento com causa real,
  mensagens e “resumo ajudou”; exportação CSV de 37 colunas.
- **Visual:** tema escuro automático + alternador persistido nas duas telas,
  animações demonstrativas leves no guia de ajuda (onde fica a ONU/LOS, como
  tirar a foto, como reiniciar, teste por cabo e Wi-Fi), atalhos de teclado
  no painel (`1`–`3`, `/`, `R`).
- **Docs e testes:** README de publicação em produção, roteiro de teste
  manual com critérios de aceite, 32 testes Vitest (regras, token, resumo/
  WhatsApp, limpeza e fail-closed do painel).

### Segurança

- Token do link guardado só como hash; foto validada por magic bytes JPEG
  (máx. 1 MiB após redução) e servida apenas pela rota do atendente
  (`private, no-store`); API do atendente fail-closed sem Cloudflare Access
  e sem `DEV_MODE`; nenhum IP completo é guardado (só o ASN do teste).

[Não lançado]: https://github.com/saimonsp/netlens-portal/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/saimonsp/netlens-portal/releases/tag/v0.1.0
