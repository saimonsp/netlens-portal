import { describe, expect, it } from "vitest";
import {
  aplicarBloqueios,
  avaliarAssinatura,
  processarWebhookAssinatura,
  type TenantAssinatura,
} from "./assinatura";

const AGORA = new Date("2026-12-14T12:00:00.000Z");

function tenant(parcial: Partial<TenantAssinatura>): TenantAssinatura {
  return {
    id: 1,
    assinaturaStatus: "ativa",
    trialTerminaEm: null,
    assinaturaExpiraEm: null,
    ...parcial,
  };
}

describe("avaliarAssinatura", () => {
  it("trial: dentro do prazo livre; vencido -> bloqueada", () => {
    expect(
      avaliarAssinatura(
        tenant({ assinaturaStatus: "trial", trialTerminaEm: "2026-12-20T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "trial", bloqueado: false });
    expect(
      avaliarAssinatura(
        tenant({ assinaturaStatus: "trial", trialTerminaEm: "2026-12-13T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "bloqueada", bloqueado: true });
    expect(avaliarAssinatura(tenant({ assinaturaStatus: "trial" }), AGORA).bloqueado).toBe(false);
  });

  it("ativa vencida: dentro da graça past_due livre; após a graça bloqueada", () => {
    expect(
      avaliarAssinatura(
        tenant({ assinaturaExpiraEm: "2026-12-13T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "past_due", bloqueado: false });
    expect(
      avaliarAssinatura(
        tenant({ assinaturaExpiraEm: "2026-12-05T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "bloqueada", bloqueado: true });
    expect(
      avaliarAssinatura(
        tenant({ assinaturaStatus: "past_due", assinaturaExpiraEm: "2026-12-13T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "past_due", bloqueado: false });
  });

  it("bloqueada/cancelada sempre bloqueiam; ativa no prazo não", () => {
    expect(avaliarAssinatura(tenant({ assinaturaStatus: "bloqueada" }), AGORA).bloqueado).toBe(true);
    expect(avaliarAssinatura(tenant({ assinaturaStatus: "cancelada" }), AGORA).bloqueado).toBe(true);
    expect(
      avaliarAssinatura(
        tenant({ assinaturaExpiraEm: "2027-01-01T00:00:00.000Z" }),
        AGORA,
      ),
    ).toEqual({ status: "ativa", bloqueado: false });
  });
});

function dbFalso(opts: {
  tenant?: Record<string, unknown> | null;
  lista?: Record<string, unknown>[];
  /** `meta.changes` do run(); 0 simula INSERT OR IGNORE não inserindo (duplicata). */
  runChanges?: number;
} = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () => opts.tenant ?? null,
          all: async () => ({ results: opts.lista ?? [] }),
          run: async () => ({
            success: true,
            meta: { last_row_id: 1, changes: opts.runChanges ?? 1 },
          }),
        };
      },
      first: async () => opts.tenant ?? null,
      all: async () => ({ results: opts.lista ?? [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

describe("processarWebhookAssinatura", () => {
  it("valida tenant/status/expiração; 404 se tenant não existe", async () => {
    const { db } = dbFalso({ tenant: { id: 5 } });
    expect(await processarWebhookAssinatura(db, { tenantId: "x", status: "ativa" })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await processarWebhookAssinatura(db, { tenantId: 5, status: "pago" })).toMatchObject({
      ok: false,
      erro: "status inválido.",
    });
    expect(
      await processarWebhookAssinatura(db, {
        tenantId: 5,
        status: "ativa",
        assinaturaExpiraEm: "não-data",
      }),
    ).toMatchObject({ ok: false, erro: "assinaturaExpiraEm inválida." });
    expect(
      await processarWebhookAssinatura(dbFalso({ tenant: null }).db, {
        tenantId: 5,
        status: "ativa",
      }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("sucesso: UPDATE com status/expiração/gateway", async () => {
    const { db, stmts } = dbFalso({ tenant: { id: 5 } });
    const r = await processarWebhookAssinatura(db, {
      tenantId: 5,
      status: "past_due",
      assinaturaExpiraEm: "2027-01-01T00:00:00.000Z",
      gatewayAssinaturaId: "gw_1",
    });
    expect(r).toEqual({ ok: true, tenantId: 5, status: "past_due" });
    const upd = stmts.find((s) => s.sql.includes("UPDATE tenants"));
    expect(upd?.binds).toEqual([
      "past_due",
      "2027-01-01T00:00:00.000Z",
      "gw_1",
      null,
      expect.any(String),
      5,
    ]);
  });

  it("eventId: registra o evento antes e não reprocessa reentrega", async () => {
    const novo = dbFalso({ tenant: { id: 5 } });
    const r1 = await processarWebhookAssinatura(novo.db, {
      tenantId: 5,
      status: "ativa",
      gateway: "asaas",
      eventId: "evt_1",
    });
    expect(r1).toEqual({ ok: true, tenantId: 5, status: "ativa" });
    const ins = novo.stmts.find((s) => s.sql.includes("INSERT OR IGNORE INTO eventos_gateway"));
    expect(ins?.binds).toEqual(["asaas", "evt_1", 5, expect.any(String)]);
    expect(novo.stmts.some((s) => s.sql.includes("UPDATE tenants"))).toBe(true);

    const repetido = dbFalso({ tenant: { id: 5, assinatura_status: "ativa" }, runChanges: 0 });
    const r2 = await processarWebhookAssinatura(repetido.db, {
      tenantId: 5,
      status: "bloqueada",
      gateway: "asaas",
      eventId: "evt_1",
    });
    expect(r2).toMatchObject({ ok: true, duplicado: true, status: "ativa" });
    expect(repetido.stmts.some((s) => s.sql.includes("UPDATE tenants"))).toBe(false);
  });

  it("ocorridoEm: evento mais velho que o último aplicado é ignorado", async () => {
    const velho = dbFalso({
      tenant: { id: 5, assinatura_status: "ativa", gateway_evento_em: "2026-12-15T00:00:00.000Z" },
    });
    const r = await processarWebhookAssinatura(velho.db, {
      tenantId: 5,
      status: "past_due",
      ocorridoEm: "2026-12-14T00:00:00.000Z",
    });
    expect(r).toMatchObject({ ok: true, ignorado: true, status: "ativa" });
    expect(velho.stmts.some((s) => s.sql.includes("UPDATE tenants"))).toBe(false);

    const novo = dbFalso({
      tenant: { id: 5, assinatura_status: "past_due", gateway_evento_em: "2026-12-14T00:00:00.000Z" },
    });
    const r2 = await processarWebhookAssinatura(novo.db, {
      tenantId: 5,
      status: "ativa",
      ocorridoEm: "2026-12-15T00:00:00.000Z",
    });
    expect(r2).toEqual({ ok: true, tenantId: 5, status: "ativa" });
    const upd = novo.stmts.find((s) => s.sql.includes("UPDATE tenants"));
    expect(upd?.binds).toContain("2026-12-15T00:00:00.000Z");
  });

  it("ocorridoEm inválido: 400", async () => {
    const { db } = dbFalso({ tenant: { id: 5 } });
    expect(
      await processarWebhookAssinatura(db, { tenantId: 5, status: "ativa", ocorridoEm: "ontem" }),
    ).toMatchObject({ ok: false, status: 400, erro: "ocorridoEm inválido." });
  });
});

describe("aplicarBloqueios", () => {
  it("trial vencido -> bloqueada; ativa vencida na graça -> past_due; em dia não toca", async () => {
    const lista = [
      { id: 1, assinatura_status: "trial", trial_termina_em: "2026-12-01T00:00:00.000Z", assinatura_expira_em: null },
      { id: 2, assinatura_status: "ativa", trial_termina_em: null, assinatura_expira_em: "2026-12-13T00:00:00.000Z" },
      { id: 3, assinatura_status: "ativa", trial_termina_em: null, assinatura_expira_em: "2027-01-01T00:00:00.000Z" },
    ];
    const { db, stmts } = dbFalso({ lista });
    const aplicados = await aplicarBloqueios(db, AGORA);
    expect(aplicados).toBe(2);
    const updates = stmts.filter((s) => s.sql.includes("UPDATE tenants"));
    expect(updates.map((u) => u.binds[0])).toEqual(["bloqueada", "past_due"]);
    expect(updates.map((u) => u.binds[2])).toEqual([1, 2]);
  });
});
