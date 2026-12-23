import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import { criarTenant, listarTenants, listarUsuariosDoTenant } from "./tenants";

function dbFalso(
  opts: { lista?: Record<string, unknown>[]; insertUsuarioFalha?: boolean } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () => ({ id: 1 }),
          all: async () => ({ results: opts.lista ?? [] }),
          run: async () => {
            if (opts.insertUsuarioFalha && sql.includes("INSERT INTO usuarios")) {
              throw new Error("UNIQUE");
            }
            return {
              success: true,
              meta: { last_row_id: sql.includes("INSERT INTO tenants") ? 9 : 55 },
            };
          },
        };
      },
      first: async () => ({ id: 1 }),
      all: async () => ({ results: opts.lista ?? [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

const ADMIN_PADRAO: Identidade = {
  usuarioId: 1,
  tenantId: 1,
  nome: "Dono",
  email: "dono@provedor.ex",
  papel: "admin",
funcao: "",
grupoId: null,
};
const ADMIN_OUTRO_TENANT: Identidade = { ...ADMIN_PADRAO, tenantId: 9 };
const ATENDENTE: Identidade = { ...ADMIN_PADRAO, usuarioId: 2, papel: "atendente" };

const CORPO_OK = {
  corpoValido: true,
  corpo: {
    nome: "Provedor B",
    asn: "999,888",
    whatsappNumber: "+55 (11) 99999-9999",
    primeiroAdmin: { nome: "Beto", email: "beto@provedorb.ex", senha: "segredo123" },
  },
};

describe("listarTenants (application)", () => {
  it("sem identidade 401; atendente 403; admin de outro tenant 403; padrão lista", async () => {
    expect(await listarTenants(dbFalso().db, null)).toMatchObject({ ok: false, status: 401 });
    expect(await listarTenants(dbFalso().db, ATENDENTE)).toMatchObject({ ok: false, status: 403 });
    expect(await listarTenants(dbFalso().db, ADMIN_OUTRO_TENANT)).toMatchObject({
      ok: false,
      status: 403,
    });

    const r = await listarTenants(
      dbFalso({ lista: [{ id: 1, nome: "Provedor Teste", asn: "0", ativo: 1, criado_em: "2026-12-14" }] }).db,
      ADMIN_PADRAO,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tenants).toHaveLength(1);
    expect(r.tenants[0]).toMatchObject({ id: 1, nome: "Provedor Teste", ativo: true });
    expect(r.tenants[0]).not.toHaveProperty("equipamentos_secret");
  });
});

describe("criarTenant (application)", () => {
  it("validações: nome, ASN, WhatsApp, URL e primeiro admin", async () => {
    const { db } = dbFalso();
    expect(
      await criarTenant(db, ADMIN_PADRAO, { corpoValido: true, corpo: { nome: "" } }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("nome do provedor") });
    expect(
      await criarTenant(db, ADMIN_PADRAO, {
        corpoValido: true,
        corpo: { nome: "B", asn: "abc" },
      }),
    ).toMatchObject({ ok: false, erro: "ASN inválido." });
    expect(
      await criarTenant(db, ADMIN_PADRAO, {
        corpoValido: true,
        corpo: { nome: "B", whatsappNumber: "123" },
      }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("WhatsApp inválido") });
    expect(
      await criarTenant(db, ADMIN_PADRAO, {
        corpoValido: true,
        corpo: { nome: "B", webhookUrl: "ftp://x" },
      }),
    ).toMatchObject({ ok: false, erro: "webhookUrl inválida." });
    expect(
      await criarTenant(db, ADMIN_PADRAO, {
        corpoValido: true,
        corpo: { nome: "B", primeiroAdmin: { nome: "A", email: "invalido", senha: "segredo123" } },
      }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("e-mail válido") });
  });

  it("sucesso: cria tenant + admin com tenant_id novo; resumo sem segredo", async () => {
    const { db, stmts } = dbFalso();
    const r = await criarTenant(db, ADMIN_PADRAO, CORPO_OK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tenant).toMatchObject({
      id: 9,
      nome: "Provedor B",
      asn: "999,888",
      whatsappNumber: "5511999999999",
      ativo: true,
    });
    expect(r.primeiroAdmin).toMatchObject({ id: 55, papel: "admin", email: "beto@provedorb.ex" });
    const insertUsuario = stmts.find((s) => s.sql.includes("INSERT INTO usuarios"));
    expect(insertUsuario?.binds).toContain(9);
  });

  it("falha ao criar o admin -> 409", async () => {
    const r = await criarTenant(dbFalso({ insertUsuarioFalha: true }).db, ADMIN_PADRAO, CORPO_OK);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
});

describe("listarUsuariosDoTenant (só administradores)", () => {
  it("401 sem identidade; a lista filtra atendentes", async () => {
    expect(await listarUsuariosDoTenant(dbFalso().db, null, 1)).toMatchObject({
      ok: false,
      status: 401,
    });
    const r = await listarUsuariosDoTenant(
      dbFalso({
        lista: [
          { id: 1, nome: "Admin", email: "a@x", senha_hash: "h", papel: "admin", ativo: 1, criado_em: "x", funcao: "", grupo_id: null },
          { id: 2, nome: "Maria", email: "m@x", senha_hash: "h", papel: "atendente", ativo: 1, criado_em: "x", funcao: "", grupo_id: null },
        ],
      }).db,
      ADMIN_PADRAO,
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.usuarios.map((u) => u.email)).toEqual(["a@x"]);
  });
});
