import { describe, expect, it } from "vitest";
import {
  buscarTenantPadrao,
  buscarTenantPorSegredoEquipamentos,
  criarTenant,
  resolverTenantPadraoId,
} from "./tenant-repository";

function dbFalso(opts: { linha?: Record<string, unknown> | null; falha?: boolean } = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return {
          first: async () => {
            if (opts.falha) throw new Error("db fora");
            return opts.linha ?? null;
          },
          run: async () => ({ success: true, meta: { last_row_id: 9 } }),
          all: async () => ({ results: opts.linha ? [opts.linha] : [] }),
        };
      },
      first: async () => {
        if (opts.falha) throw new Error("db fora");
        return opts.linha ?? null;
      },
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

describe("tenant-repository", () => {
  it("buscarTenantPadrao e resolverTenantPadraoId com fallback 1", async () => {
    const { db } = dbFalso({ linha: { id: 4, nome: "Padrao" } });
    expect((await buscarTenantPadrao(db))?.id).toBe(4);
    expect(await resolverTenantPadraoId(db)).toBe(4);

    expect(await resolverTenantPadraoId(dbFalso({ linha: null }).db)).toBe(1);
    expect(await resolverTenantPadraoId(dbFalso({ falha: true }).db)).toBe(1);
  });

  it("segredo do coletor vazio -> null sem tocar o banco", async () => {
    const { db, stmts } = dbFalso();
    expect(await buscarTenantPorSegredoEquipamentos(db, "")).toBeNull();
    expect(stmts).toHaveLength(0);
  });

  it("criarTenant devolve o id e liga os binds na ordem", async () => {
    const { db, stmts } = dbFalso();
    const id = await criarTenant(db, {
      nome: "Provedor B",
      asn: "999",
      whatsappNumber: "5511999999999",
      webhookUrl: null,
      medicaoUrl: null,
      accessAtivo: false,
      googlePermitirCadastro: true,
      equipamentosSecret: "seg-b",
      slaHorarioInicio: null,
      slaHorarioFim: null,
      slaDias: null,
      slaFuso: null,
      trialTerminaEm: "2026-12-28T10:00:00.000Z",
      agora: "2026-12-14T10:00:00.000Z",
    });
    expect(id).toBe(9);
    // Regressão (E2E 2026-12-15): colunas × valores × placeholders × binds
    // precisam fechar — um `?` a menos derrubava o INSERT no D1 real.
    const m = stmts[0].sql.match(/INSERT INTO tenants\s*\(([\s\S]*?)\)\s*VALUES \(([\s\S]*?)\)/);
    expect(m).not.toBeNull();
    const colunas = m![1].split(",").filter((s) => s.trim());
    const valores = m![2].split(",").filter((s) => s.trim());
    expect(valores).toHaveLength(colunas.length);
    expect(stmts[0].sql.match(/\?/g)).toHaveLength(stmts[0].binds.length);
    expect(stmts[0].binds).toEqual([
      "Provedor B",
      "999",
      "5511999999999",
      null,
      null,
      0,
      1,
      "seg-b",
      "2026-12-28T10:00:00.000Z",
      null,
      null,
      null,
      null,
      "2026-12-14T10:00:00.000Z",
      "2026-12-14T10:00:00.000Z",
    ]);
  });
});
