import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import { atualizarUsuario, criarUsuario, listarUsuarios } from "./usuarios";

const ADMIN: Identidade = {
  usuarioId: 1,
  nome: "Admin",
  email: "admin@provedor.ex",
  papel: "admin",
  funcao: "",
  grupoId: null,
  tenantId: 1,
};
const ATENDENTE: Identidade = {
  usuarioId: 2,
  nome: "Atendente",
  email: "at@provedor.ex",
  papel: "atendente",
  funcao: "",
  grupoId: null,
  tenantId: 1,
};

function dbFalso(
  opts: {
    atual?: Record<string, unknown> | null;
    lista?: Record<string, unknown>[];
    insertFalha?: boolean;
    updateFalha?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () => opts.atual ?? null,
          all: async () => ({ results: opts.lista ?? [] }),
          run: async () => {
            if (opts.insertFalha && sql.includes("INSERT INTO usuarios")) {
              throw new Error("UNIQUE");
            }
            if (opts.updateFalha && sql.includes("UPDATE usuarios")) {
              throw new Error("UNIQUE");
            }
            return { success: true, meta: { last_row_id: 55 } };
          },
        };
      },
      first: async () => opts.atual ?? null,
      all: async () => ({ results: opts.lista ?? [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

const LINHA = {
  id: 9,
  nome: "Ana",
  email: "ana@provedor.ex",
  senha_hash: "h",
  papel: "atendente",
  ativo: 1,
  criado_em: "2026-12-14T10:00:00.000Z",
  atualizado_em: "2026-12-14T10:00:00.000Z",
};

describe("listarUsuarios (application)", () => {
  it("sem identidade 401; atendente 403; admin lista mapeada", async () => {
    expect(await listarUsuarios(dbFalso().db, null)).toMatchObject({ ok: false, status: 401 });
    expect(await listarUsuarios(dbFalso().db, ATENDENTE)).toMatchObject({
      ok: false,
      status: 403,
      erro: "Só administradores podem gerenciar usuários.",
    });
    const r = await listarUsuarios(dbFalso({ lista: [LINHA] }).db, ADMIN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.usuarios[0]).toMatchObject({ id: 9, ativo: true, criadoEm: LINHA.criado_em });
  });
});

describe("criarUsuario (application)", () => {
  const corpoOk = {
    corpoValido: true,
    corpo: { nome: "Novo", email: "novo@provedor.ex", senha: "segredo123", papel: "atendente" },
  };

  it("atendente -> 403 antes de validar; papel inválido -> 400", async () => {
    expect(await criarUsuario(dbFalso().db, ATENDENTE, corpoOk)).toMatchObject({
      ok: false,
      status: 403,
    });
    const r = await criarUsuario(dbFalso().db, ADMIN, {
      corpoValido: true,
      corpo: { ...corpoOk.corpo, papel: "root" },
    });
    expect(r).toMatchObject({ ok: false, erro: "Papel deve ser admin ou atendente." });
  });

  it("sucesso devolve resumo com id novo; conflito de e-mail -> 409", async () => {
    const r = await criarUsuario(dbFalso().db, ADMIN, corpoOk);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.usuario).toMatchObject({ id: 55, papel: "atendente", ativo: true });

    const dup = await criarUsuario(dbFalso({ insertFalha: true }).db, ADMIN, corpoOk);
    expect(dup).toMatchObject({ ok: false, status: 409 });
  });

  it("admin nunca nasce com função operacional (visualizador forçado vira '')", async () => {
    const r = await criarUsuario(dbFalso().db, ADMIN, {
      corpoValido: true,
      corpo: {
        nome: "Admin2",
        email: "admin2@provedor.ex",
        senha: "segredo123",
        papel: "admin",
        funcao: "visualizador",
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.usuario.papel).toBe("admin");
    expect(r.usuario.funcao).toBe("");
  });
});

describe("atualizarUsuario (application)", () => {
  it("inexistente -> 404; nada para atualizar -> 400; ativo não-boolean -> 400", async () => {
    expect(
      await atualizarUsuario(dbFalso({ atual: null }).db, ADMIN, 9, {
        corpoValido: true,
        corpo: { nome: "X" },
      }),
    ).toMatchObject({ ok: false, status: 404 });

    const vazio = await atualizarUsuario(dbFalso({ atual: LINHA }).db, ADMIN, 9, {
      corpoValido: true,
      corpo: {},
    });
    expect(vazio).toMatchObject({ ok: false, erro: "Nada para atualizar." });

    const ativoRuim = await atualizarUsuario(dbFalso({ atual: LINHA }).db, ADMIN, 9, {
      corpoValido: true,
      corpo: { ativo: "sim" },
    });
    expect(ativoRuim).toMatchObject({ ok: false, erro: "ativo deve ser true ou false." });
  });

  it("sucesso: UPDATE com binds e releitura; desativar derruba sessões; conflito -> 409", async () => {
    const fake = dbFalso({ atual: LINHA });
    const r = await atualizarUsuario(fake.db, ADMIN, 9, {
      corpoValido: true,
      corpo: { ativo: false },
    });
    expect(r.ok).toBe(true);
    expect(fake.stmts.some((s) => s.sql.includes("UPDATE usuarios SET ativo = ?"))).toBe(true);
    expect(fake.stmts.some((s) => s.sql.includes("DELETE FROM sessoes WHERE usuario_id"))).toBe(
      true,
    );

    const dup = await atualizarUsuario(dbFalso({ atual: LINHA, updateFalha: true }).db, ADMIN, 9, {
      corpoValido: true,
      corpo: { email: "outro@provedor.ex" },
    });
    expect(dup).toMatchObject({ ok: false, status: 409 });
  });

  it("promover a admin limpa a função; admin com função no corpo é normalizada", async () => {
    const fake1 = dbFalso({ atual: { ...LINHA, funcao: "tecnico" } });
    const r1 = await atualizarUsuario(fake1.db, ADMIN, 9, {
      corpoValido: true,
      corpo: { papel: "admin" },
    });
    expect(r1.ok).toBe(true);
    const upd1 = fake1.stmts.find((s) => s.sql.includes("UPDATE usuarios SET"));
    expect(upd1?.sql).toContain("funcao = ?");
    expect(upd1?.binds).toContain("");

    const fake2 = dbFalso({ atual: { ...LINHA, papel: "admin", funcao: "" } });
    const r2 = await atualizarUsuario(fake2.db, ADMIN, 9, {
      corpoValido: true,
      corpo: { funcao: "visualizador" },
    });
    expect(r2.ok).toBe(true);
    const upd2 = fake2.stmts.find((s) => s.sql.includes("UPDATE usuarios SET"));
    expect(upd2?.binds).toContain("");
    expect(upd2?.binds).not.toContain("visualizador");
  });
});
