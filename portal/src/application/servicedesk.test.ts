import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  agendarVisita,
  atualizarStatusVisita,
  buscarArtigos,
  criarArtigo,
  atualizarArtigoDoTenant,
  atualizarCategoriaDoTenant,
  criarCategoria,
  excluirArtigoDoTenant,
  excluirCategoriaDoTenant,
  listarAgendaDoProvedor,
  reagendarVisita,
} from "./servicedesk";

const IDENT: Identidade = {
  usuarioId: 3,
  tenantId: 1,
  nome: "Ana",
  email: "ana@provedor.ex",
  papel: "atendente",
funcao: "",
grupoId: null,
};

function dbFalso(
  opts: {
    chamado?: Record<string, unknown> | null;
    visitaAtual?: Record<string, unknown> | null;
    categorias?: Record<string, unknown>[];
    visitas?: Record<string, unknown>[];
    artigos?: Record<string, unknown>[];
    insertFalha?: boolean;
    semLinhas?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const first = async (sql: string): Promise<unknown> => {
    if (sql.includes("FROM visitas_tecnicas")) return opts.visitaAtual ?? null;
    if (sql.includes("FROM chamados WHERE id")) return opts.chamado ?? null;
    return null;
  };
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: () => first(sql),
          all: async () => ({
            results: sql.includes("categorias_tenant")
              ? (opts.categorias ?? [])
              : sql.includes("visitas_tecnicas")
                ? (opts.visitas ?? [])
                : sql.includes("artigos_kb")
                  ? (opts.artigos ?? [])
                  : [],
          }),
          run: async () => {
            if (opts.insertFalha) throw new Error("UNIQUE");
            return {
              success: true,
              meta: {
                last_row_id: sql.includes("visitas_tecnicas") ? 88 : sql.includes("artigos_kb") ? 66 : 5,
                changes: opts.semLinhas ? 0 : 1,
              },
            };
          },
        };
      },
      first: () => first(sql),
      all: async () => ({ results: [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

const CHAMADO = {
  tenant_id: 1,
  id: 31,
  protocolo: "NL-T",
  codigo_contrato: "C-1",
  tecnologia: "fibra",
  plano_download_mbps: 300,
  bairro: null,
  responsavel: null,
  prioridade: "normal",
  prazo_atendimento_em: null,
  status: "enviado",
  criado_em: "2026-12-14T10:00:00.000Z",
  atualizado_em: "2026-12-14T10:00:00.000Z",
  token_expira_em: "2026-12-16T10:00:00.000Z",
  fotos_count: 0,
  confirmacao_solicitada_em: null,
  confirmacao_resolvido: null,
  confirmacao_comentario: null,
  confirmacao_em: null,
  confirmacao_expira_em: null,
  confirmacao_nota: null,
  finalizacao_motivo: null,
  tipo: "incidente",
  categoria: null,
  subcategoria: null,
  tags: "[]",
  sla_pausado_em: null,
};

describe("categorias", () => {
  it("401 sem identidade; 400 sem categoria; sucesso; duplicada 409", async () => {
    expect(await criarCategoria(dbFalso().db, null, { corpoValido: true, corpo: {} })).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(
      await criarCategoria(dbFalso().db, IDENT, { corpoValido: true, corpo: { categoria: " " } }),
    ).toMatchObject({ ok: false, status: 400 });
    const ok = await criarCategoria(dbFalso().db, IDENT, {
      corpoValido: true,
      corpo: { categoria: "Rede", subcategoria: "Fibra" },
    });
    expect(ok).toEqual({ ok: true, categoria: "Rede", subcategoria: "Fibra" });
    expect(
      await criarCategoria(dbFalso({ insertFalha: true }).db, IDENT, {
        corpoValido: true,
        corpo: { categoria: "Rede" },
      }),
    ).toMatchObject({ ok: false, status: 409 });
  });
});

describe("kb: editar e excluir", () => {
  it("editar: 401; 400 sem título; 404; sucesso", async () => {
    expect(
      await atualizarArtigoDoTenant(dbFalso().db, null, 7, { corpoValido: true, corpo: {} }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await atualizarArtigoDoTenant(dbFalso().db, IDENT, 7, {
        corpoValido: true,
        corpo: { titulo: " ", conteudo: "x" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarArtigoDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 7, {
        corpoValido: true,
        corpo: { titulo: "Guia", conteudo: "passos", tags: "wifi,onu" },
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await atualizarArtigoDoTenant(dbFalso().db, IDENT, 7, {
        corpoValido: true,
        corpo: { titulo: "Guia", conteudo: "passos", tags: "wifi,onu" },
      }),
    ).toEqual({ ok: true, artigo: { id: 7, titulo: "Guia", tags: ["wifi", "onu"] } });
  });

  it("excluir: 401; 404; sucesso", async () => {
    expect(await excluirArtigoDoTenant(dbFalso().db, null, 7)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await excluirArtigoDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 7)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await excluirArtigoDoTenant(dbFalso().db, IDENT, 7)).toEqual({ ok: true });
  });
});

describe("categorias: editar e excluir", () => {
  it("editar: 401; 400 id/categoria; 404; sucesso", async () => {
    expect(
      await atualizarCategoriaDoTenant(dbFalso().db, null, 4, { corpoValido: true, corpo: {} }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await atualizarCategoriaDoTenant(dbFalso().db, IDENT, 0, {
        corpoValido: true,
        corpo: { categoria: "Rede" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarCategoriaDoTenant(dbFalso().db, IDENT, 4, {
        corpoValido: true,
        corpo: { categoria: " " },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarCategoriaDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 4, {
        corpoValido: true,
        corpo: { categoria: "Rede", subcategoria: "Fibra" },
      }),
    ).toMatchObject({ ok: false, status: 404 });
    const ok = await atualizarCategoriaDoTenant(dbFalso().db, IDENT, 4, {
      corpoValido: true,
      corpo: { categoria: "Rede", subcategoria: "Fibra" },
    });
    expect(ok).toEqual({ ok: true, categoria: "Rede", subcategoria: "Fibra" });
  });

  it("excluir: 401; 400; 404; sucesso", async () => {
    expect(await excluirCategoriaDoTenant(dbFalso().db, null, 4)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await excluirCategoriaDoTenant(dbFalso().db, IDENT, -1)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await excluirCategoriaDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 4)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await excluirCategoriaDoTenant(dbFalso().db, IDENT, 4)).toEqual({ ok: true });
  });
});

describe("visitas", () => {
  const corpoOk = {
    janelaInicio: "2026-12-15T14:00:00-03:00",
    janelaFim: "2026-12-15T16:00:00-03:00",
  };

  it("chamado inexistente 404; janela inválida 400; sucesso usa e-mail como técnico padrão", async () => {
    expect(
      await agendarVisita(dbFalso({ chamado: null }).db, IDENT, 31, {
        corpoValido: true,
        corpo: corpoOk,
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await agendarVisita(dbFalso({ chamado: CHAMADO }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { ...corpoOk, janelaFim: corpoOk.janelaInicio },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const r = await agendarVisita(dbFalso({ chamado: CHAMADO }).db, IDENT, 31, {
      corpoValido: true,
      corpo: corpoOk,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.visita).toMatchObject({ id: 88, tecnico: "ana@provedor.ex", status: "agendada", protocolo: "NL-T" });
  });

  it("concluir já concluída -> 409; agenda mapeia protocolo do chamado", async () => {
    const visita = {
      id: 88,
      tenant_id: 1,
      chamado_id: 31,
      tecnico: "ana@provedor.ex",
      janela_inicio: "2026-12-15T17:00:00.000Z",
      janela_fim: "2026-12-15T19:00:00.000Z",
      observacao: null,
      status: "agendada",
      criado_por: "ana@provedor.ex",
      criado_em: "2026-12-14T11:00:00.000Z",
      atualizado_em: "2026-12-14T11:00:00.000Z",
    };
    expect(
      await atualizarStatusVisita(dbFalso({ visitaAtual: { ...visita, status: "concluida" } }).db, IDENT, 88, "cancelada"),
    ).toMatchObject({ ok: false, status: 409 });

    const ok = await atualizarStatusVisita(dbFalso({ visitaAtual: visita }).db, IDENT, 88, "concluida");
    expect(ok).toEqual({ ok: true, id: 88, status: "concluida" });

    const agenda = await listarAgendaDoProvedor(
      dbFalso({ visitas: [{ ...visita, protocolo: "NL-T", codigo_contrato: "C-1", chamado_status: "enviado" }] }).db,
      IDENT,
      {},
    );
    expect(agenda.ok).toBe(true);
    if (!agenda.ok) return;
    expect(agenda.visitas[0]).toMatchObject({ protocolo: "NL-T", codigoContrato: "C-1" });
  });

  it("reagendar: 401/404/409/janela inválida; ok cria nova ligada e marca a antiga", async () => {
    const visita = {
      id: 88,
      tenant_id: 1,
      chamado_id: 31,
      tecnico: "ana@provedor.ex",
      janela_inicio: "2026-12-15T17:00:00.000Z",
      janela_fim: "2026-12-15T19:00:00.000Z",
      observacao: "portão azul",
      status: "agendada",
      criado_por: "ana@provedor.ex",
      criado_em: "2026-12-14T11:00:00.000Z",
      atualizado_em: "2026-12-14T11:00:00.000Z",
      reagendada_para_id: null,
      reagendada_de_id: null,
      motivo_reagendamento: null,
    };
    const corpo = {
      janelaInicio: "2026-12-16T14:00:00-03:00",
      janelaFim: "2026-12-16T16:00:00-03:00",
      motivoReagendamento: "Cliente pediu novo horário",
    };
    expect(await reagendarVisita(dbFalso().db, null, 88, { corpoValido: true, corpo })).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(
      await reagendarVisita(dbFalso({ visitaAtual: null }).db, IDENT, 88, { corpoValido: true, corpo }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await reagendarVisita(
        dbFalso({ visitaAtual: { ...visita, status: "concluida" } }).db,
        IDENT,
        88,
        { corpoValido: true, corpo },
      ),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await reagendarVisita(dbFalso({ visitaAtual: visita, chamado: CHAMADO }).db, IDENT, 88, {
        corpoValido: true,
        corpo: { ...corpo, janelaFim: corpo.janelaInicio },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const fake = dbFalso({ visitaAtual: visita, chamado: CHAMADO });
    const r = await reagendarVisita(fake.db, IDENT, 88, { corpoValido: true, corpo });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.visitaAnteriorId).toBe(88);
    expect(r.visita).toMatchObject({
      chamadoId: 31,
      tecnico: "ana@provedor.ex",
      statusExibido: "agendada",
      reagendadaDeId: 88,
      motivoReagendamento: "Cliente pediu novo horário",
      protocolo: "NL-T",
    });
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO visitas_tecnicas"));
    expect(ins?.binds.slice(9, 11)).toEqual([88, "Cliente pediu novo horário"]);
    const upd = fake.stmts.find((s) => s.sql.includes("reagendada_para_id"));
    expect(upd?.binds.slice(2)).toEqual([88, 1]);
  });

  it("agendar nova a partir de cancelada: valida vínculo e liga a cadeia", async () => {
    const anterior = { id: 77, chamado_id: 31, status: "cancelada", tecnico: "ana@provedor.ex" };
    expect(
      await agendarVisita(dbFalso({ chamado: CHAMADO, visitaAtual: { ...anterior, chamado_id: 999 } }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { ...corpoOk, reagendadaDeId: 77 },
      }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("anterior") });

    const fake = dbFalso({ chamado: CHAMADO, visitaAtual: anterior });
    const r = await agendarVisita(fake.db, IDENT, 31, {
      corpoValido: true,
      corpo: { ...corpoOk, reagendadaDeId: 77 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.visita.reagendadaDeId).toBe(77);
    const upd = fake.stmts.find((s) => s.sql.includes("SET reagendada_para_id"));
    expect(upd?.binds.slice(2)).toEqual([77, 1]);
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO visitas_tecnicas"));
    expect(ins?.binds).toContain(77);
  });

  it("agenda: filtro inválido 400; filtro válido devolve resumo e precisa-reagendar", async () => {
    expect(
      await listarAgendaDoProvedor(dbFalso().db, IDENT, { filtro: "inventado" }),
    ).toMatchObject({ ok: false, status: 400 });
    const r = await listarAgendaDoProvedor(dbFalso().db, IDENT, { filtro: "atrasadas" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resumo).toMatchObject({ atrasadas: 0, precisaReagendar: 0 });
    expect(Array.isArray(r.precisaReagendar)).toBe(true);
  });
});

describe("KB", () => {
  it("título obrigatório; tag longa 400; sucesso com vínculo validado", async () => {
    expect(
      await criarArtigo(dbFalso().db, IDENT, { corpoValido: true, corpo: { conteudo: "x" } }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await criarArtigo(dbFalso().db, IDENT, {
        corpoValido: true,
        corpo: { titulo: "T", conteudo: "C", tags: ["x".repeat(31)] },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await criarArtigo(dbFalso({ chamado: null }).db, IDENT, {
        corpoValido: true,
        corpo: { titulo: "T", conteudo: "C", chamadoId: 999 },
      }),
    ).toMatchObject({ ok: false, status: 404 });

    const fake = dbFalso({ chamado: CHAMADO });
    const r = await criarArtigo(fake.db, IDENT, {
      corpoValido: true,
      corpo: { titulo: "LOS acesa", conteudo: "Conferir nível óptico…", tags: "los, fibra", chamadoId: 31 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.artigo).toMatchObject({ id: 66, titulo: "LOS acesa", tags: ["los", "fibra"], chamadoId: 31 });
  });

  it("buscarArtigos exige identidade e mapeia tags", async () => {
    expect(await buscarArtigos(dbFalso().db, null, null)).toMatchObject({ ok: false, status: 401 });
    const r = await buscarArtigos(
      dbFalso({
        artigos: [
          {
            id: 5,
            tenant_id: 1,
            titulo: "LOS",
            conteudo: "passos",
            tags: '["los"]',
            chamado_id: null,
            ativo: 1,
            criado_por: "ana@provedor.ex",
            criado_em: "2026-12-14T10:00:00.000Z",
            atualizado_em: "2026-12-14T10:00:00.000Z",
          },
        ],
      }).db,
      IDENT,
      "los",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.artigos[0].tags).toEqual(["los"]);
  });
});
