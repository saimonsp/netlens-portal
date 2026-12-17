import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import { executarCron } from "./cron";

interface Stmt {
  sql: string;
  binds: unknown[];
}

function envFalso(
  opts: {
    antigos?: number[];
    retencao?: string;
    alertaTo?: string;
    relatorioRows?: { dia: string; payload: string }[];
    falhaSessoes?: boolean;
    falhaMetricas?: boolean;
    assinaturasParaAviso?: { id: number; nome: string; assinatura_status: string; assinatura_expira_em: string }[];
  } = {},
) {
  const stmts: Stmt[] = [];
  const batches: Stmt[][] = [];
  const fotosApagadas: string[][] = [];

  const executar = (sql: string) => ({
    first: async () => null,
    all: async () => {
      if (sql.includes("assinatura_aviso_em")) {
        return { results: opts.assinaturasParaAviso ?? [] };
      }
      if (sql.includes("FROM tenants")) {
        return { results: [{ id: 1, alerta_email_to: opts.alertaTo ?? null }] };
      }
      if (sql.includes("SELECT dia, payload FROM metricas_diarias")) {
        return { results: opts.relatorioRows ?? [] };
      }
      if (sql.includes("COUNT(*) AS total")) {
        if (opts.falhaMetricas) throw new Error("metricas fora");
        return {
          results: [
            { dia: "2026-12-14", total: 2, fechados: 1, enviados: 1 },
          ],
        };
      }
      if (sql.includes("diagnostico_json FROM submissoes")) {
        return {
          results: [
            { dia: "2026-12-14", diagnostico_json: '{"codigo":"WIFI-01"}' },
          ],
        };
      }
      if (sql.includes("SELECT id FROM chamados WHERE criado_em")) {
        return { results: (opts.antigos ?? []).map((id) => ({ id })) };
      }
      return { results: [] };
    },
    run: async () => {
      if (opts.falhaSessoes && sql.startsWith("DELETE FROM sessoes")) {
        throw new Error("sessoes fora");
      }
      return { success: true, meta: { last_row_id: 0 } };
    },
  });
  const db = {
    prepare: (sql: string) => ({
      ...executar(sql),
      bind: (...binds: unknown[]) => {
        const stmt: Stmt = { sql, binds };
        stmts.push(stmt);
        return { ...stmt, ...executar(sql) };
      },
    }),
    batch: async (lista: Stmt[]) => {
      batches.push(lista);
      return [];
    },
  } as unknown as D1Database;
  const env = {
    DB: db,
    PHOTOS: {
      delete: async (chaves: string[]) => {
        fotosApagadas.push(chaves);
      },
    },
    RETENCAO_DIAS: opts.retencao,
    ALERTA_EMAIL_TO: opts.alertaTo,
    ALERTA_EMAIL_FROM: "de@provedor.ex",
    RESEND_API_KEY: "chave",
  } as unknown as Env;
  return { env, stmts, batches, fotosApagadas };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("executarCron", () => {
  it("dia comum: sessões, métricas e limpeza ok; sem relatório", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env, batches } = envFalso({ alertaTo: "dono@provedor.ex" });
    const r = await executarCron(env, new Date("2026-12-15T03:00:00.000Z"));
    expect(r.sessoesOk).toBe(true);
    expect(r.metricasDias).toBe(1);
    expect(r.visitasPrecisandoReagendar).toBe(0);
    expect(r.limpeza).toEqual({
      chamadosRemovidos: 0,
      fotosRemovidas: 0,
      registrosCampoRemovidos: 0,
      fotosCampoRemovidas: 0,
    });
    expect(r.relatorioEnviado).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(batches.length).toBeGreaterThanOrEqual(1); // inserts de métricas
  });

  it("retenção: corte usa RETENCAO_DIAS válido e cai p/ 30d quando inválido", async () => {
    const agora = new Date("2026-12-14T03:00:00.000Z");
    const sete = envFalso({ retencao: "7" });
    await executarCron(sete.env, agora);
    const bindSete = sete.stmts.find((s) =>
      s.sql.includes("SELECT id FROM chamados WHERE criado_em"),
    );
    expect(bindSete?.binds).toEqual(["2026-12-07T03:00:00.000Z", 1]);

    const invalido = envFalso({ retencao: "abc" });
    await executarCron(invalido.env, agora);
    const bindPadrao = invalido.stmts.find((s) =>
      s.sql.includes("SELECT id FROM chamados WHERE criado_em"),
    );
    expect(bindPadrao?.binds).toEqual(["2026-11-14T03:00:00.000Z", 1]);
  });

  it("dia 1º com e-mail configurado: relatório mensal enviado (payload quebrado conta 0)", async () => {
    const chamadasFetch: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      chamadasFetch.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response("{}", { status: 200 });
    });
    const { env } = envFalso({
      alertaTo: "dono@provedor.ex",
      relatorioRows: [
        { dia: "2026-12-01", payload: JSON.stringify({ total: 3 }) },
        { dia: "2026-11-30", payload: "invalido" },
      ],
    });
    const r = await executarCron(env, new Date("2026-12-01T03:00:00.000Z"));
    expect(r.relatorioEnviado).toBe(true);
    expect(chamadasFetch).toHaveLength(1);
    const body = JSON.parse(chamadasFetch[0].body) as {
      subject: string;
      text: string;
      to: string[];
    };
    expect(body.subject).toContain("relatório mensal");
    expect(body.text).toContain("Total: 3");
    expect(body.to).toEqual(["dono@provedor.ex"]);
  });

  it("dia 1º sem destinatário: nenhum envio", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env } = envFalso({ relatorioRows: [{ dia: "2026-12-01", payload: "{}" }] });
    const r = await executarCron(env, new Date("2026-12-01T03:00:00.000Z"));
    expect(r.relatorioEnviado).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falha numa etapa não impede as demais", async () => {
    const { env } = envFalso({ falhaSessoes: true });
    const r = await executarCron(env, new Date("2026-12-14T03:00:00.000Z"));
    expect(r.sessoesOk).toBe(false);
    expect(r.metricasDias).toBe(1);
    expect(r.limpeza).not.toBeNull();
  });
});

describe("executarCron — aviso de vencimento da assinatura", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tenants a vencer recebem aviso uma vez e ficam marcados", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env, stmts } = envFalso({
      alertaTo: "dono@provedor.ex",
      assinaturasParaAviso: [
        {
          id: 7,
          nome: "Provedor Vencendo",
          assinatura_status: "ativa",
          assinatura_expira_em: "2026-12-16T03:00:00.000Z",
        },
      ],
    });
    const r = await executarCron(env, new Date("2026-12-15T03:00:00.000Z"));
    expect(r.sessoesOk).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1); // e-mail Resend do aviso
    const marcado = stmts.find((s) => s.sql.includes("SET assinatura_aviso_em"));
    expect(marcado?.binds).toEqual(["2026-12-15T03:00:00.000Z", 7]);
  });
});
