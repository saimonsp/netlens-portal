import type { StatusAssinatura } from "./assinatura";

/**
 * Tradução do webhook do Asaas para o contrato interno de assinatura
 * (decisão do gateway em 2026-12-17; comparativo em
 * docs/comparativo-gateways.md). Puro: sem D1/HTTP. O handler
 * (http/assinatura-asaas.ts) valida o token, resolve o tenant e chama
 * processarWebhookAssinatura, que aplica idempotência e ordem.
 */

export interface EventoAsaasMapeado {
  /** null = o handler tenta resolver pelo `gateway_assinatura_id`. */
  tenantId: number | null;
  gatewayAssinaturaId: string | null;
  status: StatusAssinatura;
  assinaturaExpiraEm: string | null;
  eventId: string | null;
  ocorridoEm: string | null;
}

export type MapeamentoAsaas =
  | { tipo: "evento"; evento: EventoAsaasMapeado }
  | { tipo: "ignorar"; motivo: string }
  | { tipo: "erro"; erro: string };

function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * Código do contrato interno no `externalReference` do Asaas:
 * "tenant:3" (recomendado) ou "3".
 */
export function lerTenantId(ref: unknown): number | null {
  const s = texto(ref);
  if (!s) return null;
  const m = s.match(/^(?:tenant:)?(\d+)$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Fim do período pago a partir do vencimento (ciclo mensal do plano):
 * vencimento + 1 mês, com o dia limitado ao último dia do mês destino
 * (ex.: 31/01 → 28/02). Data-only do Asaas ("YYYY-MM-DD") vira ISO UTC.
 */
export function proximoVencimento(vencimento: string | null): string | null {
  if (!vencimento) return null;
  const m = vencimento.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    const d = new Date(vencimento);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const [, anoS, mesS, diaS] = m;
  const ano = Number(anoS);
  const mes = Number(mesS) - 1;
  const dia = Number(diaS);
  const alvo = new Date(Date.UTC(ano, mes + 1, 1));
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(dia, ultimoDia));
  return alvo.toISOString();
}

export function mapearEventoAsaas(corpo: unknown): MapeamentoAsaas {
  const body = (corpo ?? {}) as Record<string, unknown>;
  const event = texto(body.event);
  if (!event) return { tipo: "erro", erro: "evento ausente." };

  const payment = (body.payment ?? {}) as Record<string, unknown>;
  const subscription = (body.subscription ?? {}) as Record<string, unknown>;
  const authorization = (body.authorization ?? {}) as Record<string, unknown>;

  const tenantId = lerTenantId(payment.externalReference ?? subscription.externalReference);
  const gatewayAssinaturaId =
    texto(payment.subscription) ?? texto(subscription.id) ?? texto(authorization.subscriptionId);
  const eventId = texto(body.id);
  const ocorridoEm =
    texto(payment.confirmedDate) ??
    texto(payment.paymentDate) ??
    texto(payment.dateCreated) ??
    texto(body.dateCreated);
  const base = { tenantId, gatewayAssinaturaId, eventId, ocorridoEm };

  switch (event) {
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_RECEIVED": {
      const expira = proximoVencimento(
        texto(subscription.nextDueDate) ?? texto(payment.dueDate),
      );
      return {
        tipo: "evento",
        evento: { ...base, status: "ativa", assinaturaExpiraEm: expira },
      };
    }
    case "PAYMENT_OVERDUE":
      return {
        tipo: "evento",
        evento: { ...base, status: "past_due", assinaturaExpiraEm: null },
      };
    case "SUBSCRIPTION_DELETED":
    case "SUBSCRIPTION_INACTIVATED":
    case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED":
      return {
        tipo: "evento",
        evento: { ...base, status: "cancelada", assinaturaExpiraEm: null },
      };
    case "PAYMENT_REFUNDED":
    case "PAYMENT_CHARGEBACK_REQUESTED":
      return { tipo: "ignorar", motivo: `${event} exige análise manual.` };
    default:
      return { tipo: "ignorar", motivo: `evento ${event} não mapeado.` };
  }
}
