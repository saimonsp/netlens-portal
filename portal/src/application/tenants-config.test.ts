import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import { atualizarConfigTenant } from "./tenants";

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
  asn: "0",
  whatsapp_number: null,
  webhook_url: null,
  medicao_url: null,
  access_ativo: 0,
  google_permitir_cadastro: 0,
  equipamentos_secret: "segredo-atual",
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

function dbFalso(opts: { tenant?: Record<string, unknown> | null } = { tenant: TENANT }) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () => opts.tenant ?? null,
          all: async () => ({ results: opts.tenant ? [opts.tenant] : [] }),
          run: async () => ({ success: true, meta: { last_row_id: 1 } }),
        };
      },
      first: async () => opts.tenant ?? null,
      all: async () => ({ results: opts.tenant ? [opts.tenant] : [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

describe("atualizarConfigTenant", () => {
  it("401 sem identidade; 403 admin de outro tenant; 404 inexistente", async () => {
    expect(
      await atualizarConfigTenant(dbFalso().db, null, 1, { corpoValido: true, corpo: { asn: "9" } }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await atualizarConfigTenant(dbFalso().db, { ...ADMIN, tenantId: 9 }, 1, {
        corpoValido: true,
        corpo: { asn: "9" },
      }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await atualizarConfigTenant(dbFalso({ tenant: null }).db, ADMIN, 99, {
        corpoValido: true,
        corpo: { asn: "9" },
      }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("validações: ASN, WhatsApp, SLA e segredo curto", async () => {
    const { db } = dbFalso();
    expect(
      await atualizarConfigTenant(db, ADMIN, 1, { corpoValido: true, corpo: { asn: "abc" } }),
    ).toMatchObject({ ok: false, erro: "ASN inválido." });
    expect(
      await atualizarConfigTenant(db, ADMIN, 1, { corpoValido: true, corpo: { whatsappNumber: "123" } }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("WhatsApp inválido") });
    expect(
      await atualizarConfigTenant(db, ADMIN, 1, { corpoValido: true, corpo: { slaHorarioInicio: "8h" } }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("Horário de SLA") });
    expect(
      await atualizarConfigTenant(db, ADMIN, 1, { corpoValido: true, corpo: { equipamentosSecret: "curto" } }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("Segredo do coletor") });
  });

  it("atualização parcial preserva os demais campos no resumo", async () => {
    const fake = dbFalso();
    const r = await atualizarConfigTenant(fake.db, ADMIN, 1, {
      corpoValido: true,
      corpo: { asn: "999", slaHorarioInicio: "08:00", slaHorarioFim: "18:00", slaDias: "1,2,3,4,5" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tenant).toMatchObject({ nome: "Provedor Teste", asn: "999", slaHorarioInicio: "08:00", slaDias: "1,2,3,4,5" });
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE tenants SET"));
    expect(upd?.binds[0]).toBe("Provedor Teste");
    expect(upd?.binds[1]).toBe("999");
  });
});
