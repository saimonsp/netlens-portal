import { describe, expect, it } from "vitest";
import { hashSenha } from "../util";
import { resolverIdentidade, type Identidade } from "./identidade";
import {
  entrar,
  entrarComGoogle,
  primeiroAdmin,
  redefinirSenha,
  trocarMinhaSenha,
} from "./sessao";

interface Stmt {
  sql: string;
  binds: unknown[];
}

interface FakeOpts {
  totalUsuarios?: number;
  sessaoRow?: Record<string, unknown> | null;
  sessaoFalha?: boolean;
  accessRow?: Record<string, unknown> | null;
  accessFalha?: boolean;
  usuarioPorEmail?: Record<string, unknown> | null;
  usuarioPorId?: Record<string, unknown> | null;
  tentativas?: { tentativas: number; atualizado_em: string } | null;
  tokenRecuperacao?: Record<string, unknown> | null;
  insertFalha?: boolean;
}

function dbFalso(opts: FakeOpts = {}) {
  const stmts: Stmt[] = [];
  const batches: Stmt[][] = [];
  const first = async (sql: string): Promise<unknown> => {
    if (sql.includes("COUNT(*) AS n")) return { n: opts.totalUsuarios ?? 1 };
    if (sql.includes("FROM sessoes s JOIN usuarios")) {
      if (opts.sessaoFalha) throw new Error("db fora");
      return opts.sessaoRow ?? null;
    }
    if (sql.includes("SELECT id FROM usuarios WHERE email")) {
      return opts.usuarioPorEmail ? { id: (opts.usuarioPorEmail.id as number) } : null;
    }
    if (sql.includes("SELECT id, nome, email, papel")) {
      if (opts.accessFalha) throw new Error("db fora");
      return opts.accessRow ?? null;
    }
    if (sql.includes("tentativas_login")) return opts.tentativas ?? null;
    if (sql.includes("tokens_recuperacao")) return opts.tokenRecuperacao ?? null;
    if (sql.includes("FROM usuarios WHERE email")) return opts.usuarioPorEmail ?? null;
    if (sql.includes("FROM usuarios WHERE id")) return opts.usuarioPorId ?? null;
    return null;
  };
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt: Stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: () => first(sql),
          run: async () => {
            if (opts.insertFalha && sql.includes("INSERT INTO usuarios")) {
              throw new Error("UNIQUE");
            }
            return { success: true, meta: { last_row_id: 42 } };
          },
        };
      },
      first: () => first(sql),
    }),
    batch: async (lista: Stmt[]) => {
      batches.push(lista);
      return [];
    },
  } as unknown as D1Database;
  return { db, stmts, batches };
}

const usuarioRow = (senhaHash: string) => ({
  id: 7,
  nome: "Ana",
  email: "ana@provedor.ex",
  senha_hash: senhaHash,
  papel: "atendente",
  ativo: 1,
  criado_em: "2026-12-14T10:00:00.000Z",
  atualizado_em: "2026-12-14T10:00:00.000Z",
});

