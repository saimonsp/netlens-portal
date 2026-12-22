import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  excluirPlanoDaPlataforma,
  listarPlanosDaPlataforma,
  salvarPlanoDaPlataforma,
  valorDoPlanoPorCodigo,
} from "./planos";

const ADMIN: Identidade = {
  usuarioId: 1,
  email: "admin@ex.com",
  nome: "Admin",
  papel: "admin",
  tenantId: 1,
  funcao: "",
  grupoId: null,
};

const ATENDENTE: Identidade = { ...ADMIN, papel: "atendente" };

const PLANO = {
  id: 4,
  codigo: "pro",
  nome: "Pro",
  valor_mensal: 199.9,
  descricao: null,
  ativo: 1,
  ordem: 2,
  criado_em: "2026-12-22T00:00:00.000Z",
  atualizado_em: "2026-12-22T00:00:00.000Z",
};

function dbFalso(
  opts: {
    planos?: Record<string, unknown>[];
    planoPorCodigo?: Record<string, unknown> | null;
    planoPorId?: Record<string, unknown> | null;
    tenantsUsando?: number;
    insertFalha?: boolean;
    semLinhas?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const executar = (sql: string) => ({
    first: async (): Promise<unknown> => {
      if (sql.includes("FROM tenants WHERE ativo")) return { id: 1 };
      if (sql.includes("FROM planos WHERE codigo")) return opts.planoPorCodigo ?? null;
      if (sql.includes("FROM planos WHERE id")) return opts.planoPorId ?? null;
      if (sql.includes("COUNT(*)") && sql.includes("FROM tenants")) {
        return { n: opts.tenantsUsando ?? 0 };
      }
      return null;
    },
    all: async () => ({
      results: sql.includes("FROM planos") ? (opts.planos ?? []) : [],
    }),
    run: async () => {
      if (opts.insertFalha) throw new Error("UNIQUE");
      return { success: true, meta: { last_row_id: 9, changes: opts.semLinhas ? 0 : 1 } };
    },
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

describe("catálogo de planos", () => {
  it("listar: 401 sem identidade; 403 fora do tenant principal; sucesso inclui inativos", async () => {
    expect(await listarPlanosDaPlataforma(dbFalso().db, null)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await listarPlanosDaPlataforma(dbFalso().db, ATENDENTE)).toMatchObject({
      ok: false,
      status: 403,
    });
    const r = await listarPlanosDaPlataforma(dbFalso({ planos: [PLANO] }).db, ADMIN);
    expect(r).toEqual({
      ok: true,
      planos: [
        {
          id: 4,
          codigo: "pro",
          nome: "Pro",
          valorMensal: 199.9,
          descricao: null,
          ativo: true,
          ordem: 2,
        },
      ],
    });
  });

  it("salvar: 403; 400 nome/código/valor; cria; duplicado 409", async () => {
    const entrada = (corpo: Record<string, unknown>) => ({ corpoValido: true, corpo });
    expect(
      await salvarPlanoDaPlataforma(dbFalso().db, ATENDENTE, entrada({ nome: "Pro" })),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await salvarPlanoDaPlataforma(dbFalso().db, ADMIN, entrada({ nome: " " })),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await salvarPlanoDaPlataforma(dbFalso().db, ADMIN, entrada({ nome: "Pro", codigo: "X!" })),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await salvarPlanoDaPlataforma(
        dbFalso().db,
        ADMIN,
        entrada({ nome: "Pro", codigo: "pro", valorMensal: -1 }),
      ),
    ).toMatchObject({ ok: false, status: 400 });

    const ok = await salvarPlanoDaPlataforma(
      dbFalso().db,
      ADMIN,
      entrada({ nome: "Pro", codigo: "PRO", valorMensal: 199.9, ordem: 2 }),
    );
    expect(ok).toMatchObject({
      ok: true,
      plano: { id: 9, codigo: "pro", nome: "Pro", valorMensal: 199.9, ativo: true },
    });

    expect(
      await salvarPlanoDaPlataforma(
        dbFalso({ insertFalha: true }).db,
        ADMIN,
        entrada({ nome: "Pro", codigo: "pro" }),
      ),
    ).toMatchObject({ ok: false, status: 409 });
  });

  it("salvar com id: 404 quando não existe; atualiza mantendo o código", async () => {
    expect(
      await salvarPlanoDaPlataforma(dbFalso({ planoPorId: null }).db, ADMIN, {
        corpoValido: true,
        corpo: { id: 4, nome: "Pro", valorMensal: 250 },
      }),
    ).toMatchObject({ ok: false, status: 404 });

    const { db, stmts } = dbFalso({ planoPorId: PLANO });
    const r = await salvarPlanoDaPlataforma(db, ADMIN, {
      corpoValido: true,
      corpo: { id: 4, nome: "Pro Plus", valorMensal: 249.9, ordem: 3, ativo: false },
    });
    expect(r).toMatchObject({
      ok: true,
      plano: { id: 4, codigo: "pro", nome: "Pro Plus", valorMensal: 249.9, ativo: false },
    });
    const upd = stmts.find((s) => s.sql.startsWith("UPDATE planos"));
    expect(upd?.binds).toEqual(["Pro Plus", 249.9, null, 0, 3, expect.any(String), 4]);
  });

  it("excluir: 400; 404; 409 se em uso; 409 se último ativo; sucesso", async () => {
    expect(await excluirPlanoDaPlataforma(dbFalso().db, ADMIN, 0)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(
      await excluirPlanoDaPlataforma(dbFalso({ planoPorId: null }).db, ADMIN, 4),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await excluirPlanoDaPlataforma(dbFalso({ planoPorId: PLANO, tenantsUsando: 1 }).db, ADMIN, 4),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await excluirPlanoDaPlataforma(
        dbFalso({ planoPorId: PLANO, planos: [PLANO] }).db,
        ADMIN,
        4,
      ),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await excluirPlanoDaPlataforma(
        dbFalso({ planoPorId: { ...PLANO, id: 5, codigo: "starter" }, planos: [PLANO, { ...PLANO, id: 5, codigo: "starter" }] }).db,
        ADMIN,
        5,
      ),
    ).toEqual({ ok: true });
  });

  it("valorDoPlanoPorCodigo: só devolve valor > 0 do catálogo", async () => {
    expect(await valorDoPlanoPorCodigo(dbFalso({ planoPorCodigo: PLANO }).db, "pro")).toBe(199.9);
    expect(
      await valorDoPlanoPorCodigo(dbFalso({ planoPorCodigo: { ...PLANO, valor_mensal: 0 } }).db, "pro"),
    ).toBeNull();
    expect(await valorDoPlanoPorCodigo(dbFalso({ planoPorCodigo: null }).db, "pro")).toBeNull();
  });
});
