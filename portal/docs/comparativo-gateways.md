# Comparativo de gateways de pagamento — Asaas × Stripe

> Preparado em 2026-12-17 para resolver a decisão pendente da §2.3 do
> `plano-saas.md` (gateway, planos, trial e período de graça).
> Valores conferidos nas páginas oficiais de preços em dez/2026 (Asaas e
> Stripe) e em resumos independentes; taxas mudam — reconferir antes de
> fechar contrato.

## 1. O que o NetLens precisa

- Assinatura **recorrente mensal em BRL** por tenant (provedor), com
  bloqueio automático quando o pagamento não entrar.
- Meios de pagamento realistas para provedores brasileiros (empresas
  pequenas/médias): **Pix, boleto e cartão**.
- Um webhook confiável que vire `ativa` / `past_due` / `bloqueada` /
  `cancelada` no `tenants.assinatura_status`.
- Não precisa de marketplace, split de pagamento, checkout internacional
  nem parcelamento agora.

## 2. Contrato interno já existente (agnóstico de gateway)

Implementado na Fase E1 (`src/application/assinatura.ts`):

- `POST /api/assinaturas/webhook`, header `x-assinatura-secret`
  (`ASSINATURA_WEBHOOK_SECRET`, fail-closed 503 sem ele).
- Payload: `{ tenantId, status, assinaturaExpiraEm?, gatewayAssinaturaId? }`
  com `status` ∈ `trial|ativa|past_due|bloqueada|cancelada`.
- Cron aplica vencimentos: trial vencido → bloqueada; ativa vencida →
  `past_due` e, após **3 dias de graça**, bloqueada.
- Guarda de bloqueio nega a API do tenant bloqueado (fail-closed).

O gateway concreto entra como **adaptador**: recebe o webhook dele,
valida a assinatura dele e traduz para esse contrato interno. Nenhuma
regra de negócio muda.

## 3. Taxas (dez/2026)

| Item | Asaas | Stripe (Brasil) |
|---|---|---|
| Pix recebido | **R$ 1,59–2,15 por transação** (R$ 0,79–1,08 nos 3 primeiros meses) | **1,19%** por Pix pago — *só por convite para empresa brasileira* |
| Boleto recebido | **R$ 1,59–2,15** | **R$ 3,45** |
| Cartão de crédito à vista | **R$ 0,49 + 2,99%** (promo 3 meses: 1,99%) | **3,99% + R$ 0,39** (+2% cartão internacional) |
| Assinatura/recorrência | Inclusa na taxa de cobrança (sem mensalidade) | **+0,7% do volume** (Stripe Billing) |
| Débito | R$ 0,35 + 1,89% | incluso no cartão |
| Contestação | não publicada | R$ 55,00 por contestação |
| Mensalidade | nenhuma | nenhuma |
| Nota fiscal (NF-e) | R$ 0,49 por nota (serviço integrado) | não nativa no Brasil |
| Liquidação carteira | D+32 (antecipável) | 30 dias no cartão; D+2 Pix/boleto |

### Exemplo de custo por R$ 199/mês por tenant

| Meio | Asaas | Stripe |
|---|---|---|
| Pix | R$ 2,15 (~1,1%) | R$ 2,37 (~1,2%) |
| Boleto | R$ 2,15 | R$ 3,45 |
| Cartão | R$ 6,44 (~3,2%) | R$ 9,72 com Billing (~4,9%) |

Em 10 tenants × R$ 199: Asaas no cartão ≈ R$ 64/mês de taxa; Stripe com
Billing ≈ R$ 97/mês. No Pix a diferença é pequena.

## 4. Recursos de assinatura

| Recurso | Asaas | Stripe |
|---|---|---|
| Assinatura no cartão | ✅ | ✅ |
| Assinatura no boleto | ✅ | ✅ (faturas) |
| Assinatura no Pix | ✅ **Pix Automático** (oferta automática em assinaturas desde 29/10/2026) | ❌ Pix é só por convite e **sem Pix recorrente** para empresa no Brasil |
| Retentativa automática de falha | ❌ no Pix Automático (`retryPolicy = NOT_ALLOWED` por padrão); simplório no cartão | ✅ **Smart Retries** com IA + dunning/recuperação |
| Portal do cliente | básico | ✅ completo (atualizar cartão, pausar, faturas) |
| Webhook assinado | token estático `asaas-access-token` | ✅ HMAC (`Stripe-Signature`) |
| Idempotência | entrega *at least once* (usar `id` do evento) | entrega *at least once* (usar `event.id`) |
| Ordem dos eventos | não garantida | não garantida |
| Ambiente de homologação | sandbox na conta | modo teste completo |

## 5. Mapeamento de eventos → status interno

### Asaas (eventos de assinatura/cobrança)
| Evento Asaas | Status interno |
|---|---|
| `PAYMENT_CONFIRMED` / `PAYMENT_RECEIVED` (cobrança da assinatura) | `ativa` + `assinaturaExpiraEm` = próximo vencimento |
| `PAYMENT_OVERDUE` | `past_due` |
| `PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED` | `past_due` |
| `SUBSCRIPTION_DELETED` / `PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED` | `cancelada` |
| `PAYMENT_REFUNDED` / estorno | avaliar caso a caso (não bloquear direto) |

### Stripe (Stripe Billing)
| Evento Stripe | Status interno |
|---|---|
| `invoice.paid` | `ativa` + período atual |
| `invoice.payment_failed` | `past_due` |
| `customer.subscription.deleted` | `cancelada` |
| `customer.subscription.paused` / unpaid | `bloqueada` |

