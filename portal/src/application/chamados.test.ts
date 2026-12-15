import { describe, expect, it } from "vitest";
import { atribuirChamado } from "./atribuir-chamado";
import { criarChamado } from "./criar-chamado";
import { fecharChamado } from "./fechar-chamado";
import { gerarNovoLink } from "./gerar-novo-link";

interface Stmt {
  sql: string;
  binds: unknown[];
  run: () => Promise<unknown>;
  first: () => Promise<unknown>;
}

function dbFalso(opts: {
  linha?: Record<string, unknown> | null;
  insertOk?: boolean;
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
          run: async () =>
            opts.insertOk === false
              ? { success: false, meta: { last_row_id: 0 } }
              : { success: true, meta: { last_row_id: 42 } },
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

const semResolver = async () => null;

describe("criarChamado (application)", () => {
  it("contrato/tecnologia/plano/bairro/prioridade inválidos -> 400", async () => {
    const { db, stmts } = dbFalso();
    const base = { codigoContrato: "C-1", tecnologia: "fibra" };
    expect(await criarChamado(db, { ...base, codigoContrato: "com espaço" }, semResolver, 1)).toMatchObject({
      ok: false,
      status: 400,
      erro: expect.stringContaining("Código do contrato inválido"),
    });
    expect(await criarChamado(db, { ...base, tecnologia: "satelite" }, semResolver, 1)).toMatchObject({
      ok: false,
      erro: "Tecnologia deve ser 'fibra' ou 'radio'.",
    });
    expect(await criarChamado(db, { ...base, planoDownloadMbps: 0 }, semResolver, 1)).toMatchObject({
      ok: false,
      erro: expect.stringContaining("Velocidade do plano"),
    });
    expect(await criarChamado(db, { ...base, planoDownloadMbps: 1.5 }, semResolver, 1)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await criarChamado(db, { ...base, bairro: 42 }, semResolver, 1)).toMatchObject({
      ok: false,
      erro: "Bairro inválido.",
    });
    expect(await criarChamado(db, { ...base, prioridade: "maxima" }, semResolver, 1)).toMatchObject({
      ok: false,
      erro: "Prioridade deve ser baixa, normal, alta ou urgente.",
    });
    expect(stmts).toHaveLength(0);
  });

  it("sucesso: responsável informado não consulta a identidade", async () => {
    const { db } = dbFalso();
    let consultou = false;
    const r = await criarChamado(
      db,
      { codigoContrato: "C-1", tecnologia: "radio", responsavel: "ana@provedor.ex", prioridade: "alta" },
      async () => {
        consultou = true;
        return "outro@provedor.ex";
      },
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.id).toBe(42);
    expect(r.responsavel).toBe("ana@provedor.ex");
    expect(r.token.length).toBeGreaterThan(20);
    expect(r.prazoAtendimentoEm).not.toBe(r.criadoEm);
    expect(consultou).toBe(false);
  });

  it("sucesso: sem responsável, usa o e-mail resolvido", async () => {
    const { db } = dbFalso();
    const r = await criarChamado(
      db,
      { codigoContrato: "C-1", tecnologia: "fibra" },
      async () => "logado@provedor.ex",
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.responsavel).toBe("logado@provedor.ex");
    expect(r.prioridade).toBe("normal");
  });

  it("insert sempre falhando -> 500 após as tentativas", async () => {
    const { db, stmts } = dbFalso({ insertOk: false });
    const r = await criarChamado(db, { codigoContrato: "C-1", tecnologia: "fibra" }, semResolver, 1);
    expect(r).toMatchObject({ ok: false, status: 500 });
    // 1 SELECT de duplicidade + 5 tentativas de INSERT
    expect(stmts).toHaveLength(6);
  });
});

describe("fecharChamado (application)", () => {
  const corpoOk = { causaReal: "WIFI-01", numeroMensagens: 1, resumoAjudou: "sim" };

  it("inexistente -> 404 mesmo com corpo inválido (ordem histórica)", async () => {
    const { db } = dbFalso({ linha: null });
    const r = await fecharChamado(db, 9, { corpoValido: false }, semResolver, 1);
    expect(r).toMatchObject({ ok: false, status: 404 });
  });

  it("corpo inválido com chamado existente -> 400", async () => {
    const { db } = dbFalso({ linha: { id: 9, confirmacao_resolvido: 1 } });
    const r = await fecharChamado(db, 9, { corpoValido: false }, semResolver, 1);
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      erro: "Corpo inválido: esperado JSON.",
    });
  });

  it("causa inválida -> 400 sem gravar", async () => {
    const { db, batches } = dbFalso({ linha: { id: 9, confirmacao_resolvido: 1 } });
    const r = await fecharChamado(
      db,
      9,
      { corpoValido: true, corpo: { ...corpoOk, causaReal: "XXX" } },
      semResolver,
      1,
    );
    expect(r).toMatchObject({ ok: false, erro: "Causa real inválida." });
    expect(batches).toHaveLength(0);
  });

  it("sucesso: batch com responsável de quem fechou; falha -> 500", async () => {
    const { db, batches } = dbFalso({ linha: { id: 9, confirmacao_resolvido: 1 } });
    const r = await fecharChamado(
      db,
      9,
      { corpoValido: true, corpo: corpoOk },
      async () => "fechou@provedor.ex",
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({ causaReal: "WIFI-01", numeroMensagens: 1 });
    expect(batches[0]).toHaveLength(3);

    const { db: db2 } = dbFalso({ linha: { id: 9, confirmacao_resolvido: 1 }, batchFalha: true });
    const r2 = await fecharChamado(db2, 9, { corpoValido: true, corpo: corpoOk }, semResolver, 1);
    expect(r2).toMatchObject({ ok: false, status: 500 });
  });
});

describe("atribuirChamado (application)", () => {
  const atual = {
    id: 4,
    criado_em: "2026-12-14T10:00:00.000Z",
    responsavel: "ana@provedor.ex",
    prioridade: "normal",
  };

  it("404 antes do corpo; corpo inválido com existente -> 400", async () => {
    expect(
      await atribuirChamado(dbFalso({ linha: null }).db, 4, { corpoValido: false }, 1),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await atribuirChamado(dbFalso({ linha: atual }).db, 4, { corpoValido: false }, 1),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("sem responsável nem prioridade -> 400", async () => {
    const { db } = dbFalso({ linha: atual });
    const r = await atribuirChamado(db, 4, { corpoValido: true, corpo: {} }, 1);
    expect(r).toMatchObject({ ok: false, erro: "Informe o responsável ou a prioridade." });
  });

  it("sucesso: só prioridade mantém responsável e recalcula o prazo da criação", async () => {
    const { db, stmts } = dbFalso({ linha: atual });
    const r = await atribuirChamado(
      db,
      4,
      {
        corpoValido: true,
        corpo: { prioridade: "urgente" },
      },
      1,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.responsavel).toBe("ana@provedor.ex");
    expect(r.prazoAtendimentoEm).toBe("2026-12-14T14:00:00.000Z"); // urgente = +4h da criação
    expect(stmts[stmts.length - 1].binds).toEqual([
      "ana@provedor.ex",
      "urgente",
      "2026-12-14T14:00:00.000Z",
      "incidente",
      undefined,
      undefined,
      "[]",
      null,
      4,
      1,
    ]);
  });
});

describe("gerarNovoLink (application)", () => {
  it("404 inexistente; 409 se já enviado", async () => {
    expect(await gerarNovoLink(dbFalso({ linha: null }).db, 5, 1)).toMatchObject({
      ok: false,
      status: 404,
    });
    const { db } = dbFalso({
      linha: { id: 5, protocolo: "NL-5", status: "enviado" },
    });
    expect(await gerarNovoLink(db, 5, 1)).toMatchObject({ ok: false, status: 409 });
  });

  it("sucesso em aguardando: devolve token novo e expiração ~48h", async () => {
    const { db, stmts } = dbFalso({
      linha: { id: 5, protocolo: "NL-5", status: "aguardando" },
    });
    const antes = Date.now();
    const r = await gerarNovoLink(db, 5, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.protocolo).toBe("NL-5");
    expect(r.token.length).toBeGreaterThan(20);
    const exp = new Date(r.tokenExpiraEm).getTime();
    expect(exp).toBeGreaterThan(antes + 47 * 3600_000);
    expect(exp).toBeLessThan(antes + 49 * 3600_000);
    expect(stmts[stmts.length - 1].sql).toContain("token_hash = ?");
  });
});
