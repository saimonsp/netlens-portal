import { describe, expect, it } from "vitest";
import { LIMITES_PADRAO } from "../diagnostico";
import type { ChamadoResumo } from "../infra/chamado-repository";
import type { Identidade } from "./identidade";
import {
  criarProblemaNoPortal,
  criarTokenApi,
  gerarLinkPortal,
  listarChamadosDoPortalDb,
  resolverPortalToken,
} from "./integracoes";

const ADMIN: Identidade = {
  usuarioId: 1,
  tenantId: 1,
  nome: "Ana",
  email: "ana@provedor.ex",
  papel: "admin",
  funcao: "",
  grupoId: null,
};

function dbFalso(
  opts: {
    portalRow?: Record<string, unknown> | null;
    tokenRow?: Record<string, unknown> | null;
    chamadosPortal?: Record<string, unknown>[];
    insertSempreOk?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const batches: unknown[][] = [];
  const metodos = (sql: string) => ({
    first: async () => {
      if (sql.includes("FROM portal_tokens")) return opts.portalRow ?? null;
      if (sql.includes("SELECT status FROM chamados")) return { status: "aguardando" };
      if (sql.includes("FROM equipamentos_snapshot")) return null;
      if (sql.includes("FROM chamados WHERE id")) return null;
      return opts.tokenRow ?? null;
    },
    all: async () => {
      if (sql.includes("FROM chamados c")) return { results: opts.chamadosPortal ?? [] };
      if (sql.includes("FROM equipamentos_snapshot")) return { results: [] };
      return { results: [] };
    },
    run: async () => ({
      success: opts.insertSempreOk !== false,
      meta: { last_row_id: 77 },
    }),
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
    batch: async (lista: unknown[]) => {
      batches.push(lista);
      return [];
    },
  } as unknown as D1Database;
  return { db, stmts, batches };
}

describe("tokens de API", () => {
  it("só admin emite; escopo inválido 400; sucesso devolve o token uma vez", async () => {
    expect(
      await criarTokenApi(dbFalso().db, { ...ADMIN, papel: "atendente" }, {
        corpoValido: true,
        corpo: { nome: "ERP" },
      }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await criarTokenApi(dbFalso().db, ADMIN, {
        corpoValido: true,
        corpo: { nome: "ERP", escopos: ["tudo"] },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const fake = dbFalso();
    const r = await criarTokenApi(fake.db, ADMIN, {
      corpoValido: true,
      corpo: { nome: "ERP principal" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.token.startsWith("nl_")).toBe(true);
    expect(r.resumo).toMatchObject({ id: 77, nome: "ERP principal", escopos: ["chamados:ler", "chamados:criar"] });
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO api_tokens"));
    expect(ins?.binds[0]).toBe(1);
    expect(String(ins?.binds[2]).length).toBe(64); // hash sha256 hex
  });
});

describe("portal do cliente", () => {
  const portalRow = {
    id: 3,
    tenant_id: 1,
    codigo_contrato: "C-100",
    token_hash: "x",
    expira_em: "2027-01-14T00:00:00.000Z",
    criado_por: "ana@provedor.ex",
    criado_em: "2026-12-15T00:00:00.000Z",
  };

  it("resolver: token válido -> contrato/tenant; expirado -> null", async () => {
    expect(await resolverPortalToken(dbFalso({ portalRow }).db, "token-qualquer")).toEqual({
      tenantId: 1,
      codigoContrato: "C-100",
    });
    expect(
      await resolverPortalToken(
        dbFalso({ portalRow: { ...portalRow, expira_em: "2020-01-01T00:00:00.000Z" } }).db,
        "token-qualquer",
      ),
    ).toBeNull();
  });

  it("gerar link valida contrato e devolve token/expiração ~30d", async () => {
    expect(await gerarLinkPortal(dbFalso().db, ADMIN, "com espaço")).toMatchObject({
      ok: false,
      status: 400,
    });
    const ok = await gerarLinkPortal(dbFalso().db, ADMIN, "C-100");
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.token.length).toBeGreaterThan(20);
  });

  it("listar chamados do contrato mapeia diagnóstico", async () => {
    const lista = await listarChamadosDoPortalDb(
      dbFalso({
        chamadosPortal: [
          {
            protocolo: "NL-1",
            status: "enviado",
            tecnologia: "fibra",
            criado_em: "2026-12-15T10:00:00.000Z",
            atualizado_em: "2026-12-15T10:00:00.000Z",
            sintoma: "lenta",
            diagnostico_json: '{"codigo":"WIFI-01"}',
          },
        ],
      }).db,
      { tenantId: 1, codigoContrato: "C-100" },
    );
    expect(lista[0]).toMatchObject({ protocolo: "NL-1", sintoma: "lenta", diagnosticoCodigo: "WIFI-01" });
  });

  it("criar problema pelo portal: valida sintoma, cria e submete (diagnóstico sai)", async () => {
    const fake = dbFalso();
    const portas = {
      db: fake.db,
      photos: { put: async () => undefined, delete: async () => undefined } as unknown as R2Bucket,
      limites: LIMITES_PADRAO,
      notificar: async () => undefined,
    };
    const r = await criarProblemaNoPortal(
      fake.db,
      { tenantId: 1, codigoContrato: "C-100" },
      {
        corpoValido: true,
        corpo: {
          tecnologia: "fibra",
          sintoma: "lenta",
          desdeQuando: "hoje",
          horario: "manha",
          afetaTodos: "sim",
          jaReiniciou: "nao",
          luzVermelhaLos: "nao",
        },
      },
      portas,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.diagnosticoCodigo).toBeTruthy();
    expect(fake.batches.length).toBeGreaterThan(0);

    const invalido = await criarProblemaNoPortal(dbFalso().db, { tenantId: 1, codigoContrato: "C-100" }, {
      corpoValido: true,
      corpo: { sintoma: "explodiu" },
    }, portas);
    expect(invalido.ok).toBe(false);
  });
});

// ChamadoResumo só para tipar fixtures futuras (sem uso direto aqui).
export type { ChamadoResumo };
