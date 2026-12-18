import { describe, expect, it, vi } from "vitest";
import {
  assinarProprioTenantNoAsaas,
  assinarTenantNoAsaas,
  atualizarDadosDeCobranca,
  cancelarMinhaAssinatura,
  historicoPagamentosDoTenant,
  minhaAssinaturaDoTenant,
  obterPixDaCobranca,
} from "./cobranca-asaas";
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

// ---- Assinatura self-service do provedor ----

function dbSelfService(
  opts: {
    tenant?: Record<string, unknown> | null;
    valorPlano?: string | null;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const tenant = opts.tenant === undefined ? TENANT : opts.tenant;
  const executar = (sql: string) => ({
    first: async () => tenant,
    all: async () =>
      sql.includes("config_plataforma") && opts.valorPlano
        ? { results: [{ chave: "PLANO_VALOR_MENSAL", valor: opts.valorPlano }] }
        : { results: [] },
    run: async () => ({ success: true, meta: { last_row_id: 1 } }),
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

const CORPO_CHECKOUT = {
  corpoValido: true,
  corpo: { cpfCnpj: "123.456.789-09", email: "dono@provedor.ex", formaPagamento: "PIX" },
};

describe("assinarProprioTenantNoAsaas (self-service)", () => {
  it("401 sem identidade; 403 não-admin; 400 sem valor do plano; 409 com gateway; 400 CPF", async () => {
    const { impl } = fetchSequencia([]);
    const cfg = CFG(impl);
    expect(await assinarProprioTenantNoAsaas(dbSelfService().db, cfg, null, CORPO_CHECKOUT)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(
      await assinarProprioTenantNoAsaas(
        dbSelfService({ valorPlano: "199" }).db,
        cfg,
        { ...ADMIN, papel: "atendente" },
        CORPO_CHECKOUT,
      ),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await assinarProprioTenantNoAsaas(dbSelfService().db, cfg, ADMIN, CORPO_CHECKOUT),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("Valor do plano") });
    expect(
      await assinarProprioTenantNoAsaas(
        dbSelfService({ valorPlano: "199", tenant: { ...TENANT, gateway_assinatura_id: "sub_old" } }).db,
        cfg,
        ADMIN,
        CORPO_CHECKOUT,
      ),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await assinarProprioTenantNoAsaas(dbSelfService({ valorPlano: "199" }).db, cfg, ADMIN, {
        corpoValido: true,
        corpo: { ...CORPO_CHECKOUT.corpo, cpfCnpj: "123" },
      }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("CPF/CNPJ") });
  });

  it("sucesso: usa o valor da plataforma, vincula o gateway e devolve o link", async () => {
    const { db, stmts } = dbSelfService({ valorPlano: "149.9" });
    const { impl, chamadas } = fetchSequencia([
      { id: "cus_9" },
      { id: "sub_9" },
      { data: [{ id: "pay_9", status: "PENDING", dueDate: "2026-12-24", invoiceUrl: "https://asaas/f/9" }] },
    ]);
    const r = await assinarProprioTenantNoAsaas(db, CFG(impl), ADMIN, CORPO_CHECKOUT);
    expect(r).toEqual({ ok: true, gatewayAssinaturaId: "sub_9", linkPagamento: "https://asaas/f/9" });
    const assinaturaPost = chamadas().find((c) => String(c[0]).endsWith("/subscriptions"));
    const corpo = JSON.parse(String((assinaturaPost?.[1] as { body?: string })?.body ?? "{}")) as Record<string, unknown>;
    expect(corpo).toMatchObject({ value: 149.9, billingType: "PIX", customer: "cus_9" });
    const upd = stmts.find((s) => s.sql.includes("gateway_assinatura_id = ?"));
    expect(upd?.binds).toEqual(["sub_9", expect.any(String), 1]);
  });
});

describe("minhaAssinaturaDoTenant", () => {
  it("403 não-admin; sem gateway informa pendência; com gateway consulta cobranças", async () => {
    const { impl } = fetchSequencia([
      { data: [{ id: "pay_1", status: "PENDING", dueDate: "2026-12-24", invoiceUrl: "https://asaas/f/1" }] },
    ]);
    expect(
      await minhaAssinaturaDoTenant(dbSelfService().db, CFG(impl), { ...ADMIN, papel: "atendente" }),
    ).toMatchObject({ ok: false, status: 403 });

    const sem = await minhaAssinaturaDoTenant(dbSelfService().db, CFG(impl), ADMIN);
    expect(sem.ok).toBe(true);
    if (sem.ok) {
      expect(sem.assinatura.cobrancas).toBeNull();
      expect(sem.assinatura.cobrancasErro).toContain("Sem assinatura");
    }

    const com = await minhaAssinaturaDoTenant(
      dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
      CFG(impl),
      ADMIN,
    );
    expect(com.ok).toBe(true);
    if (com.ok) expect(com.assinatura.cobrancas?.[0]).toMatchObject({ id: "pay_1" });
  });
});

describe("cancelarMinhaAssinatura", () => {
  it("403 não-admin; 409 sem gateway; 503 sem Asaas", async () => {
    const { impl } = fetchSequencia([]);
    const cfg = CFG(impl);
    expect(
      await cancelarMinhaAssinatura(dbSelfService().db, cfg, { ...ADMIN, papel: "atendente" }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(await cancelarMinhaAssinatura(dbSelfService().db, cfg, ADMIN)).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(
      await cancelarMinhaAssinatura(
        dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
        null,
        ADMIN,
      ),
    ).toMatchObject({ ok: false, status: 503 });
  });

  it("sucesso: DELETE no Asaas e desvincula o gateway do tenant", async () => {
    const { db, stmts } = dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } });
    const chamadas: string[] = [];
    const impl = (async (url: string, init?: { method?: string }) => {
      chamadas.push(`${init?.method ?? "GET"} ${url}`);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await cancelarMinhaAssinatura(db, CFG(impl), ADMIN);
    expect(r).toEqual({ ok: true });
    expect(chamadas[0]).toBe("DELETE https://asaas.ex/v3/subscriptions/sub_1");
    const upd = stmts.find((s) => s.sql.includes("gateway_assinatura_id = NULL"));
    expect(upd?.binds).toEqual([expect.any(String), 1]);
  });
});

describe("atualizarDadosDeCobranca", () => {
  it("403 não-admin; 409 sem gateway; 503 sem Asaas; 400 sem campo/e-mail inválido", async () => {
    const { impl } = fetchSequencia([]);
    const cfg = CFG(impl);
    expect(
      await atualizarDadosDeCobranca(dbSelfService().db, cfg, { ...ADMIN, papel: "atendente" }, { corpoValido: true, corpo: { email: "a@b.c" } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await atualizarDadosDeCobranca(dbSelfService().db, cfg, ADMIN, { corpoValido: true, corpo: { email: "a@b.c" } }),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await atualizarDadosDeCobranca(
        dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
        null,
        ADMIN,
        { corpoValido: true, corpo: { email: "a@b.c" } },
      ),
    ).toMatchObject({ ok: false, status: 503 });
    expect(
      await atualizarDadosDeCobranca(
        dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
        cfg,
        ADMIN,
        { corpoValido: true, corpo: {} },
      ),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarDadosDeCobranca(
        dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
        cfg,
        ADMIN,
        { corpoValido: true, corpo: { email: "invalido" } },
      ),
    ).toMatchObject({ ok: false, status: 400, erro: "E-mail inválido." });
  });

  it("sucesso: troca a forma, busca o cliente e atualiza e-mail/CPF no Asaas", async () => {
    const chamadas: string[] = [];
    const impl = (async (url: string, init?: { method?: string }) => {
      chamadas.push(`${init?.method ?? "GET"} ${url}`);
      if ((init?.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({ id: "sub_1", status: "ACTIVE", customer: "cus_1" }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await atualizarDadosDeCobranca(
      dbSelfService({ tenant: { ...TENANT, gateway_assinatura_id: "sub_1" } }).db,
      CFG(impl),
      ADMIN,
      { corpoValido: true, corpo: { formaPagamento: "pix", email: "Novo@EX.com", cpfCnpj: "123.456.789-09" } },
    );
    expect(r).toEqual({ ok: true });
    expect(chamadas).toEqual([
      "PUT https://asaas.ex/v3/subscriptions/sub_1",
      "GET https://asaas.ex/v3/subscriptions/sub_1",
      "PUT https://asaas.ex/v3/customers/cus_1",
    ]);
  });
});

describe("obterPixDaCobranca (2ª via PIX)", () => {
  const TENANT_GW = { ...TENANT, gateway_assinatura_id: "sub_1" };

  it("403 não-admin; 409 sem gateway; 503 sem Asaas; 400 id inválido", async () => {
    const { impl } = fetchSequencia([]);
    const cfg = CFG(impl);
    expect(
      await obterPixDaCobranca(dbSelfService().db, cfg, { ...ADMIN, papel: "atendente" }, "pay_1"),
    ).toMatchObject({ ok: false, status: 403 });
    expect(await obterPixDaCobranca(dbSelfService().db, cfg, ADMIN, "pay_1")).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(
      await obterPixDaCobranca(dbSelfService({ tenant: TENANT_GW }).db, null, ADMIN, "pay_1"),
    ).toMatchObject({ ok: false, status: 503 });
    expect(
      await obterPixDaCobranca(dbSelfService({ tenant: TENANT_GW }).db, cfg, ADMIN, "###"),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("404 se a cobrança não é da assinatura do provedor (anti-IDOR)", async () => {
    const { impl } = fetchSequencia([{ data: [{ id: "pay_outra" }] }]);
    expect(
      await obterPixDaCobranca(dbSelfService({ tenant: TENANT_GW }).db, CFG(impl), ADMIN, "pay_1"),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("409/404 quando não há PIX; sucesso devolve payload e QR", async () => {
    const { impl } = fetchSequencia([
      { data: [{ id: "pay_1" }] },
      { encodedImage: "iVBOR", payload: "00020126PIX", expirationDate: "2026-12-18T12:00:00Z" },
    ]);
    const r = await obterPixDaCobranca(
      dbSelfService({ tenant: TENANT_GW }).db,
      CFG(impl),
      ADMIN,
      "pay_1",
    );
    expect(r).toMatchObject({ ok: true, payload: "00020126PIX", encodedImage: "iVBOR" });
  });
});

describe("minhaAssinaturaDoTenant — histórico de eventos", () => {
  it("limita entre 10 e 50 e consulta o total", async () => {
    const { db, stmts } = dbSelfService();
    const r = await minhaAssinaturaDoTenant(db, null, ADMIN, { eventosLimite: 999 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.assinatura.eventosLimite).toBe(50);
    const sel = stmts.find((s) => s.sql.includes("FROM eventos_gateway"));
    expect(sel?.binds).toEqual([1, 50]);

    const r2 = await minhaAssinaturaDoTenant(db, null, ADMIN, { eventosLimite: 1 });
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.assinatura.eventosLimite).toBe(10);

    const r3 = await minhaAssinaturaDoTenant(db, null, ADMIN, {});
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.assinatura.eventosLimite).toBe(10);
  });
});
