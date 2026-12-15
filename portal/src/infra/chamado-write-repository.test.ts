import { describe, expect, it } from "vitest";
import {
  atualizarAtribuicao,
  atualizarTokenDoChamado,
  buscarParaAtribuicao,
  buscarParaNovoLink,
  chamadoExiste,
  gravarEnvioDoCliente,
  inserirChamado,
  salvarFechamento,
  statusAtualDoChamado,
  type NovoChamadoDados,
} from "./chamado-write-repository";

interface Stmt {
  sql: string;
  binds: unknown[];
  run: () => Promise<unknown>;
  first: () => Promise<unknown>;
}

function dbFalso(opts: {
  linha?: Record<string, unknown> | null;
  run?: () => Promise<unknown>;
  batchFalha?: boolean;
} = {}): { db: D1Database; stmts: Stmt[]; batches: Stmt[][] } {
  const stmts: Stmt[] = [];
  const batches: Stmt[][] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt: Stmt = {
          sql,
          binds,
          run:
            opts.run ??
            (async () => ({ success: true, meta: { last_row_id: 42 } })),
          first: async () => opts.linha ?? null,
        };
        stmts.push(stmt);
        return stmt;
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

const NOVO: NovoChamadoDados = {
  tenantId: 1,
  tipo: "incidente",
  categoria: null,
  subcategoria: null,
  tagsJson: "[]",
  protocolo: "NL-X",
  codigoContrato: "C-1",
  tecnologia: "fibra",
  planoDownloadMbps: 300,
  bairro: null,
  responsavel: null,
  prioridade: "alta",
  prazoAtendimentoEm: "2026-12-14T18:00:00.000Z",
  tokenHash: "hash",
  tokenExpiraEm: "2026-12-16T10:00:00.000Z",
  agora: "2026-12-14T10:00:00.000Z",
};

describe("inserirChamado", () => {
  it("sucesso devolve o id e liga os binds na ordem do INSERT", async () => {
    const { db, stmts } = dbFalso();
    expect(await inserirChamado(db, NOVO)).toBe(42);
    expect(stmts).toHaveLength(1);
    expect(stmts[0].sql).toContain("'aguardando'");
    expect(stmts[0].binds.slice(0, 3)).toEqual(["NL-X", "C-1", "fibra"]);
    expect(stmts[0].binds[8]).toBe("hash");
    expect(stmts[0].binds[12]).toBe(1);
    expect(stmts[0].binds[10]).toBe(NOVO.agora);
    expect(stmts[0].binds[11]).toBe(NOVO.agora);
  });

  it("success=false ou exceção -> null (retry é do chamador)", async () => {
    const { db: db1 } = dbFalso({
      run: async () => ({ success: false, meta: { last_row_id: 0 } }),
    });
    expect(await inserirChamado(db1, NOVO)).toBeNull();

    const { db: db2 } = dbFalso({
      run: async () => {
        throw new Error("UNIQUE");
      },
    });
    expect(await inserirChamado(db2, NOVO)).toBeNull();
  });
});

describe("chamadoExiste / statusAtualDoChamado", () => {
  it("existe conforme a linha retornada", async () => {
    expect(await chamadoExiste(dbFalso({ linha: { id: 3 } }).db, 3, 1)).toBe(true);
    expect(await chamadoExiste(dbFalso({ linha: null }).db, 3, 1)).toBe(false);
  });

  it("status atual ou null", async () => {
    expect(
      await statusAtualDoChamado(dbFalso({ linha: { status: "enviado" } }).db, 3, 1),
    ).toBe("enviado");
    expect(await statusAtualDoChamado(dbFalso({ linha: null }).db, 3, 1)).toBeNull();
  });
});

describe("salvarFechamento", () => {
  const dados = {
    causaReal: "WIFI-01",
    numeroMensagens: 2,
    resumoAjudou: "sim",
    fechadoEm: "2026-12-14T15:00:00.000Z",
  };

  it("sem responsável: batch de 2 (upsert + fechado)", async () => {
    const { db, batches } = dbFalso();
    await salvarFechamento(db, 9, { ...dados, tenantId: 1, finalizacaoMotivo: null, responsavel: null });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
    expect(batches[0][0].sql).toContain("INSERT INTO fechamentos");
    expect(batches[0][0].binds).toEqual([
      9,
      "WIFI-01",
      2,
      "sim",
      dados.fechadoEm,
      1,
    ]);
    expect(batches[0][1].sql).toContain("status = 'fechado'");
  });

  it("com responsável: terceiro statement atualiza responsavel", async () => {
    const { db, batches } = dbFalso();
    await salvarFechamento(db, 9, { ...dados, tenantId: 1, finalizacaoMotivo: null, responsavel: "ana@provedor.ex" });
    expect(batches[0]).toHaveLength(3);
    expect(batches[0][2].sql).toContain("responsavel = ?");
    expect(batches[0][2].binds).toEqual(["ana@provedor.ex", 9, 1]);
  });

  it("falha do batch propaga (handler responde 500)", async () => {
    const { db } = dbFalso({ batchFalha: true });
    await expect(
      salvarFechamento(db, 9, { ...dados, tenantId: 1, finalizacaoMotivo: null, responsavel: null }),
    ).rejects.toThrow("batch falhou");
  });
});

describe("atribuicao e novo link", () => {
  it("buscarParaAtribuicao mapeia snake_case p/ camelCase; null se ausente", async () => {
    const { db } = dbFalso({
      linha: {
        id: 4,
        criado_em: "2026-12-14T10:00:00.000Z",
        responsavel: null,
        prioridade: "alta",
        tipo: "requisicao",
        categoria: "Financeiro",
        subcategoria: null,
        tags: '["boleto"]',
        grupo_id: null,
      },
    });
    expect(await buscarParaAtribuicao(db, 4, 1)).toEqual({
      id: 4,
      criadoEm: "2026-12-14T10:00:00.000Z",
      responsavel: null,
      prioridade: "alta",
      tipo: "requisicao",
      categoria: "Financeiro",
      subcategoria: null,
      tags: ["boleto"],
      grupoId: null,
    });
    expect(await buscarParaAtribuicao(dbFalso({ linha: null }).db, 4, 1)).toBeNull();
  });

  it("atualizarAtribuicao liga responsavel/prioridade/prazo/id", async () => {
    const { db, stmts } = dbFalso();
    await atualizarAtribuicao(db, 4, 1, {
      responsavel: "bob@provedor.ex",
      prioridade: "urgente",
      prazoAtendimentoEm: "2026-12-14T14:00:00.000Z",
      tipo: "incidente",
      categoria: null,
      subcategoria: null,
      tagsJson: "[]",
      grupoId: null,
    });
    expect(stmts[0].binds).toEqual([
      "bob@provedor.ex",
      "urgente",
      "2026-12-14T14:00:00.000Z",
      "incidente",
      null,
      null,
      "[]",
      null,
      4,
      1,
    ]);
  });

  it("novo link: busca protocolo/status e atualiza o token", async () => {
    const { db, stmts } = dbFalso({
      linha: { id: 5, protocolo: "NL-5", status: "aguardando" },
    });
    expect(await buscarParaNovoLink(db, 5, 1)).toMatchObject({
      protocolo: "NL-5",
      status: "aguardando",
    });
    await atualizarTokenDoChamado(db, 5, 1, {
      tokenHash: "h2",
      tokenExpiraEm: "2026-12-16T10:00:00.000Z",
      atualizadoEm: "2026-12-14T10:00:00.000Z",
    });
    const upd = stmts[stmts.length - 1];
    expect(upd.sql).toContain("token_hash = ?");
    expect(upd.binds).toEqual([
      "h2",
      "2026-12-16T10:00:00.000Z",
      "2026-12-14T10:00:00.000Z",
      5,
      1,
    ]);
  });
});

describe("gravarEnvioDoCliente", () => {
  it("batch único: submissão + fotos + testes + enviado, na ordem", async () => {
    const { db, batches } = dbFalso();
    await gravarEnvioDoCliente(
      db,
      {
        tenantId: 1,
        chamadoId: 11,
        sintoma: "lenta",
        desdeQuando: "hoje",
        horario: "manha",
        afetaTodos: 1,
        jaReiniciou: 0,
        luzVermelhaLos: "nao",
        consentimentoVersao: "2026-12-etapa3",
        diagnosticoJson: '{"codigo":"WIFI-01"}',
        agora: "2026-12-14T11:00:00.000Z",
      },
      [
        { tipo: "onu", chave: "11/a.jpg", tamanho: 100 },
        { tipo: "roteador", chave: "11/b.jpg", tamanho: 200 },
      ],
      [
        {
          tipo: "cabo",
          downloadMbps: 290,
          uploadMbps: 95,
          latenciaMs: 5,
          jitterMs: 1,
          foraRede: true,
          asnOrigem: 12345,
        },
      ],
    );
    expect(batches).toHaveLength(1);
    const lista = batches[0];
    expect(lista).toHaveLength(5);
    expect(lista[0].sql).toContain("INSERT INTO submissoes");
    expect(lista[0].binds).toContain('{"codigo":"WIFI-01"}');
    expect(lista[1].sql).toContain("INSERT INTO fotos");
    expect(lista[2].binds).toEqual([
      11,
      "roteador",
      "11/b.jpg",
      200,
      "2026-12-14T11:00:00.000Z",
      1,
    ]);
    expect(lista[3].sql).toContain("INSERT INTO resultados_testes");
    expect(lista[3].binds[6]).toBe(1); // foraRede -> 1
    expect(lista[4].sql).toContain("status = 'enviado'");
  });

  it("falha do batch propaga (handler limpa o R2 e responde 500)", async () => {
    const { db } = dbFalso({ batchFalha: true });
    await expect(
      gravarEnvioDoCliente(
        db,
        {
          tenantId: 1,
          chamadoId: 11,
          sintoma: "lenta",
          desdeQuando: "hoje",
          horario: "manha",
          afetaTodos: null,
          jaReiniciou: null,
          luzVermelhaLos: "nao_sei",
          consentimentoVersao: "v",
          diagnosticoJson: "{}",
          agora: "2026-12-14T11:00:00.000Z",
        },
        [],
        [],
      ),
    ).rejects.toThrow("batch falhou");
  });
});
