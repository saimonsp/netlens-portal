import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import { exportarDadosDoTenant } from "./tenants";

const ADMIN: Identidade = {
  usuarioId: 1,
  tenantId: 1,
  nome: "Dono",
  email: "dono@provedor.ex",
  papel: "admin",
  funcao: "",
  grupoId: null,
};

function dbFalso() {
  const tenant = {
    id: 1,
    nome: "Provedor Teste",
    slug: null,
    asn: "0",
    whatsapp_number: null,
    webhook_url: null,
    medicao_url: null,
    access_ativo: 0,
    google_permitir_cadastro: 0,
    equipamentos_secret: "segredo-nao-exportar",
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
  const metodos = (sql: string) => ({
    first: async () => tenant,
    all: async () => {
      if (sql.includes("FROM usuarios")) {
        return { results: [{ id: 2, nome: "Ana", email: "ana@provedor.ex", senha_hash: "HASH", papel: "atendente", ativo: 1 }] };
      }
      if (sql.includes("FROM api_tokens")) {
        return { results: [{ id: 1, nome: "ERP", token_hash: "HASH", escopos: "[]" }] };
      }
      if (sql.includes("FROM tenants")) return { results: [tenant] };
      return { results: [] };
    },
    run: async () => ({ success: true, meta: { last_row_id: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...metodos(sql),
      bind: () => ({ ...metodos(sql) }),
    }),
  } as unknown as D1Database;
  return { db };
}

describe("exportarDadosDoTenant", () => {
  it("401 sem identidade; 403 admin de outro tenant", async () => {
    expect(await exportarDadosDoTenant(dbFalso().db, null, 1)).toMatchObject({ ok: false, status: 401 });
    expect(
      await exportarDadosDoTenant(dbFalso().db, { ...ADMIN, tenantId: 9 }, 1),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("exporta as tabelas sem nenhum campo sensível", async () => {
    const r = await exportarDadosDoTenant(dbFalso().db, ADMIN, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const dump = JSON.stringify(r.dados);
    expect(dump).not.toContain("HASH");
    expect(dump).not.toContain("segredo-nao-exportar");
    expect(dump).not.toContain("senha_hash");
    expect(dump).not.toContain("token_hash");
    expect(dump).not.toContain("equipamentos_secret");
    expect((r.dados.usuarios as Record<string, unknown>[])[0]).toMatchObject({ email: "ana@provedor.ex" });
    expect(r.dados.tenant).toHaveLength(1);
  });
});
