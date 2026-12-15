# Gap analysis — NetLens vs. service desk padrão

Levantamento em 2026-12-14 (Sprints 1–4 implementadas no mesmo dia — ver Roadmap), comparando o que está implementado (com
evidência no código) com o núcleo esperado de um service desk
(incidente/requisição, SLA, comunicação, conhecimento, satisfação,
relatórios, automação, integrações e governança). Prioridade: **P0**
impede operação madura, **P1** melhora forte de eficiência/qualidade,
**P2** evolução/estratégico. Esforço: P/M/G (pequeno/médio/grande).

## O que já existe (base sólida)

- Ciclo básico com token do cliente, diagnóstico automático por regras,
  fotos, testes de velocidade reais, análise do operador com comparativo
  ANATEL (40%/80%) e alertas RGC.
- Prioridade + prazo de SLA (4h/8h/24h/48h por prioridade), responsável
  único, auditoria de ações, busca + filtros, CSV e analytics.
- Confirmação de resolução pelo cliente (48h) antes de finalizar;
  campo offline-first com aprovação; coleta técnica remota via coletor;
  equipamentos do provedor cadastráveis; multi-tenant, assinatura com
  bloqueio e notificações (webhook/e-mail/WhatsApp) ao provedor.

## Gaps priorizados

| # | Área | Hoje | O que falta | Pri | Esf |
|---|---|---|---|---|---|
| 1 | **Comunicação / timeline** | Cliente envia **uma vez**; sem thread. Atendente não tem notas internas visíveis (a auditoria guarda só ações) e o cliente só vê status/confirmação | Timeline única por chamado: mensagens do cliente, respostas do atendente, **notas internas** (não visíveis ao cliente) e eventos do sistema, com notificações por canal já configurado | **P0** | M |
| 2 | **Ciclo de vida mais fino** | 3 status no banco (`aguardando/enviado/fechado`) + confirmação derivada; **sem reabrir** após fechado (inclusive auto-encerrado por prazo) | Status `resolvido` (aguardando fechamento formal), `pendente do cliente` (pausa SLA), `cancelado/não procedente`, `duplicado` (com link p/ chamado-mestre) e **reabertura motivada** pelo atendente e pelo cliente (volta p/ atendimento mantendo histórico) | **P0** | M |
| 3 | **SLA de verdade** | 1 prazo por prioridade, **horas corridas**, sem pausa, sem alerta (só chip visual) | SLA de **resposta** e de **resolução** separados; horário comercial/fuso/feriados por tenant; pausa enquanto aguarda cliente; alertas pré-vencimento/vencimento/escalonamento; relatório % dentro do SLA. Conferir coerência com os tetos do RGC (7/10 dias) | **P0** | G |
| 4 | **Aviso de duplicidade** | Nada impede 2 chamados abertos p/ mesmo contrato+problema | Aviso na criação ("já existe chamado aberto deste contrato") com link p/ o existente; métrica de reincidência já existe no analytics, falta o bloqueio/alerta na origem | P1 | P |
| 5 | **Satisfação (CSAT)** | Existe “resumo ajudou” no fechamento (perguntas sobre o resumo, não sobre o atendimento) | Nota/comentário **do cliente** ao confirmar a resolução (1–5, opcional) + taxa de reabertura como indicador de qualidade | P1 | P |
| 6 | **Agendamento de visita técnica** | Chamado tem prioridade/responsável, mas **nenhuma data/janela de visita**; campo offline registra execução, não agenda | Agendamento (data+janela), técnico/fila designados, confirmação de janela ao cliente, mapa de pendências do dia | **P0**/P1 | M |
| 7 | **Categorias e tipos** | Tecnologia do cliente + códigos de diagnóstico; prioridade digitada pelo atendente | Taxonomia por tenant (categoria/subcategoria), **tipo** (incidente vs requisição vs informação) e prioridade derivada de **impacto × urgência** (matriz), tags livres | P1 | M |
| 8 | **Filas, grupos e atribuição** | Responsável único em texto livre/e-mail | Filas/grupos (N1, rede, campo), aceitar/assumir, transferir com histórico, balanceamento, visão **não atribuídos** e aging da fila | P1 | M |
| 9 | **Base de conhecimento** | Guia do cliente (`#ajuda`) ajuda na coleta, mas não é KB de suporte | Artigos por tenant (busca no painel e no fluxo do cliente), artigo vinculado ao chamado, erro conhecido ligado a problema (ver #10) | P1 | M |
| 10 | **Gestão de problemas** | Analytics por bairro/reincidência/equipamento, mas **sem entidade Problema** | Problema-mestre (ex.: rompimento na OLT do bairro X) ligando N incidentes, causa raiz, soluções alternativas/comunicação em massa aos afetados | P1 | G |
| 11 | **Anexos** | Só **2 fotos JPEG** do cliente, validadas | Anexos do atendente e do cliente (prints/PDFs), múltiplos arquivos com limite/quarentena, visualização de PDF/imagem no detalhe | P1 | M |
| 12 | **Templates/macros e automação** | Automático só: diagnóstico, retenção, métricas, bloqueio de assinatura, expiração de confirmação | Respostas prontas do atendente, gatilhos (atribuir/escalar/lembrar por tempo), lembrete ao cliente antes do SLA, regras por campo (bairro/OLT → fila) | P1 | M |
| 13 | **Papéis e permissões finos** | Só `admin`/`atendente` (campo usa a mesma conta p/ aprovar) | Técnico de campo (só coletas/agenda), visualizador, financeiro (assinaturas) e aprovações com papel dedicado | P1 | M |
| 14 | **Relatórios operacionais** | Cards de analytics + CSV completo + relatório mensal simples | Relatório de SLA (% no prazo, aging/backlog), por atendente/fila/bairro/equipamento, agendado por tenant com entrega configurável | P1 | M |
| 15 | **Busca e produtividade do painel** | Busca por protocolo/contrato + filtros; lista limitada | Busca em respostas/comentários (full-text), visões salvas (meus, atrasados, sem responsável), ações em lote (atribuir/fechar/exportar seleção) | P1/P2 | M |
| 16 | **Integrações de entrada** | Só saída (webhook) + coletor de equipamentos; Google login | ERP/CRM (cliente/contrato/faturas na tela), TR-069/ACS p/ dados do roteador do cliente em tempo real, API pública com tokens por tenant p/ outros sistemas | P2 | G |
| 17 | **Governança/LGPD/operação** | Retenção 30d, auditoria de ações, tenant isolation, `/saude` | Trilha de alterações campo a campo (quem mudou prioridade/responsável), exportação/anonimização por titular, backup/DR testado, alertas de erro/latência (observability além do /saude), política de sessões | P1 | M |
| 18 | **Experiência do cliente recorrente** | Link por chamado (token), sem conta do cliente | Portal do cliente com histórico dos seus chamados/contratos quando houver conta (depende de domínio/identidade) | P2 | G |

## Roadmap sugerido

1. **Sprint 1 ✅ implementada 2026-12-14:** timeline com notas
   internas + respostas ao cliente; reabertura motivada; CSAT opcional na
   confirmação; aviso de duplicidade na criação; visões rápidas
   (atrasados/sem responsável); alertas de SLA vencendo (reusa os canais
   de notificação existentes).
2. **Sprint 2:** status `resolvido`/`pendente-cliente` + pausa de SLA;
   categorias/tipos/tags configuráveis; agenda de visitas; KB mínima.
3. **Sprint 3 ✅ implementada 2026-12-14:** filas/grupos e papéis (técnico/financeiro/visualizador); Problema-mestre; anexos múltiplos; SLA em horário comercial por tenant; resumo semanal de SLA agendado;
   relatórios de SLA/aging agendados.
4. **Sprint 4 ✅ implementada 2026-12-14:** SLA com horário comercial (antecipada p/ Sprint 3); automações/escalonamento por regras do tenant; tokens de API por tenant com escopos; portal do cliente por contrato (lista + abre problema); telemetria externa via segredo (a porta de entrada p/ ACS/TR-069 — o protocolo CWMP nativo continua evolução futura, pois quem fala TR-069 é o ACS do provedor).

## Fora do escopo padrão (decisões já tomadas, não reabrir)

- Sem IA no diagnóstico (regras puras); sem framework de front.
- Retenção de 30 dias da criação; token do cliente 48h/single-use na
  coleta (a confirmação usa link rotacionado próprio, 7 dias).
- Medição pontual do cliente **não** é a aferição oficial ANATEL
  (Entidade Aferidora, média mensal 10h–22h) — usar como evidência de
  triagem, nunca como prova automática em comunicação ao cliente.
