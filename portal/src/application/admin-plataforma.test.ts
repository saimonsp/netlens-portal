import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  atualizarCobrancaDoTenant,
  criarUsuarioDoTenant,
  estenderTrial,
  resumoPlataforma,
} from "./tenants";

const ADMIN: Identidade = {
  usuarioId: 1,
  tenantId: 1,
  nome: "Dono",
  email: "dono@provedor.ex",
  papel: "admin",
  funcao: "",
  grupoId: null,
};

const TENANT = {
  id: 1,
  nome: "Provedor Teste",
  slug: null,
  asn: "999",
  whatsapp_number: null,
  webhook_url: null,
  medicao_url: null,
  access_ativo: 0,
  google_permitir_cadastro: 0,
  equipamentos_secret: "segredo",
  plano: "basico",
  assinatura_status: "ativa",
  trial_termina_em: null,
  assinatura_expira_em: null,
  gateway_assinatura_id: null,
  alerta_email_to: null,
  alerta_whatsapp_to: null,
  sla_horario_inicio: null,
  sla_horario_fim: null,
  sla_dias: null,
  sla_fuso: null,
  ativo: 1,
  criado_em: "2026-12-14T00:00:00.000Z",
  atualizado_em: "2026-12-14T00:00:00.000Z",
};

function dbFalso(
  opts: {
    tenant?: Record<string, unknown> | null;
    comUso?: Record<string, unknown>[];
  } = {},
) {
  const tenant = opts.tenant === undefined ? TENANT : opts.tenant;
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const montar = (sql: string) => ({
    first: async () => {
      if (sql.includes("COUNT(*)")) return { n: (opts.comUso ?? []).length };
      return tenant ?? null;
    },
    all: async () => {
      if (sql.includes("total_chamados")) return { results: opts.comUso ?? [] };
      return { results: tenant ? [tenant] : [] };
    },
    run: async () => ({ success: true, meta: { last_row_id: 7 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return montar(sql);
      },
      ...montar(sql),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

describe("resumoPlataforma (dashboard)", () => {
  it("401 sem identidade; 403 admin de outro tenant / não-admin", async () => {
    expect(await resumoPlataforma(dbFalso().db, null)).toMatchObject({ ok: false, status: 401 });
    expect(
      await resumoPlataforma(dbFalso().db, { ...ADMIN, tenantId: 9 }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await resumoPlataforma(dbFalso().db, { ...ADMIN, papel: "atendente" }),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("classifica em dia / atraso / bloqueados / trial e soma o uso", async () => {
    const futuro = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const comUso = [
      { ...TENANT, assinatura_status: "ativa", assinatura_expira_em: futuro, total_chamados: 10, total_usuarios: 3, total_fotos: 4, bytes_fotos: 2048, total_coletas: 1 },
      { ...TENANT, id: 2, nome: "B", assinatura_status: "past_due", total_chamados: 5, total_usuarios: 2, total_fotos: 0, bytes_fotos: 0, total_coletas: 0 },
      { ...TENANT, id: 3, nome: "C", assinatura_status: "bloqueada", total_chamados: 0, total_usuarios: 1, total_fotos: 0, bytes_fotos: 0, total_coletas: 0 },
      { ...TENANT, id: 4, nome: "D", assinatura_status: "trial", total_chamados: 1, total_usuarios: 1, total_fotos: 2, bytes_fotos: 1024, total_coletas: 0 },
    ];
    const r = await resumoPlataforma(dbFalso({ comUso }).db, ADMIN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({
      totalProvedores: 4,
      emDia: 1,
      emAtraso: 1,
      bloqueados: 1,
      emTrial: 1,
      totalChamados: 16,
      totalUsuarios: 7,
      totalFotos: 6,
      bytesFotos: 3072,
    });
    expect(r.provedores[0]).toMatchObject({ plano: "basico", uso: { chamados: 10 } });
  });
});

describe("atualizarCobrancaDoTenant", () => {
  it("400 para status e data inválidos; 404 inexistente", async () => {
    const { db } = dbFalso();
    expect(
      await atualizarCobrancaDoTenant(db, ADMIN, 1, { corpoValido: true, corpo: { status: "invalido" } }),
    ).toMatchObject({ ok: false, status: 400, erro: "Status de assinatura inválido." });
    expect(
      await atualizarCobrancaDoTenant(db, ADMIN, 1, { corpoValido: true, corpo: { expiraEm: "não-data" } }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarCobrancaDoTenant(dbFalso({ tenant: null }).db, ADMIN, 99, {
        corpoValido: true,
        corpo: { status: "ativa" },
      }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("atualiza plano/status/expiração via UPDATE", async () => {
    const fake = dbFalso();
    const r = await atualizarCobrancaDoTenant(fake.db, ADMIN, 1, {
      corpoValido: true,
      corpo: { plano: "pro", status: "past_due", expiraEm: "2027-01-01" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tenant).toMatchObject({ plano: "pro", assinaturaStatus: "past_due" });
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE tenants SET plano"));
    expect(upd?.binds.slice(0, 2)).toEqual(["pro", "past_due"]);
  });
});

describe("estenderTrial", () => {
  it("400 para dias fora de 1–90; ok com padrão 14", async () => {
    const { db } = dbFalso();
    expect(await estenderTrial(db, ADMIN, 1, { corpoValido: true, corpo: { dias: 0 } })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await estenderTrial(db, ADMIN, 1, { corpoValido: true, corpo: { dias: 91 } })).toMatchObject({
      ok: false,
      status: 400,
    });
    const r = await estenderTrial(db, ADMIN, 1, { corpoValido: true, corpo: {} });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.trialTerminaEm > new Date().toISOString()).toBe(true);
  });
});

describe("criarUsuarioDoTenant (validações)", () => {
  it("401/403 e 400 para senha curta, papel e função inválidos", async () => {
    const { db } = dbFalso();
    const base = { nome: "Ana", email: "ana@provedor.ex", senha: "senha-segura-1" };
    expect(
      await criarUsuarioDoTenant(db, null, 1, { corpoValido: true, corpo: base }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await criarUsuarioDoTenant(db, ADMIN, 1, { corpoValido: true, corpo: { ...base, senha: "curta" } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("ao menos 8") });
    expect(
      await criarUsuarioDoTenant(db, ADMIN, 1, { corpoValido: true, corpo: { ...base, papel: "root" } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("admin ou atendente") });
    expect(
      await criarUsuarioDoTenant(db, ADMIN, 1, { corpoValido: true, corpo: { ...base, funcao: "gerente" } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("Função inválida") });
  });
});
