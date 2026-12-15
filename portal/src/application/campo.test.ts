import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  contextoDoContrato,
  decidirRegistroDeCampo,
  listarPendentesDeCampo,
  receberFotoCampo,
  registrarCampo,
  type FotosPort,
} from "./campo";

const IDENT: Identidade = {
  usuarioId: 3,
  tenantId: 1,
  nome: "Técnico",
  email: "tecnico@provedor.ex",
  papel: "atendente",
funcao: "",
grupoId: null,
};

function dbFalso(
  opts: {
    existente?: Record<string, unknown> | null;
    atual?: Record<string, unknown> | null;
    lista?: Record<string, unknown>[];
    insertFalha?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  let inserts = 0;
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: async () =>
            sql.includes("client_uuid = ?") ? (opts.existente ?? null) : (opts.atual ?? null),
          all: async () => ({ results: opts.lista ?? [] }),
          run: async () => {
            if (sql.includes("INSERT INTO registros_campo")) {
              inserts++;
              if (opts.insertFalha) throw new Error("UNIQUE");
              return { success: true, meta: { last_row_id: 31 } };
            }
            return { success: true, meta: { last_row_id: 0 } };
          },
        };
      },
      first: async () => opts.atual ?? null,
      all: async () => ({ results: opts.lista ?? [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts, inserts: () => inserts };
}

const CORPO_OK = {
  corpoValido: true,
  corpo: {
    clientUuid: "abc-1234-def",
    codigoContrato: "C-100",
    tipo: "medicao",
    leitura: "-18 dBm",
    observacao: "Sinal ok na caixa",
  },
};

describe("registrarCampo (application)", () => {
  it("sem identidade 401; uuid/contrato inválidos 400 (sem insert)", async () => {
    const { db, inserts } = dbFalso();
    expect(await registrarCampo(db, null, CORPO_OK)).toMatchObject({ ok: false, status: 401 });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...CORPO_OK.corpo, clientUuid: "curto" },
      }),
    ).toMatchObject({ ok: false, erro: "clientUuid inválido." });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...CORPO_OK.corpo, codigoContrato: "com espaço" },
      }),
    ).toMatchObject({ ok: false, erro: "Código do contrato inválido." });
    expect(inserts()).toBe(0);
  });

  it("sucesso: insere pendente com tenant da identidade", async () => {
    const { db, stmts } = dbFalso();
    const r = await registrarCampo(db, IDENT, CORPO_OK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(false);
    expect(r.registro).toMatchObject({
      id: 31,
      status: "pendente",
      codigoContrato: "C-100",
      tipo: "medicao",
      leitura: "-18 dBm",
    });
    const ins = stmts.find((s) => s.sql.includes("INSERT INTO registros_campo"));
    expect(ins?.binds[0]).toBe(1);
    expect(ins?.binds[1]).toBe("abc-1234-def");
  });

  it("idempotência: UUID já sincronizado devolve duplicado sem inserir", async () => {
    const existente = {
      id: 31,
      tenant_id: 1,
      client_uuid: "abc-1234-def",
      codigo_contrato: "C-100",
      tipo: "medicao",
      leitura: "-18 dBm",
      observacao: null,
      status: "aprovado",
      criado_em: "2026-12-14T10:00:00.000Z",
      decidido_em: null,
      decidido_por: null,
    };
    const { db, inserts } = dbFalso({ existente });
    const r = await registrarCampo(db, IDENT, CORPO_OK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(true);
    expect(r.registro.status).toBe("aprovado");
    expect(inserts()).toBe(0);
  });
});

describe("aprovação de campo", () => {
  const pendente = {
    id: 31,
    tenant_id: 1,
    client_uuid: "abc-1234-def",
    codigo_contrato: "C-100",
    tipo: "visita",
    leitura: null,
    observacao: null,
    status: "pendente",
    criado_em: "2026-12-14T10:00:00.000Z",
    decidido_em: null,
    decidido_por: null,
  };

  it("listar pendentes exige identidade e mapeia o resumo", async () => {
    expect(await listarPendentesDeCampo(dbFalso().db, null)).toMatchObject({
      ok: false,
      status: 401,
    });
    const r = await listarPendentesDeCampo(dbFalso({ lista: [pendente] }).db, IDENT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.registros[0]).toMatchObject({ id: 31, clientUuid: "abc-1234-def", status: "pendente" });
  });

  it("decidir: 404 inexistente (outro tenant cai aqui), 409 já decidido, aprovar grava quem decidiu", async () => {
    expect(
      await decidirRegistroDeCampo(dbFalso({ atual: null }).db, IDENT, 31, "aprovar"),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await decidirRegistroDeCampo(
        dbFalso({ atual: { ...pendente, status: "aprovado" } }).db,
        IDENT,
        31,
        "rejeitar",
      ),
    ).toMatchObject({ ok: false, status: 409 });

    const fake = dbFalso({ atual: pendente });
    const r = await decidirRegistroDeCampo(fake.db, IDENT, 31, "aprovar");
    expect(r).toEqual({ ok: true, id: 31, status: "aprovado" });
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE registros_campo"));
    expect(upd?.binds).toEqual(["aprovado", "tecnico@provedor.ex", expect.any(String), 31, 1]);
  });

  it("aprovar não produtiva cancela a visita vinculada; realizada conclui", async () => {
    const base = { ...pendente, visita_id: 55, chamado_id: 9 };
    const fake1 = dbFalso({ atual: { ...base, resultado: "nao_produtiva" } });
    await decidirRegistroDeCampo(fake1.db, IDENT, 31, "aprovar");
    const updVisita1 = fake1.stmts.find((s) => s.sql.includes("UPDATE visitas_tecnicas"));
    expect(updVisita1?.binds).toEqual(["cancelada", expect.any(String), 55, 1]);

    const fake2 = dbFalso({ atual: { ...base, resultado: "realizada" } });
    await decidirRegistroDeCampo(fake2.db, IDENT, 31, "aprovar");
    const updVisita2 = fake2.stmts.find((s) => s.sql.includes("UPDATE visitas_tecnicas"));
    expect(updVisita2?.binds).toEqual(["concluida", expect.any(String), 55, 1]);
  });
});

