import { describe, expect, it } from "vitest";
import type { Env } from "./env";
import {
  dataDeCorte,
  limparChamadosAntigos,
  limparEventosGatewayAntigos,
  limparRegistrosCampoAntigos,
} from "./limpeza";

describe("dataDeCorte", () => {
  it("subtrai os dias corretamente", () => {
    const agora = new Date("2026-12-31T12:00:00.000Z");
    expect(dataDeCorte(30, agora)).toBe("2026-12-01T12:00:00.000Z");
    expect(dataDeCorte(0, agora)).toBe("2026-12-31T12:00:00.000Z");
  });
});

describe("limparEventosGatewayAntigos", () => {
  it("apaga eventos recebidos antes do corte de retenção", async () => {
    const executadas: { sql: string; binds: unknown[] }[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...binds: unknown[]) => {
          executadas.push({ sql, binds });
          return {
            run: async () => ({ success: true, meta: { last_row_id: 0, changes: 3 } }),
          };
        },
      }),
    } as unknown as D1Database;
    const agora = new Date("2026-12-17T12:00:00.000Z");
    expect(await limparEventosGatewayAntigos(db, agora)).toBe(3);
    expect(executadas[0].sql).toContain("DELETE FROM eventos_gateway WHERE recebido_em < ?");
    expect(executadas[0].binds).toEqual([dataDeCorte(180, agora)]);
  });
});

function envFalso(opts: {
  chamadosAntigos?: number[];
  fotos?: string[];
  anexos?: string[];
  registrosAntigos?: { id: number; foto_r2_key: string | null }[];
} = {}) {
  const batches: { sql: string; binds: unknown[] }[][] = [];
  const deletes: string[][] = [];
  const rodar = (sql: string) => ({
    all: async () => {
      if (sql.includes("SELECT id FROM chamados")) {
        return { results: (opts.chamadosAntigos ?? []).map((id) => ({ id })) };
      }
      if (sql.includes("FROM fotos WHERE")) {
        return { results: (opts.fotos ?? []).map((r2_key) => ({ r2_key })) };
      }
      if (sql.includes("FROM anexos_chamado WHERE")) {
        return { results: (opts.anexos ?? []).map((r2_key) => ({ r2_key })) };
      }
      if (sql.includes("FROM registros_campo")) {
        return { results: opts.registrosAntigos ?? [] };
      }
      return { results: [] };
    },
    run: async () => ({ success: true, meta: { last_row_id: 0, changes: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => ({ sql, binds, ...rodar(sql) }),
      ...rodar(sql),
    }),
    batch: async (lista: { sql: string; binds: unknown[] }[]) => {
      batches.push(lista);
      return [];
    },
  } as unknown as D1Database;
  const env = {
    DB: db,
    PHOTOS: {
      delete: async (chaves: string[]) => {
        deletes.push(chaves);
      },
    },
  } as unknown as Env;
  return { env, batches, deletes };
}

const AGORA = new Date("2026-12-15T03:00:00.000Z");

describe("limparChamadosAntigos (retenção completa)", () => {
  it("apaga fotos+anexos no R2 e todas as tabelas filhas; KB só desvincula", async () => {
    const fake = envFalso({ chamadosAntigos: [7, 8], fotos: ["f1.jpg"], anexos: ["a1.pdf", "a2.png"] });
    const r = await limparChamadosAntigos(fake.env, AGORA, 30, 1);
    expect(r).toEqual({ chamadosRemovidos: 2, fotosRemovidas: 3 });
    expect(fake.deletes).toEqual([["f1.jpg", "a1.pdf", "a2.png"]]);
    const sqls = (fake.batches[0] ?? []).map((s) => s.sql);
    for (const tabela of [
      "DELETE FROM fotos",
      "DELETE FROM anexos_chamado",
      "DELETE FROM resultados_testes",
      "DELETE FROM submissoes",
      "DELETE FROM fechamentos",
      "DELETE FROM eventos_chamado",
      "DELETE FROM auditoria",
      "DELETE FROM visitas_tecnicas",
      "DELETE FROM coletas_tecnicas",
      "DELETE FROM registros_campo",
      "DELETE FROM chamados",
    ]) {
      expect(sqls.some((s) => s.includes(tabela)), tabela).toBe(true);
    }
    expect(sqls.some((s) => s.includes("UPDATE artigos_kb SET chamado_id = NULL"))).toBe(true);
  });

  it("sem chamados antigos: nada apaga, nenhum delete no R2", async () => {
    const fake = envFalso();
    const r = await limparChamadosAntigos(fake.env, AGORA, 30, 1);
    expect(r).toEqual({ chamadosRemovidos: 0, fotosRemovidas: 0 });
    expect(fake.deletes).toEqual([]);
    expect(fake.batches).toEqual([]);
  });
});

describe("limparRegistrosCampoAntigos", () => {
  it("apaga a foto no R2 e as linhas antigas (decididas ou pendentes)", async () => {
    const fake = envFalso({
      registrosAntigos: [
        { id: 11, foto_r2_key: "campo/1/u1.jpg" },
        { id: 12, foto_r2_key: null },
      ],
    });
    const r = await limparRegistrosCampoAntigos(fake.env, AGORA, 30, 1);
    expect(r).toEqual({ registrosRemovidos: 2, fotosRemovidas: 1 });
    expect(fake.deletes).toEqual([["campo/1/u1.jpg"]]);
  });

  it("nada antigo: zeros e nenhum delete", async () => {
    const fake = envFalso();
    const r = await limparRegistrosCampoAntigos(fake.env, AGORA, 30, 1);
    expect(r).toEqual({ registrosRemovidos: 0, fotosRemovidas: 0 });
    expect(fake.deletes).toEqual([]);
  });
});
