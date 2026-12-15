import { describe, expect, it } from "vitest";
import type { ChamadoResumo } from "../infra/chamado-repository";
import { fecharChamado } from "./fechar-chamado";
import {
  confirmarResolucao,
  finalizarConfirmacoesExpiradas,
  solicitarConfirmacao,
} from "./confirmacao";

interface Stmt {
  sql: string;
  binds: unknown[];
}

function dbFalso(
  opts: {
    atual?: Record<string, unknown> | null;
    expiradas?: { id: number; tenant_id: number; protocolo: string }[];
    batchFalha?: boolean;
  } = {},
) {
  const stmts: Stmt[] = [];
  const batches: Stmt[][] = [];
  const metodos = (sql: string) => ({
    first: async () => opts.atual ?? null,
    all: async () => ({
      results:
        sql.includes("confirmacao_expira_em <=") && sql.includes("status = 'enviado'")
          ? (opts.expiradas ?? [])
          : [],
    }),
    run: async () => ({ success: true, meta: { last_row_id: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...metodos(sql),
      bind: (...binds: unknown[]) => {
        const stmt: Stmt = { sql, binds };
        stmts.push(stmt);
        return { ...stmt, ...metodos(sql) };
      },
    }),
    batch: async (lista: Stmt[]) => {
      batches.push(lista);
      if (opts.batchFalha) throw new Error("batch falhou");
      return [];
    },
  } as unknown as D1Database;
  return { db, stmts, batches };
}

const LINHA = {
  id: 31,
  tenant_id: 1,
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
  confirmacao_solicitada_em: null as string | null,
  confirmacao_resolvido: null as number | null,
  confirmacao_comentario: null as string | null,
  confirmacao_em: null as string | null,
  confirmacao_expira_em: null as string | null,
  finalizacao_motivo: null as string | null,
};

function resumo(parcial: Partial<ChamadoResumo> = {}): ChamadoResumo {
  return {
    tenantId: 1,
    confirmacaoSolicitadaEm: null,
    confirmacaoResolvido: null,
    confirmacaoEm: null,
    confirmacaoComentario: null,
    confirmacaoExpiraEm: null,
    confirmacaoNota: null,
    finalizacaoMotivo: null,
    tipo: "incidente",
    categoria: null,
    subcategoria: null,
    tags: [],
    slaPausadoEm: null,
    prazoEfetivoEm: null,
    grupoId: null,
    problemaId: null,
    id: 31,
    protocolo: "NL-T",
    codigoContrato: "C-1",
    tecnologia: "fibra",
    planoDownloadMbps: 300,
    bairro: null,
    responsavel: null,
    prioridade: "normal",
    prazoAtendimentoEm: null,
    status: "enviado",
    criadoEm: LINHA.criado_em,
    atualizadoEm: LINHA.atualizado_em,
    tokenExpiraEm: LINHA.token_expira_em,
    temFotos: false,
    fotosCount: 0,
    ...parcial,
  };
}

describe("solicitarConfirmacao", () => {
  it("404 inexistente; 409 se ainda não enviado; ok gera token e prazo de 48h", async () => {
    expect(await solicitarConfirmacao(dbFalso({ atual: null }).db, 31, 1)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(
      await solicitarConfirmacao(
        dbFalso({ atual: { ...LINHA, status: "aguardando" } }).db,
        31,
        1,
      ),
    ).toMatchObject({ ok: false, status: 409 });

    const antes = Date.now();
    const r = await solicitarConfirmacao(dbFalso({ atual: LINHA }).db, 31, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.token.length).toBeGreaterThan(20);
    const horas = (new Date(r.confirmacaoExpiraEm).getTime() - antes) / 3600_000;
    expect(horas).toBeGreaterThan(47);
    expect(horas).toBeLessThan(49);
  });
});

describe("confirmarResolucao (cliente)", () => {
  it("404 sem chamado; 409 não solicitada; 400 resolvido não-boolean; 409 já decidido", async () => {
    const { db } = dbFalso();
    expect(
      await confirmarResolucao(db, null, { corpoValido: true, corpo: { resolvido: true } }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await confirmarResolucao(db, resumo(), { corpoValido: true, corpo: { resolvido: true } }),
    ).toMatchObject({ ok: false, status: 409 });
    const solicitada = resumo({ confirmacaoSolicitadaEm: "2026-12-14T11:00:00.000Z" });
    expect(
      await confirmarResolucao(db, solicitada, { corpoValido: true, corpo: { resolvido: "sim" } }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await confirmarResolucao(db, solicitada, {
        corpoValido: true,
        corpo: { resolvido: true, notaSatisfacao: 6 },
      }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("Nota de satisfação") });
    expect(
      await confirmarResolucao(db, resumo({ ...solicitada, confirmacaoResolvido: true }), {
        corpoValido: true,
        corpo: { resolvido: true },
      }),
    ).toMatchObject({ ok: false, status: 409 });
  });

  it("ok: registra resolvido + comentário do cliente", async () => {
    const fake = dbFalso();
    const r = await confirmarResolucao(
      fake.db,
      resumo({ confirmacaoSolicitadaEm: "2026-12-14T11:00:00.000Z" }),
      { corpoValido: true, corpo: { resolvido: false, comentario: "continua sem sinal" } },
    );
    expect(r).toEqual({ ok: true, resolvido: false });
    const upd = fake.stmts.find((s) => s.sql.includes("confirmacao_resolvido = ?"));
    expect(upd?.binds).toEqual([0, "continua sem sinal", null, expect.any(String), 31, 1]);
  });
});

describe("finalizarConfirmacoesExpiradas", () => {
  it("encerra vencidas sem resposta com motivo de decurso de prazo", async () => {
    const fake = dbFalso({
      expiradas: [
        { id: 31, tenant_id: 1, protocolo: "NL-T" },
        { id: 32, tenant_id: 1, protocolo: "NL-U" },
      ],
    });
    const n = await finalizarConfirmacoesExpiradas(fake.db, new Date("2026-12-17T12:00:00.000Z"));
    expect(n).toBe(2);
    const updates = fake.stmts.filter((s) => s.sql.includes("finalizacao_motivo = ?"));
    expect(updates).toHaveLength(2);
    expect(String(updates[0].binds[1])).toContain("48h");
  });
});

describe("fecharChamado: gate da confirmação", () => {
  const corpoOk = { causaReal: "WIFI-01", numeroMensagens: 1, resumoAjudou: "sim" };
  const resolver = async () => "ana@provedor.ex";

  it("sem confirmação e sem justificativa -> 409; justificativa curta -> 409", async () => {
    const { db } = dbFalso({ atual: LINHA });
    expect(
      await fecharChamado(db, 31, { corpoValido: true, corpo: corpoOk }, resolver, 1),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await fecharChamado(
        db,
        31,
        {
          corpoValido: true,
          corpo: { ...corpoOk, finalizarSemConfirmacao: true, motivoFinalizacao: "curto" },
        },
        resolver,
        1,
      ),
    ).toMatchObject({ ok: false, status: 409 });
  });

  it("com justificativa registrada -> finaliza e grava o motivo; confirmado -> dispensa justificativa", async () => {
    const fake = dbFalso({ atual: LINHA });
    const r = await fecharChamado(
      fake.db,
      31,
      {
        corpoValido: true,
        corpo: {
          ...corpoOk,
          finalizarSemConfirmacao: true,
          motivoFinalizacao: "Cliente não respondeu após contato telefônico registrado",
        },
      },
      resolver,
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.confirmacaoDoCliente).toBe(false);
    expect(r.finalizacaoMotivo).toContain("contato telefônico");

    const fake2 = dbFalso({ atual: { ...LINHA, confirmacao_resolvido: 1 } });
    const r2 = await fecharChamado(fake2.db, 31, { corpoValido: true, corpo: corpoOk }, resolver, 1);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.confirmacaoDoCliente).toBe(true);
    expect(r2.finalizacaoMotivo).toBeNull();
  });
});
