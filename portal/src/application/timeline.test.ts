import { describe, expect, it } from "vitest";
import type { ChamadoResumo } from "../infra/chamado-repository";
import type { Identidade } from "./identidade";
import {
  adicionarMensagemAtendente,
  adicionarMensagemCliente,
  adicionarNotaInterna,
  filtrarEventosDoCliente,
  listarTimeline,
  reabrirChamado,
} from "./timeline";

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
    eventos?: Record<string, unknown>[];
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
          first: async () => opts.chamado ?? null,
          all: async () => ({ results: opts.eventos ?? [] }),
          run: async () => ({ success: true, meta: { last_row_id: 55 } }),
        };
      },
      first: async () => opts.chamado ?? null,
      all: async () => ({ results: opts.eventos ?? [] }),
    }),
    batch: async (lista: unknown[]) => lista,
  } as unknown as D1Database;
  return { db, stmts };
}

const CHAMADO_ENVIADO = {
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
};

const EVENTOS = [
  { id: 1, tenant_id: 1, chamado_id: 31, tipo: "sistema", autor: "cliente", texto: "Cliente enviou as respostas.", criado_em: "2026-12-14T10:05:00.000Z" },
  { id: 2, tenant_id: 1, chamado_id: 31, tipo: "nota_interna", autor: "ana@provedor.ex", texto: "Verificar OLT.", criado_em: "2026-12-14T10:06:00.000Z" },
  { id: 3, tenant_id: 1, chamado_id: 31, tipo: "mensagem_atendente", autor: "ana@provedor.ex", texto: "Estamos verificando.", criado_em: "2026-12-14T10:07:00.000Z" },
];

describe("listarTimeline", () => {
  it("401 sem identidade; 404 inexistente; mapeia interno p/ nota_interna", async () => {
    expect(await listarTimeline(dbFalso({ chamado: CHAMADO_ENVIADO }).db, null, 31)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await listarTimeline(dbFalso({ chamado: null }).db, IDENT, 31)).toMatchObject({
      ok: false,
      status: 404,
    });
    const r = await listarTimeline(
      dbFalso({ chamado: CHAMADO_ENVIADO, eventos: EVENTOS }).db,
      IDENT,
      31,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.eventos).toHaveLength(3);
    expect(r.eventos[1]).toMatchObject({ tipo: "nota_interna", interno: true });
    expect(filtrarEventosDoCliente(r.eventos)).toHaveLength(2);
  });
});

describe("mensagens e notas", () => {
  it("texto vazio -> 400; nota interna grava tipo/autor certos", async () => {
    expect(
      await adicionarNotaInterna(dbFalso({ chamado: CHAMADO_ENVIADO }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { texto: "  " },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const fake = dbFalso({ chamado: CHAMADO_ENVIADO });
    const r = await adicionarNotaInterna(fake.db, IDENT, 31, {
      corpoValido: true,
      corpo: { texto: "Conferir caixa de terminação" },
    });
    expect(r.ok).toBe(true);
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO eventos_chamado"));
    expect(ins?.binds).toEqual([1, 31, "nota_interna", "ana@provedor.ex", "Conferir caixa de terminação", expect.any(String)]);

    const fake2 = dbFalso({ chamado: CHAMADO_ENVIADO });
    const r2 = await adicionarMensagemAtendente(fake2.db, IDENT, 31, {
      corpoValido: true,
      corpo: { texto: "Já estamos verificando" },
    });
    expect(r2.ok).toBe(true);
  });

  it("mensagem do cliente: sem chamado 404; aguardando 409; ok grava mensagem_cliente", async () => {
    const resumo = { id: 31, tenantId: 1, status: "enviado" } as unknown as ChamadoResumo;
    expect(
      await adicionarMensagemCliente(dbFalso().db, null, { corpoValido: true, corpo: { texto: "oi" } }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await adicionarMensagemCliente(dbFalso().db, { ...resumo, status: "aguardando" }, {
        corpoValido: true,
        corpo: { texto: "oi" },
      }),
    ).toMatchObject({ ok: false, status: 409 });
    const r = await adicionarMensagemCliente(dbFalso().db, resumo, {
      corpoValido: true,
      corpo: { texto: "Alguém viu meu chamado?" },
    });
    expect(r.ok).toBe(true);
  });
});

describe("reabrirChamado", () => {
  it("não fechado -> 409; motivo curto -> 400; ok atualiza status e registra evento", async () => {
    expect(
      await reabrirChamado(dbFalso({ chamado: CHAMADO_ENVIADO }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { motivo: "cliente reclamou de novo" },
      }),
    ).toMatchObject({ ok: false, status: 409 });

    const fechado = { ...CHAMADO_ENVIADO, status: "fechado" };
    expect(
      await reabrirChamado(dbFalso({ chamado: fechado }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { motivo: "curto" },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const fake = dbFalso({ chamado: fechado });
    const r = await reabrirChamado(fake.db, IDENT, 31, {
      corpoValido: true,
      corpo: { motivo: "Cliente voltou a relatar lentidão" },
    });
    expect(r).toEqual({ ok: true, id: 31, status: "enviado" });
    expect(fake.stmts.some((s) => s.sql.includes("INSERT INTO eventos_chamado"))).toBe(true);
  });
});
