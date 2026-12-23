import { describe, expect, it } from "vitest";
import {
  atualizarRegraDoTenant,
  criarRegraAutomacao,
  executarAutomacoes,
  excluirRegraDoTenant,
} from "./automacoes";
import type { Identidade } from "./identidade";

const IDENT: Identidade = {
  usuarioId: 3,
  tenantId: 1,
  nome: "Ana",
  email: "ana@provedor.ex",
  papel: "atendente",
  funcao: "",
  grupoId: null,
};

function dbFalso(opts: {
  regras?: Record<string, unknown>[];
  vencidos?: Record<string, unknown>[];
  semResp?: Record<string, unknown>[];
  grupo?: Record<string, unknown> | null;
  semLinhas?: boolean;
} = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const metodos = (sql: string) => ({
    first: async () => opts.grupo ?? null,
    all: async () => {
      if (sql.includes("FROM regras_automacao")) return { results: opts.regras ?? [] };
      if (sql.includes("sla_escalado_em IS NULL")) return { results: opts.vencidos ?? [] };
      if (sql.includes("sem_responsavel_avisado_em IS NULL")) return { results: opts.semResp ?? [] };
      if (sql.includes("FROM tenants")) return { results: [{ id: 1 }] };
      return { results: [] };
    },
    run: async () => ({ success: true, meta: { last_row_id: 12, changes: opts.semLinhas ? 0 : 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...metodos(sql),
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return { ...stmt, ...metodos(sql) };
      },
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

describe("criarRegraAutomacao", () => {
  it("401 sem identidade; evento inválido 400; atribuir_grupo exige grupo existente", async () => {
    expect(
      await criarRegraAutomacao(dbFalso().db, null, { corpoValido: true, corpo: { nome: "R", evento: "sla_vencido" } }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await criarRegraAutomacao(dbFalso().db, IDENT, {
        corpoValido: true,
        corpo: { nome: "R", evento: "outro" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await criarRegraAutomacao(dbFalso({ grupo: null }).db, IDENT, {
        corpoValido: true,
        corpo: { nome: "R", evento: "sla_vencido", acao: "atribuir_grupo", grupoId: 9 },
      }),
    ).toMatchObject({ ok: false, status: 404 });
    const ok = await criarRegraAutomacao(
      dbFalso({ grupo: { id: 9, tenant_id: 1, nome: "Escalonamento", descricao: null, ativo: 1, criado_em: "2026-12-15" } }).db,
      IDENT,
      { corpoValido: true, corpo: { nome: "Escalar vencido", evento: "sla_vencido", acao: "atribuir_grupo", grupoId: 9 } },
    );
    expect(ok).toEqual({
      ok: true,
      regra: { id: 12, nome: "Escalar vencido", evento: "sla_vencido", acao: "atribuir_grupo", grupoId: 9, ativo: true },
    });
  });
});

describe("executarAutomacoes", () => {
  const regra = (evento: string, acao: string, grupo_id: number | null = null) => ({
    id: 1,
    tenant_id: 1,
    nome: "R",
    evento,
    acao,
    grupo_id,
    ativo: 1,
    criado_em: "2026-12-15T00:00:00.000Z",
  });

  it("escala vencidos (com grupo da regra), avisa sem-responsável e conta ações", async () => {
    const avisos: unknown[] = [];
    const fake = dbFalso({
      regras: [regra("sla_vencido", "atribuir_grupo", 7), regra("sem_responsavel_24h", "notificar")],
      vencidos: [{ id: 31, protocolo: "NL-1", prazoEm: "2026-12-14T00:00:00.000Z", criadoEm: "2026-12-14T00:00:00.000Z" }],
      semResp: [{ id: 32, protocolo: "NL-2", prazoEm: null, criadoEm: "2026-12-13T00:00:00.000Z" }],
    });
    const n = await executarAutomacoes(fake.db, new Date("2026-12-15T12:00:00.000Z"), async (a) => {
      avisos.push(a);
    });
    expect(n).toBe(2);
    expect(avisos).toHaveLength(2);
    const upd = fake.stmts.find((s) => s.sql.includes("sla_escalado_em = ?"));
    expect(upd?.binds).toEqual([expect.any(String), 7, 31, 1]);
  });

  it("sem regra ativa para o evento: nada executa", async () => {
    const fake = dbFalso({
      regras: [{ ...regra("sla_vencido", "notificar"), ativo: 0 }],
      vencidos: [{ id: 31, protocolo: "NL-1", prazoEm: null, criadoEm: "2026-12-14T00:00:00.000Z" }],
    });
    const n = await executarAutomacoes(fake.db, new Date("2026-12-15T12:00:00.000Z"), async () => {});
    expect(n).toBe(0);
  });
});

describe("regras: editar e excluir", () => {
  it("editar: 401; evento inválido 400; 404; sucesso", async () => {
    expect(
      await atualizarRegraDoTenant(dbFalso().db, null, 3, { corpoValido: true, corpo: {} }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await atualizarRegraDoTenant(dbFalso().db, IDENT, 3, {
        corpoValido: true,
        corpo: { nome: "R", evento: "outro" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarRegraDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 3, {
        corpoValido: true,
        corpo: { nome: "R", evento: "sla_vencido" },
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await atualizarRegraDoTenant(dbFalso().db, IDENT, 3, {
        corpoValido: true,
        corpo: { nome: "R", evento: "sla_vencido", acao: "notificar" },
      }),
    ).toEqual({ ok: true, id: 3 });
  });

  it("excluir: 401; 404; sucesso", async () => {
    expect(await excluirRegraDoTenant(dbFalso().db, null, 3)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await excluirRegraDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 3)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await excluirRegraDoTenant(dbFalso().db, IDENT, 3)).toEqual({ ok: true });
  });
});