describe("resolverIdentidade", () => {
  it("sessão válida vence e registra o acesso", async () => {
    const { db, stmts } = dbFalso({
      sessaoRow: { id: 7, nome: "Ana", email: "ana@provedor.ex", papel: "admin" },
    });
    const id = await resolverIdentidade(db, {
      tokenSessao: "tok",
      devMode: false,
      emailAccess: null,
    });
    expect(id).toMatchObject({ usuarioId: 7, papel: "admin" });
    expect(stmts.some((s) => s.sql.includes("UPDATE sessoes SET ultimo_acesso_em"))).toBe(true);
  });

  it("sem sessão: DEV_MODE -> identidade dev admin", async () => {
    const { db } = dbFalso();
    const id = await resolverIdentidade(db, {
      tokenSessao: null,
      devMode: true,
      emailAccess: null,
    });
    expect(id).toEqual({
      usuarioId: null,
      email: "dev@localhost",
      nome: "Dev local",
      papel: "admin",
      funcao: "",
      grupoId: null,
      tenantId: 1,
    });
  });

  it("falha na consulta de sessão cai para o DEV_MODE", async () => {
    const { db } = dbFalso({ sessaoFalha: true });
    const id = await resolverIdentidade(db, {
      tokenSessao: "tok",
      devMode: true,
      emailAccess: null,
    });
    expect(id?.email).toBe("dev@localhost");
  });

  it("Access cadastrado entra; desconhecido e erro de banco -> null", async () => {
    const ok = await resolverIdentidade(
      dbFalso({
        accessRow: { id: 8, nome: "Beto", email: "beto@provedor.ex", papel: "atendente" },
      }).db,
      { tokenSessao: null, devMode: false, emailAccess: " Beto@Provedor.EX " },
    );
    expect(ok).toMatchObject({ usuarioId: 8, papel: "atendente" });

    const desconhecido = await resolverIdentidade(dbFalso().db, {
      tokenSessao: null,
      devMode: false,
      emailAccess: "ninguem@provedor.ex",
    });
    expect(desconhecido).toBeNull();

    const falha = await resolverIdentidade(dbFalso({ accessFalha: true }).db, {
      tokenSessao: null,
      devMode: false,
      emailAccess: "beto@provedor.ex",
    });
    expect(falha).toBeNull();
  });
});

describe("entrar / primeiroAdmin", () => {
  it("primeiro admin: 409 se já existe; 400 senha curta; sucesso cria sessão", async () => {
    const existe = await primeiroAdmin(
      dbFalso({ totalUsuarios: 1 }).db,
      {
        corpoValido: true,
        corpo: { nome: "Ana", email: "ana@provedor.ex", senha: "segredo123" },
      },
      1,
    );
    expect(existe).toMatchObject({ ok: false, status: 409 });

    const curta = await primeiroAdmin(
      dbFalso({ totalUsuarios: 0 }).db,
      {
        corpoValido: true,
        corpo: { nome: "Ana", email: "ana@provedor.ex", senha: "curta" },
      },
      1,
    );
    expect(curta).toMatchObject({ ok: false, status: 400 });

    const ok = await primeiroAdmin(
      dbFalso({ totalUsuarios: 0 }).db,
      {
        corpoValido: true,
        corpo: { nome: "Ana", email: "ana@provedor.ex", senha: "segredo123" },
      },
      1,
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.usuario).toMatchObject({ papel: "admin", email: "ana@provedor.ex" });
    expect(ok.token.length).toBeGreaterThan(20);
  });

  it("entrar: senha errada -> 401 e registra falha; certa -> token", async () => {
    const hash = await hashSenha("segredo123");
    const errada = dbFalso({ usuarioPorEmail: usuarioRow(hash) });
    const r1 = await entrar(errada.db, { email: "ana@provedor.ex", senha: "errada123" });
    expect(r1).toMatchObject({ ok: false, status: 401 });
    expect(
      errada.stmts.some((s) => s.sql.includes("INSERT INTO tentativas_login")),
    ).toBe(true);

    const certa = dbFalso({ usuarioPorEmail: usuarioRow(hash) });
    const r2 = await entrar(certa.db, { email: "ana@provedor.ex", senha: "segredo123" });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.usuario).toMatchObject({ id: 7, papel: "atendente" });
    expect(certa.stmts.some((s) => s.sql.includes("INSERT INTO sessoes"))).toBe(true);
  });

  it("rate-limit: 5 falhas na janela -> 429 antes de buscar o usuário", async () => {
    const { db, stmts } = dbFalso({
      tentativas: { tentativas: 5, atualizado_em: new Date().toISOString() },
      usuarioPorEmail: usuarioRow("qualquer"),
    });
    const r = await entrar(db, { email: "ana@provedor.ex", senha: "segredo123" });
    expect(r).toMatchObject({ ok: false, status: 429 });
    expect(
      stmts.some((s) => s.sql.includes("FROM usuarios WHERE email = ? AND tenant_id")),
    ).toBe(false);
  });
});

