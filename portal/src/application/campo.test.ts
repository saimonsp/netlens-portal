import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import { decidirRegistroDeCampo, listarPendentesDeCampo, registrarCampo } from "./campo";

const IDENT: Identidade = {
  usuarioId: 3,
  tenantId: 1,
  nome: "Técnico",
  email: "tecnico@provedor.ex",
  papel: "atendente",
funcao: "",
grupoId: null,
};

function dbFalso(
  opts: {
    existente?: Record<string, unknown> | null;
    atual?: Record<string, unknown> | null;
    lista?: Record<string, unknown>[];
    insertFalha?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  let inserts = 0;
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () =>
            sql.includes("client_uuid = ?") ? (opts.existente ?? null) : (opts.atual ?? null),
          all: async () => ({ results: opts.lista ?? [] }),
          run: async () => {
            if (sql.includes("INSERT INTO registros_campo")) {
              inserts++;
              if (opts.insertFalha) throw new Error("UNIQUE");
              return { success: true, meta: { last_row_id: 31 } };
            }
            return { success: true, meta: { last_row_id: 0 } };
          },
        };
      },
      first: async () => opts.atual ?? null,
      all: async () => ({ results: opts.lista ?? [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts, inserts: () => inserts };
}

const CORPO_OK = {
  corpoValido: true,
  corpo: {
    clientUuid: "abc-1234-def",
    codigoContrato: "C-100",
    tipo: "medicao",
    leitura: "-18 dBm",
    observacao: "Sinal ok na caixa",
  },
};

describe("registrarCampo (application)", () => {
  it("sem identidade 401; uuid/contrato inválidos 400 (sem insert)", async () => {
    const { db, inserts } = dbFalso();
    expect(await registrarCampo(db, null, CORPO_OK)).toMatchObject({ ok: false, status: 401 });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...CORPO_OK.corpo, clientUuid: "curto" },
      }),
    ).toMatchObject({ ok: false, erro: "clientUuid inválido." });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...CORPO_OK.corpo, codigoContrato: "com espaço" },
      }),
    ).toMatchObject({ ok: false, erro: "Código do contrato inválido." });
    expect(inserts()).toBe(0);
  });

  it("sucesso: insere pendente com tenant da identidade", async () => {
    const { db, stmts } = dbFalso();
    const r = await registrarCampo(db, IDENT, CORPO_OK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(false);
    expect(r.registro).toMatchObject({
      id: 31,
      status: "pendente",
      codigoContrato: "C-100",
      tipo: "medicao",
      leitura: "-18 dBm",
    });
    const ins = stmts.find((s) => s.sql.includes("INSERT INTO registros_campo"));
    expect(ins?.binds[0]).toBe(1);
    expect(ins?.binds[1]).toBe("abc-1234-def");
  });

  it("idempotência: UUID já sincronizado devolve duplicado sem inserir", async () => {
    const existente = {
      id: 31,
      tenant_id: 1,
      client_uuid: "abc-1234-def",
      codigo_contrato: "C-100",
      tipo: "medicao",
      leitura: "-18 dBm",
      observacao: null,
      status: "aprovado",
      criado_em: "2026-12-14T10:00:00.000Z",
      decidido_em: null,
      decidido_por: null,
    };
    const { db, inserts } = dbFalso({ existente });
    const r = await registrarCampo(db, IDENT, CORPO_OK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(true);
    expect(r.registro.status).toBe("aprovado");
    expect(inserts()).toBe(0);
  });
});

describe("aprovação de campo", () => {
  const pendente = {
    id: 31,
    tenant_id: 1,
    client_uuid: "abc-1234-def",
    codigo_contrato: "C-100",
    tipo: "visita",
    leitura: null,
    observacao: null,
    status: "pendente",
    criado_em: "2026-12-14T10:00:00.000Z",
    decidido_em: null,
    decidido_por: null,
  };

  it("listar pendentes exige identidade e mapeia o resumo", async () => {
    expect(await listarPendentesDeCampo(dbFalso().db, null)).toMatchObject({
      ok: false,
      status: 401,
    });
    const r = await listarPendentesDeCampo(dbFalso({ lista: [pendente] }).db, IDENT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.registros[0]).toMatchObject({ id: 31, clientUuid: "abc-1234-def", status: "pendente" });
  });

  it("decidir: 404 inexistente (outro tenant cai aqui), 409 já decidido, aprovar grava quem decidiu", async () => {
    expect(
      await decidirRegistroDeCampo(dbFalso({ atual: null }).db, IDENT, 31, "aprovar"),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await decidirRegistroDeCampo(
        dbFalso({ atual: { ...pendente, status: "aprovado" } }).db,
        IDENT,
        31,
        "rejeitar",
      ),
    ).toMatchObject({ ok: false, status: 409 });

    const fake = dbFalso({ atual: pendente });
    const r = await decidirRegistroDeCampo(fake.db, IDENT, 31, "aprovar");
    expect(r).toEqual({ ok: true, id: 31, status: "aprovado" });
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE registros_campo"));
    expect(upd?.binds).toEqual(["aprovado", "tecnico@provedor.ex", expect.any(String), 31, 1]);
  });
});
