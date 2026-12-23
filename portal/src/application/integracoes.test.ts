import { describe, expect, it } from "vitest";
import { LIMITES_PADRAO } from "../diagnostico";
import type { ChamadoResumo } from "../infra/chamado-repository";
import type { Identidade } from "./identidade";
import {
  confirmarNoPortal,
  criarProblemaNoPortal,
  criarTokenApi,
  gerarLinkPortal,
  listarChamadosDoPortalDb,
  obterDetalheDoPortal,
  responderNoPortal,
  resolverPortalToken,
  excluirTokenApi,
} from "./integracoes";

const ATENDENTE: Identidade = {
  usuarioId: 2,
  email: "ana@ex.com",
  nome: "Ana",
  papel: "atendente",
  tenantId: 1,
  funcao: "",
  grupoId: null,
};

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
    chamadoRow?: Record<string, unknown> | null;
    eventosRows?: Record<string, unknown>[];
    visitasRows?: Record<string, unknown>[];
    submissaoRow?: Record<string, unknown> | null;
    tokensRows?: Record<string, unknown>[];
    semLinhas?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const batches: unknown[][] = [];
  const metodos = (sql: string) => ({
    first: async () => {
      if (sql.includes("FROM portal_tokens")) return opts.portalRow ?? null;
      if (sql.includes("WHERE protocolo")) return opts.chamadoRow ?? null;
      if (sql.includes("FROM submissoes WHERE")) return opts.submissaoRow ?? null;
      if (sql.includes("SELECT status FROM chamados")) return { status: "aguardando" };
      if (sql.includes("FROM equipamentos_snapshot")) return null;
      if (sql.includes("FROM chamados WHERE id")) return null;
      return opts.tokenRow ?? null;
    },
    all: async () => {
      if (sql.includes("FROM eventos_chamado")) return { results: opts.eventosRows ?? [] };
      if (sql.includes("FROM visitas_tecnicas")) return { results: opts.visitasRows ?? [] };
      if (sql.includes("FROM chamados c")) return { results: opts.chamadosPortal ?? [] };
      if (sql.includes("FROM equipamentos_snapshot")) return { results: [] };
      if (sql.includes("FROM api_tokens")) return { results: opts.tokensRows ?? [] };
      return { results: [] };
    },
    run: async () => ({
      success: opts.insertSempreOk !== false,
      meta: { last_row_id: 77, changes: opts.semLinhas ? 0 : 1 },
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

describe("portal do cliente por chamado", () => {
  const PORTAL = { tenantId: 1, codigoContrato: "C-100" };
  const CHAMADO_ROW = {
    id: 5,
    protocolo: "NL-TESTE1",
    codigo_contrato: "C-100",
    tecnologia: "fibra",
    plano_download_mbps: 300,
    bairro: null,
    responsavel: null,
    prioridade: "normal",
    prazo_atendimento_em: "2026-12-16T10:00:00.000Z",
    status: "enviado",
    criado_em: "2026-12-15T10:00:00.000Z",
    atualizado_em: "2026-12-15T10:00:00.000Z",
    token_expira_em: "2026-12-17T10:00:00.000Z",
    tenant_id: 1,
    tipo: "incidente",
    categoria: null,
    subcategoria: null,
    tags: "[]",
    grupo_id: null,
    problema_id: null,
    sla_pausado_em: null,
    confirmacao_solicitada_em: "2026-12-15T11:00:00.000Z",
    confirmacao_expira_em: "2026-12-17T11:00:00.000Z",
    confirmacao_resolvido: null,
    confirmacao_em: null,
    confirmacao_comentario: null,
    confirmacao_nota: null,
    finalizacao_motivo: null,
  };

  it("detalhe filtra nota interna, traz diagnóstico e só visitas futuras agendadas", async () => {
    const futuro = new Date(Date.now() + 86_400_000).toISOString();
    const r = await obterDetalheDoPortal(
      dbFalso({
        chamadoRow: CHAMADO_ROW,
        submissaoRow: { sintoma: "lenta", diagnostico_json: '{"codigo":"FIBRA-01"}' },
        eventosRows: [
          { id: 1, tipo: "mensagem_cliente", autor: "cliente", texto: "oi", criado_em: "2026-12-15T10:05:00.000Z" },
          { id: 2, tipo: "nota_interna", autor: "ana@provedor.ex", texto: "segredo", criado_em: "2026-12-15T10:06:00.000Z" },
          { id: 3, tipo: "mensagem_atendente", autor: "ana@provedor.ex", texto: "verificando", criado_em: "2026-12-15T10:07:00.000Z" },
        ],
        visitasRows: [
          { id: 9, chamado_id: 5, tecnico: "joao@provedor.ex", janela_inicio: futuro, janela_fim: futuro, status: "agendada" },
          { id: 8, chamado_id: 5, tecnico: "joao@provedor.ex", janela_inicio: "2020-01-01T00:00:00.000Z", janela_fim: "2020-01-01T02:00:00.000Z", status: "concluida" },
        ],
      }).db,
      PORTAL,
      "NL-TESTE1",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.detalhe.diagnosticoCodigo).toBe("FIBRA-01");
    expect(r.detalhe.confirmacao.solicitada).toBe(true);
    expect(r.detalhe.timeline.map((e) => e.tipo)).toEqual(["mensagem_cliente", "mensagem_atendente"]);
    expect(r.detalhe.visitas).toHaveLength(1);
    expect(r.detalhe.visitas[0].tecnico).toBe("joao@provedor.ex");
  });

  it("protocolo de outro contrato ou inexistente -> 404; formato inválido -> 404", async () => {
    expect(
      await obterDetalheDoPortal(
        dbFalso({ chamadoRow: { ...CHAMADO_ROW, codigo_contrato: "C-200" } }).db,
        PORTAL,
        "NL-TESTE1",
      ),
    ).toMatchObject({ ok: false, status: 404 });
    expect(await obterDetalheDoPortal(dbFalso({ chamadoRow: null }).db, PORTAL, "NL-X")).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await obterDetalheDoPortal(dbFalso().db, PORTAL, "###")).toMatchObject({ ok: false, status: 404 });
  });

  it("responder: ok com texto; 400 vazio; 409 aguardando", async () => {
    const okFake = dbFalso({ chamadoRow: CHAMADO_ROW });
    const ok = await responderNoPortal(okFake.db, PORTAL, "NL-TESTE1", {
      corpoValido: true,
      corpo: { texto: "alguma novidade?" },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.evento.tipo).toBe("mensagem_cliente");

    expect(
      await responderNoPortal(dbFalso({ chamadoRow: CHAMADO_ROW }).db, PORTAL, "NL-TESTE1", {
        corpoValido: true,
        corpo: { texto: "" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await responderNoPortal(
        dbFalso({ chamadoRow: { ...CHAMADO_ROW, status: "aguardando" } }).db,
        PORTAL,
        "NL-TESTE1",
        { corpoValido: true, corpo: { texto: "oi" } },
      ),
    ).toMatchObject({ ok: false, status: 409 });
  });

  it("confirmar pelo portal: ok quando solicitada; 409 sem solicitação", async () => {
    const ok = await confirmarNoPortal(dbFalso({ chamadoRow: CHAMADO_ROW }).db, PORTAL, "NL-TESTE1", {
      corpoValido: true,
      corpo: { resolvido: true, notaSatisfacao: 5 },
    });
    expect(ok.ok).toBe(true);
    expect(
      await confirmarNoPortal(
        dbFalso({ chamadoRow: { ...CHAMADO_ROW, confirmacao_solicitada_em: null } }).db,
        PORTAL,
        "NL-TESTE1",
        { corpoValido: true, corpo: { resolvido: true } },
      ),
    ).toMatchObject({ ok: false, status: 409 });
  });
});

describe("excluirTokenApi", () => {
  const TOKEN = { id: 4, tenant_id: 1, nome: "ERP", token_hash: "h", escopos: "[]", ativo: 0, ultimo_uso_em: null, criado_por: "a", criado_em: "x" };

  it("só admin; 404 quando não existe; 409 se ativo; exclui revogado", async () => {
    expect(await excluirTokenApi(dbFalso().db, ATENDENTE, 4)).toMatchObject({ ok: false, status: 403 });
    expect(await excluirTokenApi(dbFalso({ tokensRows: [] }).db, ADMIN, 4)).toMatchObject({ ok: false, status: 404 });
    expect(
      await excluirTokenApi(dbFalso({ tokensRows: [{ ...TOKEN, ativo: 1 }] }).db, ADMIN, 4),
    ).toMatchObject({ ok: false, status: 409 });
    expect(await excluirTokenApi(dbFalso({ tokensRows: [TOKEN] }).db, ADMIN, 4)).toEqual({ ok: true, id: 4 });
  });
});
