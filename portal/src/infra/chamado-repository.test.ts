import { describe, expect, it } from "vitest";
import {
  buscarChamadoPorId,
  buscarChamadoPorTokenHash,
  buscarEquipamentoDoChamado,
  listarChamados,
} from "./chamado-repository";

interface Chamada {
  sql: string;
  binds: unknown[];
}

/** D1 mínimo: registra SQL/binds e responde first/all pelo SQL. */
function dbFalso(opts: {
  linha?: Record<string, unknown> | null;
  linhas?: Record<string, unknown>[];
  total?: number;
}): { db: D1Database; chamadas: Chamada[] } {
  const chamadas: Chamada[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        chamadas.push({ sql, binds });
        return {
          first: async () =>
            sql.trimStart().startsWith("SELECT COUNT(*)")
              ? { n: opts.total ?? 0 }
              : (opts.linha ?? null),
          all: async () => ({ results: opts.linhas ?? [] }),
          run: async () => ({}),
        };
      },
    }),
  } as unknown as D1Database;
  return { db, chamadas };
}

const LINHA = {
  tenant_id: 1,
  id: 7,
  protocolo: "NL-TESTE",
  codigo_contrato: "C-100",
  tecnologia: "fibra",
  plano_download_mbps: 300,
  bairro: "Centro",
  responsavel: null,
  prioridade: "",
  prazo_atendimento_em: null,
  status: "enviado",
  criado_em: "2026-12-14T10:00:00.000Z",
  atualizado_em: "2026-12-14T10:05:00.000Z",
  token_expira_em: "2026-12-16T10:00:00.000Z",
  fotos_count: 2,
};

describe("listarChamados (repositório)", () => {
  it("mapeia linha p/ resumo camelCase e repassa paginação nos binds", async () => {
    const { db, chamadas } = dbFalso({ linha: LINHA, linhas: [LINHA], total: 1 });
    const r = await listarChamados(db, { tenantId: 1,
      agora: "2026-12-14T12:00:00.000Z",
      limite: 10,
      deslocamento: 20,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.total).toBe(1);
    expect(r.chamados).toHaveLength(1);
    expect(r.chamados[0]).toMatchObject({
      id: 7,
      codigoContrato: "C-100",
      prioridade: "normal", // "" no banco vira "normal"
      temFotos: true,
      fotosCount: 2,
    });
    expect(chamadas).toHaveLength(2);
    expect(chamadas[1].binds).toEqual([1, 10, 20]);
  });

  it("tecnologia inválida -> erro sem tocar o banco", async () => {
    const { db, chamadas } = dbFalso({});
    const r = await listarChamados(db, { tenantId: 1,
      tecnologia: "satelite",
      agora: "2026-12-14T12:00:00.000Z",
      limite: 10,
      deslocamento: 0,
    });
    expect(r).toEqual({ ok: false, erro: "Tecnologia deve ser 'fibra' ou 'radio'." });
    expect(chamadas).toHaveLength(0);
  });

  it("status inválido -> erro sem tocar o banco", async () => {
    const { db, chamadas } = dbFalso({});
    const r = await listarChamados(db, { tenantId: 1,
      status: "arquivado",
      agora: "2026-12-14T12:00:00.000Z",
      limite: 10,
      deslocamento: 0,
    });
    expect(r.ok).toBe(false);
    expect(chamadas).toHaveLength(0);
  });

  it("status expirado liga o 'agora' nos binds das duas queries", async () => {
    const agora = "2026-12-14T12:00:00.000Z";
    const { db, chamadas } = dbFalso({ linhas: [], total: 0 });
    const r = await listarChamados(db, { tenantId: 1, status: "expirado", agora, limite: 5, deslocamento: 0 });
    expect(r.ok).toBe(true);
    expect(chamadas[0].binds).toEqual([1, agora]);
    expect(chamadas[1].binds).toEqual([1, agora, 5, 0]);
    expect(chamadas[1].sql).toContain("token_expira_em <=");
  });

  it("ordenacao criticos: pontuação SQL com binds de janela (agora/+4h/+24h) e fechados por último", async () => {
    const agora = "2026-12-14T12:00:00.000Z";
    const { db, chamadas } = dbFalso({ linhas: [], total: 0 });
    const r = await listarChamados(db, { tenantId: 1,
      ordenacao: "criticos",
      agora,
      limite: 5,
      deslocamento: 0,
    });
    expect(r.ok).toBe(true);
    const sql = chamadas[1].sql;
    expect(sql).toContain("THEN -1000");
    expect(sql).toContain("token_expira_em <=");
    expect(sql).toContain("confirmacao_expira_em <=");
    expect(chamadas[1].binds).toEqual([
      1,
      agora,
      agora,
      "2026-12-14T16:00:00.000Z",
      agora,
      "2026-12-15T12:00:00.000Z",
      agora,
      "2026-12-14T16:00:00.000Z",
      agora,
      5,
      0,
    ]);
  });

  it("ordenação inválida -> erro sem tocar o banco", async () => {
    const { db, chamadas } = dbFalso({});
    const r = await listarChamados(db, { tenantId: 1,
      ordenacao: "aleatorio",
      agora: "2026-12-14T12:00:00.000Z",
      limite: 5,
      deslocamento: 0,
    });
    expect(r.ok).toBe(false);
    expect(chamadas).toHaveLength(0);
  });

  it("busca vira dois LIKEs com %termo%", async () => {
    const { db, chamadas } = dbFalso({ linhas: [], total: 0 });
    await listarChamados(db, { tenantId: 1,
      busca: "NL-9",
      agora: "2026-12-14T12:00:00.000Z",
      limite: 5,
      deslocamento: 0,
    });
    expect(chamadas[0].binds).toEqual([1, "%NL-9%", "%NL-9%"]);
  });
});

describe("buscarChamadoPorId / PorTokenHash", () => {
  it("id inexistente -> null", async () => {
    const { db } = dbFalso({ linha: null });
    expect(await buscarChamadoPorId(db, 999, 1)).toBeNull();
  });

  it("token: liga o hash e mapeia o resumo", async () => {
    const { db, chamadas } = dbFalso({ linha: LINHA });
    const r = await buscarChamadoPorTokenHash(db, "hash123");
    expect(r?.protocolo).toBe("NL-TESTE");
    expect(chamadas[0].binds).toEqual(["hash123"]);
    expect(chamadas[0].sql).toContain("token_hash = ?");
  });
});

describe("buscarEquipamentoDoChamado", () => {
  it("prefere o tipo da tecnologia e cai para o primeiro se ausente", async () => {
    const olt = { tipo: "olt", sinal_dbm: -20 };
    const radio = { tipo: "radio", sinal_dbm: -70 };
    const { db } = dbFalso({ linhas: [olt, radio] });
    expect((await buscarEquipamentoDoChamado(db, "C-1", "radio", 1))?.tipo).toBe("radio");
    expect((await buscarEquipamentoDoChamado(db, "C-1", "fibra", 1))?.tipo).toBe("olt");

    const { db: db2 } = dbFalso({ linhas: [olt] });
    expect((await buscarEquipamentoDoChamado(db2, "C-1", "radio", 1))?.tipo).toBe("olt");

    const { db: db3 } = dbFalso({ linhas: [] });
    expect(await buscarEquipamentoDoChamado(db3, "C-1", "fibra", 1)).toBeNull();
  });
});
