import { describe, expect, it, vi } from "vitest";
import { assinarTenantNoAsaas, historicoPagamentosDoTenant } from "./cobranca-asaas";
import type { Identidade } from "./identidade";

const ADMIN: Identidade = {
  usuarioId: 1,
  email: "admin@ex.com",
  nome: "Admin",
  papel: "admin",
  tenantId: 1,
  funcao: "",
  grupoId: null,
};

const TENANT = {
  id: 1,
  nome: "Provedor X",
  gateway_assinatura_id: null as string | null,
  assinatura_status: "trial",
};

function dbFalso(opts: { tenant?: Record<string, unknown> | null } = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const tenant = opts.tenant === undefined ? TENANT : opts.tenant;
  const executar = () => ({
    first: async () => tenant,
    all: async () => ({ results: [] }),
    run: async () => ({ success: true, meta: { last_row_id: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...executar(),
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return { ...executar() };
      },
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

function fetchSequencia(respostas: unknown[]) {
  let i = 0;
  const impl = vi.fn(async () => {
    const r = respostas[i++] ?? {};
    return new Response(JSON.stringify(r), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, chamadas: () => (impl as unknown as { mock: { calls: unknown[][] } }).mock.calls };
}

const CFG = (impl: typeof fetch) => ({
  apiKey: "k",
  baseUrl: "https://asaas.ex/v3",
  fetchImpl: impl,
});

const ENTRADA = {
  corpoValido: true,
  corpo: {
    valor: 199,
    vencimento: "2026-12-10",
    formaPagamento: "PIX",
    email: "cli@ex.com",
  },
};

describe("assinarTenantNoAsaas", () => {
  it("cria cliente + assinatura, vincula o gateway ao tenant e devolve o link", async () => {
    const { db, stmts } = dbFalso();
    const { impl } = fetchSequencia([
      { id: "cus_1" },
      { id: "sub_1" },
      {
        data: [
          { id: "pay_2", status: "PENDING", dueDate: "2026-12-10", invoiceUrl: "https://asaas/f/2" },
          { id: "pay_1", status: "PENDING", dueDate: "2026-11-10", invoiceUrl: "https://asaas/f/1" },
        ],
      },
    ]);
    const r = await assinarTenantNoAsaas(db, CFG(impl), ADMIN, 1, ENTRADA);
    expect(r).toEqual({
      ok: true,
      gatewayAssinaturaId: "sub_1",
      linkPagamento: "https://asaas/f/2",
    });
    const upd = stmts.find((s) => s.sql.includes("gateway_assinatura_id = ?"));
    expect(upd?.binds).toEqual(["sub_1", expect.any(String), 1]);
  });

  it("409 se o tenant já tem assinatura no gateway", async () => {
    const { db } = dbFalso({ tenant: { ...TENANT, gateway_assinatura_id: "sub_old" } });
    const { impl } = fetchSequencia([]);
    expect(await assinarTenantNoAsaas(db, CFG(impl), ADMIN, 1, ENTRADA)).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it("403 para quem não é admin da plataforma", async () => {
    const { db } = dbFalso();
    const { impl } = fetchSequencia([]);
    expect(
      await assinarTenantNoAsaas(db, CFG(impl), { ...ADMIN, papel: "atendente" }, 1, ENTRADA),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("valida valor, vencimento, forma e e-mail", async () => {
    const { db } = dbFalso();
    const { impl } = fetchSequencia([]);
    const casos = [
      { valor: 0 },
      { vencimento: "10/12/2026" },
      { formaPagamento: "DINHEIRO" },
      { email: "sem-arroba" },
      { cpfCnpj: "123" },
    ];
    for (const parcial of casos) {
      expect(
        await assinarTenantNoAsaas(db, CFG(impl), ADMIN, 1, {
          corpoValido: true,
          corpo: { ...ENTRADA.corpo, ...parcial },
        }),
      ).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("histórico: escopado ao tenant e com cobranças do Asaas", async () => {
    const { db, stmts } = dbFalso({
      tenant: { ...TENANT, gateway_assinatura_id: "sub_1", plano: "basico" },
    });
    const { impl } = fetchSequencia([
      {
        data: [
          {
            id: "pay_1",
            status: "RECEIVED",
            dueDate: "2026-12-10",
            paymentDate: "2026-12-10",
            value: 199,
            invoiceUrl: "https://asaas/f/1",
          },
        ],
      },
    ]);
    const r = await historicoPagamentosDoTenant(db, CFG(impl), ADMIN, 1);
    if (!r.ok) throw new Error(r.erro);
    expect(r.historico.tenant.gatewayAssinaturaId).toBe("sub_1");
    expect(r.historico.cobrancas?.[0]).toMatchObject({ id: "pay_1", value: 199 });
    const consultaEventos = stmts.find((s) => s.sql.includes("FROM eventos_gateway WHERE tenant_id"));
    expect(consultaEventos?.binds).toEqual([1, 50]);
  });

  it("erro do Asaas vira 502 com a mensagem", async () => {
    const { db } = dbFalso();
    const impl = vi.fn(async () =>
      new Response(JSON.stringify({ errors: [{ description: "conta inválida" }] }), { status: 400 }),
    ) as unknown as typeof fetch;
    expect(await assinarTenantNoAsaas(db, CFG(impl), ADMIN, 1, ENTRADA)).toEqual({
      ok: false,
      status: 502,
      erro: "Asaas: conta inválida",
    });
  });
});