Nos dois: `tenantId` viaja como `externalReference` (Asaas) ou
`metadata.tenantId` (Stripe) criado no checkout.

## 6. Lacunas a tratar na integração (qualquer gateway)

1. **Segredo estático ≠ assinatura do gateway.** O contrato interno usa
   `x-assinatura-secret`; o adaptador deve validar primeiro a origem
   (HMAC do Stripe ou `asaas-access-token` do Asaas) e só depois chamar
   `processarWebhookAssinatura`.
2. **Idempotência real**: tabela `eventos_gateway (gateway, event_id
   UNIQUE, recebido_em)` antes de processar — os dois reenviam eventos.
3. **Ordem não garantida**: um `past_due` antigo não pode sobrescrever
   uma `ativa` nova. Guardar o timestamp do evento e só aplicar se for
   mais recente que o último aplicado ao tenant.
4. **Mapping tenant**: validar que o `tenantId` do metadata existe e não
   confiar em payload arbitrário.
5. **Reconciliação diária**: cron consulta a API do gateway para tenants
   em `past_due`/sem evento recente (webhook perdido).

## 7. Recomendação

> ✅ **Aceita pelo dono em 2026-12-17: Asaas é o gateway do NetLens.**

**Asaas como gateway principal da operação brasileira**, pelos motivos:

- Pix e boleto são o normal para provedores pequenos, e o Asaas os cobre
  (inclusive **Pix Automático**, que a Stripe não oferece para empresa
  brasileira);
- taxas mais baixas no cartão (3,2% vs 4,9% com Billing);
- NF-e integrada, que um provedor brasileiro vai precisar;
- token de webhook simples já casa com o adaptador mínimo.

**Stripe fica como adaptador opcional** se houver expansão internacional
(muitas moedas, cartão internacional) ou quando a retentativa inteligente
de dunning justificar o custo. O contrato interno é agnóstico, então os
dois podem coexistir por tenant no futuro.

Contra o Asaas: sem retentativas inteligentes, portal básico, e suporte a
Pix Automático ainda recente (liberado em produção em 29/10/2026) — o
bloqueio por cron de 3 dias de graça já cobre a falta de dunning.

## 8. Checklist para o dono decidir

- [ ] Confirmar a recomendação (Asaas primeiro) ou preferir Stripe.
- [ ] Definir o preço do plano (mensal por tenant) e trial (hoje 14 dias).
- [ ] Criar a conta Asaas (CNPJ do provedor) e pegar a API key + token de webhook.
- [ ] Decidir se aceita Pix Automático (Jornada 4) ou só boleto/cartão no MVP.
- [ ] Configurar `ASSINATURA_WEBHOOK_SECRET` e a URL de webhook no gateway.

## 9. Próximos passos técnicos (depois da decisão)

1. ✅ **Feito em 2026-12-17 (agnóstico de gateway):** migration
   `0027_eventos_gateway` (`eventos_gateway` com `UNIQUE(gateway, event_id)`
   + coluna `tenants.gateway_evento_em`); o webhook interno aceita
   `gateway`/`eventId`/`ocorridoEm` e descarta reentrega (`duplicado`) e
   evento fora de ordem (`ignorado`).
2. ✅ **Feito em 2026-12-17:** adaptador `src/http/assinatura-asaas.ts`
   (`POST /api/assinaturas/webhook/asaas`, header `asaas-access-token` =
   `ASAAS_WEBHOOK_TOKEN`, fail-closed) + mapeamento puro em
   `src/application/assinatura-asaas.ts` (§5), com fallback de tenant por
   `gateway_assinatura_id`; smoke local cobriu 401, pagamento→ativa,
   reentrega→duplicado, evento velho→ignorado e evento não mapeado→200.
3. ✅ **Feito em 2026-12-17:** Admin → Cobrança → “Assinatura no Asaas”
   (`POST /api/admin/tenants/:id/assinatura`): cria cliente + assinatura
   mensal no Asaas (valor, vencimento, forma de pagamento, e-mail) e mostra
   o link da primeira cobrança. Config: `ASAAS_API_KEY` (secret) e
   `ASAAS_API_URL` (padrão produção; sandbox
   `https://api-sandbox.asaas.com/v3`).
4. ✅ **Feito em 2026-12-17:** reconciliação diária no Cron
   (`reconciliarAssinaturasAsaas`): consulta o Asaas para tenants em
   `past_due`/`bloqueada` com assinatura no gateway e corrige estado perdido
   (pagamento confirmado → ativa; assinatura inativa → cancelada). Sem API
   key, não faz nada; falha por tenant não interrompe os outros.
5. ✅ Base URL configurável + testes unitários (cliente, caso de uso,
   reconciliação); ✅ sandbox real do Asaas homologado em 2026-12-17
   (conta sandbox criada pelo dono, assinatura criada pela API, pagamento
   simulado, webhook recebido com 200 e reentrega descartada como
   duplicada). Os segredos ficam no `.dev.vars`/`wrangler secret put`,
   nunca no chat.

## Fontes

- Asaas, Preços e Taxas: https://www.asaas.com/precos-e-taxas
- Asaas, docs Pix Automático e webhooks: https://docs.asaas.com
- Stripe Brasil, Preços: https://stripe.com/br/pricing
- Stripe Billing, Preços: https://stripe.com/br/billing/subscriptions/pricing
- Resumos independentes de taxas (nacao.digital, abacatepay, chekvo,
  faundr), consultados em dez/2026 para conferência cruzada.
