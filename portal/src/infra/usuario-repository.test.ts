import { describe, expect, it } from "vitest";
import {
  aplicarRedefinicaoSenha,
  buscarUsuarioPorEmail,
  contarUsuarios,
  inserirUsuario,
  limparSessoesETokensVencidos,
  resumoUsuario,
  type UsuarioRow,
} from "./usuario-repository";

function dbFalso(opts: {
  linha?: unknown;
  firstFalha?: boolean;
} = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const batches: { sql: string; binds: unknown[] }[][] = [];
  const executar = {
    first: async () => {
      if (opts.firstFalha) throw new Error("db fora");
      return opts.linha ?? null;
    },
    run: async () => ({ success: true, meta: { last_row_id: 77 } }),
  };
  const db = {
    prepare: (sql: string) => ({
      ...executar,
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return { ...stmt, ...executar };
      },
    }),
    batch: async (lista: { sql: string; binds: unknown[] }[]) => {
      batches.push(lista);
      return [];
    },
  } as unknown as D1Database;
  return { db, stmts, batches };
}

const ROW: UsuarioRow = {
  id: 3,
  nome: "Ana",
  email: "ana@provedor.ex",
  senha_hash: "hash",
  papel: "admin",
  ativo: 1,
  criado_em: "2026-12-14T10:00:00.000Z",
  atualizado_em: "2026-12-14T10:00:00.000Z",
  tenant_id: 1,
  funcao: "",
  grupo_id: null,
};

describe("usuario-repository", () => {
  it("resumoUsuario mapeia ativo p/ boolean e criado_em p/ criadoEm", () => {
    expect(resumoUsuario(ROW)).toEqual({
      funcao: "",
      grupoId: null,
      id: 3,
      nome: "Ana",
      email: "ana@provedor.ex",
      papel: "admin",
      ativo: true,
      criadoEm: "2026-12-14T10:00:00.000Z",
    });
    expect(resumoUsuario({ ...ROW, ativo: 0 }).ativo).toBe(false);
  });

  it("contarUsuarios: n da linha; erro de banco -> 0", async () => {
    expect(await contarUsuarios(dbFalso({ linha: { n: 4 } }).db)).toBe(4);
    expect(await contarUsuarios(dbFalso({ firstFalha: true }).db)).toBe(0);
    expect(await contarUsuarios(dbFalso({ linha: null }).db)).toBe(0);
  });

  it("buscarUsuarioPorEmail liga o e-mail; inserirUsuario devolve o id", async () => {
    const { db, stmts } = dbFalso({ linha: ROW });
    expect(await buscarUsuarioPorEmail(db, "ana@provedor.ex", 1)).toMatchObject({ id: 3 });
    expect(stmts[0].binds).toEqual(["ana@provedor.ex", 1]);

    const id = await inserirUsuario(db, {
      nome: "Beto",
      email: "beto@provedor.ex",
      senhaHash: "h",
      papel: "atendente",
      funcao: "",
      grupoId: null,
      tenantId: 1,
      agora: "2026-12-14T11:00:00.000Z",
    });
    expect(id).toBe(77);
    expect(stmts[1].binds).toEqual([
      "Beto",
      "beto@provedor.ex",
      "h",
      "atendente",
      "2026-12-14T11:00:00.000Z",
      "2026-12-14T11:00:00.000Z",
      1,
      "",
      null,
    ]);
  });

  it("aplicarRedefinicaoSenha: batch senha + uso do token + derruba sessões", async () => {
    const { db, batches } = dbFalso();
    await aplicarRedefinicaoSenha(db, {
      usuarioId: 3,
      tenantId: 1,
      senhaHash: "nova",
      agora: "2026-12-14T12:00:00.000Z",
      tokenHash: "th",
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(3);
    expect(batches[0][0].sql).toContain("UPDATE usuarios SET senha_hash");
    expect(batches[0][1].sql).toContain("tokens_recuperacao SET usado_em");
    expect(batches[0][2].sql).toContain("DELETE FROM sessoes WHERE usuario_id");
  });

  it("limparSessoesETokensVencidos: dois DELETEs com os cortes recebidos", async () => {
    const { db, stmts } = dbFalso();
    await limparSessoesETokensVencidos(db, "AGORA", "CORTE");
    expect(stmts).toHaveLength(2);
    expect(stmts[0].binds).toEqual(["AGORA"]);
    expect(stmts[1].binds).toEqual(["CORTE"]);
  });
});