describe("redefinir/trocar senha", () => {
  const futuro = new Date(Date.now() + 3600_000).toISOString();

  it("token usado -> 400; válido -> batch de redefinição", async () => {
    const usado = dbFalso({
      tokenRecuperacao: { usuario_id: 7, expira_em: futuro, usado_em: futuro },
    });
    const r1 = await redefinirSenha(usado.db, { token: "tok", novaSenha: "novasenha1" });
    expect(r1).toMatchObject({ ok: false, status: 400 });

    const valido = dbFalso({
      tokenRecuperacao: { usuario_id: 7, expira_em: futuro, usado_em: null },
    });
    const r2 = await redefinirSenha(valido.db, { token: "tok", novaSenha: "novasenha1" });
    expect(r2).toEqual({ ok: true });
    expect(valido.batches).toHaveLength(1);
    expect(valido.batches[0]).toHaveLength(3);
  });

  it("trocar: sem identidade 401; dev 400; senha atual errada 401; sucesso derruba outras sessões", async () => {
    const hash = await hashSenha("atual12345");
    const base: Identidade = {
      usuarioId: 7,
      tenantId: 1,
      nome: "Ana",
      email: "ana@provedor.ex",
      papel: "atendente",
    funcao: "",
    grupoId: null,
    };
    expect(
      await trocarMinhaSenha(dbFalso().db, null, "tok", { corpoValido: true, corpo: {} }),
    ).toMatchObject({ ok: false, status: 401 });

    expect(
      await trocarMinhaSenha(dbFalso().db, { ...base, usuarioId: null }, "tok", {
        corpoValido: true,
        corpo: {},
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const errada = await trocarMinhaSenha(
      dbFalso({ usuarioPorId: usuarioRow(hash) }).db,
      base,
      "tok",
      { corpoValido: true, corpo: { senhaAtual: "errada123", novaSenha: "novasenha1" } },
    );
    expect(errada).toMatchObject({ ok: false, status: 401 });

    const okFake = dbFalso({ usuarioPorId: usuarioRow(hash) });
    const ok = await trocarMinhaSenha(okFake.db, base, "tok-atual", {
      corpoValido: true,
      corpo: { senhaAtual: "atual12345", novaSenha: "novasenha1" },
    });
    expect(ok).toEqual({ ok: true });
    expect(okFake.stmts.some((s) => s.sql.includes("token_hash != ?"))).toBe(true);
  });
});

describe("entrarComGoogle (resolução)", () => {
  it("desconhecido sem permitir -> google_nao_cadastrado; com permitir -> cria atendente", async () => {
    const negado = await entrarComGoogle(dbFalso({ usuarioPorEmail: null }).db, {
      email: "novo@provedor.ex",
      nomeClaims: "Novo",
      permitirCadastro: false,
      tenantPadraoId: 1,
    });
    expect(negado).toEqual({ ok: false, erroCodigo: "google_nao_cadastrado" });

    const criado = await entrarComGoogle(dbFalso({ usuarioPorEmail: null }).db, {
      email: "novo@provedor.ex",
      nomeClaims: "Novo",
      permitirCadastro: true,
      tenantPadraoId: 1,
    });
    expect(criado).toEqual({ ok: true, usuarioId: 42, tenantId: 1 });
  });

  it("cadastrado desativado -> conta_desativada; ativo -> ok com o id", async () => {
    const hash = await hashSenha("x12345678");
    const desativado = await entrarComGoogle(
      dbFalso({ usuarioPorEmail: { ...usuarioRow(hash), ativo: 0 } }).db,
      { email: "ana@provedor.ex", nomeClaims: "", permitirCadastro: true,
      tenantPadraoId: 1,
    });
    expect(desativado).toEqual({ ok: false, erroCodigo: "conta_desativada" });

    const ativo = await entrarComGoogle(
      dbFalso({ usuarioPorEmail: usuarioRow(hash) }).db,
      { email: "ana@provedor.ex", nomeClaims: "", permitirCadastro: false,
      tenantPadraoId: 1,
    });
    expect(ativo).toEqual({ ok: true, usuarioId: 7, tenantId: 1 });
  });
});
