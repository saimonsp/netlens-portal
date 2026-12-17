import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import {
  assinarPayload,
  despacharEventoWebhook,
  reprocessarEntregasWebhook,
} from "./webhooks";

const ENTREGA = {
  id: 70,
  tenant_id: 1,
  tipo: "chamado_fechado",
  url: "https://erp.ex/hook",
  payload_json: '{"tipo":"chamado_fechado","tenantId":1,"dados":{"chamadoId":7}}',
  status: "pendente",
  tentativas: 0,
  ultima_tentativa_em: null,
  proxima_tentativa_em: "2026-12-17T12:00:00.000Z",
  resposta_status: null,
  erro: null,
  criado_em: "2026-12-17T12:00:00.000Z",
};

function envFalso(
  opts: {
    tenant?: Record<string, unknown> | null;
    entregas?: Record<string, unknown>[];
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const tenant = opts.tenant === undefined
    ? { id: 1, webhook_url: "https://erp.ex/hook", webhook_secret: "segredo-hmac-123" }
    : opts.tenant;
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return {
          first: async () => {
            if (sql.includes("FROM tenants")) return tenant;
            if (sql.includes("FROM webhook_entregas WHERE id")) return ENTREGA;
            return null;
          },
          all: async () => ({
            results: sql.includes("FROM webhook_entregas") ? (opts.entregas ?? []) : [],
          }),
          run: async () => ({ success: true, meta: { last_row_id: 70, changes: 1 } }),
        };
      },
    }),
  } as unknown as D1Database;
  return { env: { DB: db } as unknown as Env, stmts };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("webhooks de saída", () => {
  it("assinatura HMAC-SHA256 bate com o vetor conhecido", async () => {
    const assinatura = await assinarPayload("key", "The quick brown fox jumps over the lazy dog");
    expect(assinatura).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("sem URL configurada: false, sem registro e sem rede", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const { env, stmts } = envFalso({ tenant: { id: 1, webhook_url: null, webhook_secret: null } });
    const ok = await despacharEventoWebhook(env, {
      tenantId: 1,
      tipo: "chamado_fechado",
      dados: { chamadoId: 7 },
    });
    expect(ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stmts.some((s) => s.sql.includes("INSERT INTO webhook_entregas"))).toBe(false);
  });

  it("entrega com sucesso: assina o corpo, marca entregue com HTTP 200", async () => {
    const chamadas: { url: string; headers: Record<string, string>; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { headers: Record<string, string>; body: string }) => {
        chamadas.push({ url, headers: init.headers, body: init.body });
        return new Response("{}", { status: 200 });
      }),
    );
    const { env, stmts } = envFalso();
    const ok = await despacharEventoWebhook(env, {
      tenantId: 1,
      tipo: "chamado_fechado",
      dados: { chamadoId: 7 },
    });
    expect(ok).toBe(true);
    expect(chamadas[0].url).toBe("https://erp.ex/hook");
    expect(chamadas[0].headers["x-netlens-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(chamadas[0].body)).toMatchObject({ tipo: "chamado_fechado", tenantId: 1 });
    const upd = stmts.find((s) => s.sql.includes("UPDATE webhook_entregas"));
    // status, tentativas, agora, proxima, resposta, erro, id
    expect(upd?.binds[0]).toBe("entregue");
    expect(upd?.binds[1]).toBe(1);
    expect(upd?.binds[4]).toBe(200);
  });

  it("falha HTTP: mantém pendente com backoff de 5 min", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("erro", { status: 500 })));
    const { env, stmts } = envFalso();
    const agora = new Date("2026-12-17T12:00:00.000Z");
    const ok = await despacharEventoWebhook(
      env,
      { tenantId: 1, tipo: "visita_agendada", dados: { visitaId: 3 } },
      agora,
    );
    expect(ok).toBe(false);
    const upd = stmts.find((s) => s.sql.includes("UPDATE webhook_entregas"));
    expect(upd?.binds[0]).toBe("pendente");
    expect(upd?.binds[3]).toBe(new Date(agora.getTime() + 5 * 60_000).toISOString());
    expect(upd?.binds[5]).toBe("HTTP 500");
  });

  it("Cron: reprocessa entregas pendentes e devolve quantas tentou", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { env } = envFalso({ entregas: [ENTREGA, { ...ENTREGA, id: 71 }] });
    const n = await reprocessarEntregasWebhook(env, new Date("2026-12-17T13:00:00.000Z"));
    expect(n).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
