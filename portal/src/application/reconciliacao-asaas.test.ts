import { describe, expect, it, vi } from "vitest";
import { reconciliarAssinaturasAsaas } from "./reconciliacao-asaas";

const TENANT = {
  id: 1,
  assinatura_status: "past_due",
  gateway_assinatura_id: "sub_1",
  gateway_evento_em: null,
};

function dbFalso(opts: { lista?: Record<string, unknown>[]; tenant?: Record<string, unknown> } = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const executar = (sql: string) => ({
    first: async () => opts.tenant ?? TENANT,
    all: async () => ({ results: sql.includes("gateway_assinatura_id IS NOT NULL") ? (opts.lista ?? [TENANT]) : [] }),
    run: async () => ({ success: true, meta: { last_row_id: 1, changes: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...executar(sql),
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return { ...executar(sql) };
      },
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

function fetchAsaas(opts: { status?: string; cobrancas?: unknown[] } = {}) {
  return vi.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.includes("/payments?subscription=")) {
      return new Response(
        JSON.stringify({
          data: opts.cobrancas ?? [
            { id: "pay_9", status: "RECEIVED", dueDate: "2026-12-10", paymentDate: "2026-12-10" },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ id: "sub_1", status: opts.status ?? "ACTIVE" }), {
      status: 200,
    });
  }) as unknown as typeof fetch;
}

const CFG = (impl: typeof fetch) => ({
  apiKey: "k",
  baseUrl: "https://asaas.ex/v3",
  fetchImpl: impl,
});

const AGORA = new Date("2026-12-17T03:00:00.000Z");

describe("reconciliarAssinaturasAsaas", () => {
  it("sem API key: não faz nada", async () => {
    const { db, stmts } = dbFalso();
    const impl = fetchAsaas();
    expect(await reconciliarAssinaturasAsaas(db, null, AGORA)).toBe(0);
    expect(stmts).toHaveLength(0);
    expect(impl).not.toHaveBeenCalled();
  });

  it("assinatura ativa com pagamento novo: volta para ativa com fim do período", async () => {
    const { db, stmts } = dbFalso();
    const r = await reconciliarAssinaturasAsaas(db, CFG(fetchAsaas()), AGORA);
    expect(r).toBe(1);
    const upd = stmts.find((s) => s.sql.includes("UPDATE tenants"));
    expect(upd?.binds).toEqual([
      "ativa",
      "2027-01-10T00:00:00.000Z",
      "sub_1",
      "2026-12-10T00:00:00.000Z",
      expect.any(String),
      1,
    ]);
  });

  it("assinatura inativa no Asaas: cancela", async () => {
    const { db, stmts } = dbFalso();
    const r = await reconciliarAssinaturasAsaas(db, CFG(fetchAsaas({ status: "INACTIVE" })), AGORA);
    expect(r).toBe(1);
    const upd = stmts.find((s) => s.sql.includes("UPDATE tenants"));
    expect(upd?.binds[0]).toBe("cancelada");
  });

  it("falha de rede em um tenant não derruba a função", async () => {
    const { db } = dbFalso();
    const impl = vi.fn(async () => {
      throw new Error("sem rede");
    }) as unknown as typeof fetch;
    expect(await reconciliarAssinaturasAsaas(db, CFG(impl), AGORA)).toBe(0);
  });
});
