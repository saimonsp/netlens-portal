import { describe, expect, it } from "vitest";
import { lerTenantId, mapearEventoAsaas, proximoVencimento } from "./assinatura-asaas";

describe("lerTenantId", () => {
  it("aceita 'tenant:N' e 'N'; recusa o resto", () => {
    expect(lerTenantId("tenant:3")).toBe(3);
    expect(lerTenantId("7")).toBe(7);
    expect(lerTenantId("tenant:0")).toBeNull();
    expect(lerTenantId("abc")).toBeNull();
    expect(lerTenantId(undefined)).toBeNull();
  });
});

describe("proximoVencimento", () => {
  it("soma 1 mês com dia limitado ao fim do mês", () => {
    expect(proximoVencimento("2026-12-10")).toBe("2027-01-10T00:00:00.000Z");
    expect(proximoVencimento("2026-01-31")).toBe("2026-02-28T00:00:00.000Z");
    expect(proximoVencimento(null)).toBeNull();
  });
});

const pagamento = (extra: Record<string, unknown> = {}) => ({
  id: "evt_1",
  event: "PAYMENT_RECEIVED",
  payment: {
    id: "pay_1",
    subscription: "sub_1",
    externalReference: "tenant:3",
    dueDate: "2026-12-10",
    paymentDate: "2026-12-10",
    ...extra,
  },
});

describe("mapearEventoAsaas", () => {
  it("pagamento recebido/confirmado -> ativa com fim do período pago", () => {
    const r = mapearEventoAsaas(pagamento());
    expect(r).toEqual({
      tipo: "evento",
      evento: {
        tenantId: 3,
        gatewayAssinaturaId: "sub_1",
        status: "ativa",
        assinaturaExpiraEm: "2027-01-10T00:00:00.000Z",
        eventId: "evt_1",
        ocorridoEm: "2026-12-10",
      },
    });
    expect(mapearEventoAsaas({ ...pagamento(), event: "PAYMENT_CONFIRMED" })).toMatchObject({
      tipo: "evento",
      evento: { status: "ativa" },
    });
  });

  it("vencido -> past_due; assinatura cancelada/inativada -> cancelada", () => {
    expect(mapearEventoAsaas({ ...pagamento(), event: "PAYMENT_OVERDUE" })).toMatchObject({
      tipo: "evento",
      evento: { status: "past_due", assinaturaExpiraEm: null },
    });
    for (const event of [
      "SUBSCRIPTION_DELETED",
      "SUBSCRIPTION_INACTIVATED",
      "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED",
    ]) {
      expect(
        mapearEventoAsaas({
          id: "evt_2",
          event,
          subscription: { id: "sub_1", externalReference: "tenant:3" },
        }),
      ).toMatchObject({ tipo: "evento", evento: { status: "cancelada", tenantId: 3 } });
    }
  });

  it("evento sem tenant no payload: tenantId null (handler resolve pelo gateway id)", () => {
    const r = mapearEventoAsaas({
      id: "evt_3",
      event: "PAYMENT_RECEIVED",
      payment: { subscription: "sub_9", dueDate: "2026-12-10" },
    });
    expect(r).toMatchObject({ tipo: "evento", evento: { tenantId: null, gatewayAssinaturaId: "sub_9" } });
  });

  it("estorno/contestado e evento desconhecido são ignorados; sem event é erro", () => {
    expect(mapearEventoAsaas({ ...pagamento(), event: "PAYMENT_REFUNDED" })).toMatchObject({
      tipo: "ignorar",
    });
    expect(mapearEventoAsaas({ ...pagamento(), event: "PAYMENT_CREATED" })).toMatchObject({
      tipo: "ignorar",
    });
    expect(mapearEventoAsaas({})).toMatchObject({ tipo: "erro" });
  });
});
