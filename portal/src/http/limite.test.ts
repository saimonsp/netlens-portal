import { describe, expect, it } from "vitest";
import type { Env } from "../env";
import { limitarRotaPublica } from "./limite";

const AGORA = new Date("2026-12-17T12:00:00.000Z");

function envFalso(opts: { contagem?: number; janelaInicio?: string } = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return {
          first: async () =>
            opts.contagem === undefined
              ? null
              : { contagem: opts.contagem, janela_inicio: opts.janelaInicio ?? AGORA.toISOString() },
          run: async () => ({ success: true }),
        };
      },
    }),
  } as unknown as D1Database;
  return { env: { DB: db } as unknown as Env, stmts };
}

function pedido(caminho: string, ip = "203.0.113.9"): Request {
  return new Request(`http://local${caminho}`, { headers: { "cf-connecting-ip": ip } });
}

describe("limitarRotaPublica", () => {
  it("rota não pública não toca o banco", async () => {
    const { env, stmts } = envFalso();
    expect(await limitarRotaPublica(pedido("/atendimento/api/chamados"), env, AGORA)).toBeNull();
    expect(stmts).toHaveLength(0);
  });

  it("primeira requisição da janela: contagem 1 e libera", async () => {
    const { env, stmts } = envFalso();
    expect(await limitarRotaPublica(pedido("/api/public/token-x/enviar"), env, AGORA)).toBeNull();
    const ins = stmts.find((s) => s.sql.includes("INSERT INTO limites_requisicao"));
    expect(ins?.binds[0]).toBe("publico:203.0.113.9");
    expect(ins?.binds[1]).toBe(1);
  });

  it("dentro da janela acima do máximo: 429 com retry-after", async () => {
    const { env } = envFalso({ contagem: 60 });
    const r = await limitarRotaPublica(pedido("/api/portal/token-y"), env, AGORA);
    expect(r?.status).toBe(429);
    expect(r?.headers.get("retry-after")).toBe("60");
    expect(((await r?.json()) as { erro: string }).erro).toContain("Muitas requisições");
  });

  it("janela velha expira e a contagem recomeça", async () => {
    const { env, stmts } = envFalso({
      contagem: 999,
      janelaInicio: "2026-12-17T10:00:00.000Z",
    });
    expect(await limitarRotaPublica(pedido("/api/assinaturas/webhook"), env, AGORA)).toBeNull();
    const ins = stmts.find((s) => s.sql.includes("INSERT INTO limites_requisicao"));
    expect(ins?.binds.slice(0, 3)).toEqual(["webhook-assinatura:203.0.113.9", 1, AGORA.toISOString()]);
  });
});