describe("atendimento guiado (Fase 1)", () => {
  const base = { ...CORPO_OK.corpo, tipo: "visita", leitura: null, observacao: null };

  it("não produtiva exige motivo válido; motivo fora dela é 400", async () => {
    const { db, inserts } = dbFalso();
    expect(
      await registrarCampo(db, IDENT, { corpoValido: true, corpo: { ...base, resultado: "nao_produtiva" } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("motivo") });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...base, resultado: "nao_produtiva", motivoNaoProdutiva: "inventado" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await registrarCampo(db, IDENT, {
        corpoValido: true,
        corpo: { ...base, resultado: "realizada", motivoNaoProdutiva: "cliente_ausente" },
      }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("só vale") });
    expect(inserts()).toBe(0);
  });

  it("valida sinal dBm, LOS e velocidades; grava resultado/motivo nos binds", async () => {
    const { db, inserts } = dbFalso();
    expect(
      await registrarCampo(db, IDENT, { corpoValido: true, corpo: { ...base, sinalAntesDbm: 99 } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("Sinal antes") });
    expect(
      await registrarCampo(db, IDENT, { corpoValido: true, corpo: { ...base, losAceso: "talvez" } }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("LOS") });

    const fake = dbFalso();
    const r = await registrarCampo(fake.db, IDENT, {
      corpoValido: true,
      corpo: {
        ...base,
        resultado: "nao_produtiva",
        motivoNaoProdutiva: "cliente_ausente",
        sinalAntesDbm: -25.34,
        clientePresente: false,
      },
    });
    expect(r.ok).toBe(true);
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO registros_campo"));
    // ordem: tenant, uuid, contrato, tipo, leitura, obs, agora, chamado, visita, resultado, motivo, ...
    expect(ins?.binds.slice(9, 11)).toEqual(["nao_produtiva", "cliente_ausente"]);
    expect(ins?.sql.match(/\?/g)).toHaveLength(ins?.binds.length ?? -1);
    expect(inserts()).toBe(0);
  });

  it("contexto: 401 sem identidade; 400 contrato inválido; ok com listas vazias", async () => {
    expect(await contextoDoContrato(dbFalso().db, null, "C-100")).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await contextoDoContrato(dbFalso().db, IDENT, "com espaço")).toMatchObject({
      ok: false,
      status: 400,
    });
    const r = await contextoDoContrato(dbFalso().db, IDENT, "C-100");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.contexto.chamados).toEqual([]);
      expect(r.contexto.visitas).toEqual([]);
      expect(r.contexto.ultimaColeta).toBeNull();
    }
  });
});

describe("foto do equipamento (Fase 2)", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]).buffer;
  const registroExistente = { id: 31, client_uuid: "abc-1234-def", tenant_id: 1 };

  function photosFalso() {
    const puts: { chave: string; bytes: ArrayBuffer }[] = [];
    const photos: FotosPort = {
      put: async (chave, valor) => {
        puts.push({ chave, bytes: valor as ArrayBuffer });
        return {};
      },
      get: async () => null,
    };
    return { photos, puts };
  }

  it("401/400 uuid, 400 não-JPEG, 400 grande, 404 registro não sincronizado", async () => {
    const { photos } = photosFalso();
    const { db } = dbFalso({ existente: registroExistente });
    expect(await receberFotoCampo(db, photos, null, { clientUuid: "abc-1234-def", bytes: JPEG })).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(await receberFotoCampo(db, photos, IDENT, { clientUuid: "curto", bytes: JPEG })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(
      await receberFotoCampo(db, photos, IDENT, {
        clientUuid: "abc-1234-def",
        bytes: new TextEncoder().encode("não é jpeg").buffer as ArrayBuffer,
      }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("JPEG") });
    const grande = new ArrayBuffer(1_048_577);
    expect(
      await receberFotoCampo(db, photos, IDENT, { clientUuid: "abc-1234-def", bytes: grande }),
    ).toMatchObject({ ok: false, status: 400, erro: expect.stringContaining("muito grande") });
    expect(
      await receberFotoCampo(dbFalso({ existente: null }).db, photos, IDENT, {
        clientUuid: "abc-1234-def",
        bytes: JPEG,
      }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("ok: guarda no R2 com chave por tenant/uuid e liga ao registro", async () => {
    const { photos, puts } = photosFalso();
    const fake = dbFalso({ existente: registroExistente });
    const r = await receberFotoCampo(fake.db, photos, IDENT, {
      clientUuid: "abc-1234-def",
      bytes: JPEG,
    });
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(1);
    expect(puts[0].chave).toBe("campo/1/abc-1234-def.jpg");
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE registros_campo SET foto_r2_key"));
    expect(upd?.binds).toEqual(["campo/1/abc-1234-def.jpg", 1, "abc-1234-def"]);
  });
});
