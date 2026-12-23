import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  atualizarEquipamentoDoTenant,
  cadastrarEquipamentoProvedor,
  concluirColeta,
  excluirEquipamentoDoTenant,
  solicitarColeta,
} from "./equipamentos";

const IDENT: Identidade = {
  usuarioId: 3,
  tenantId: 1,
  nome: "Ana",
  email: "ana@provedor.ex",
  papel: "atendente",
funcao: "",
grupoId: null,
};

function dbFalso(
  opts: {
    chamado?: Record<string, unknown> | null;
    provedor?: Record<string, unknown> | null;
    pendenteMesma?: Record<string, unknown> | null;
    coletaAtual?: Record<string, unknown> | null;
    insertFalha?: boolean;
    semLinhas?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const first = async (sql: string): Promise<unknown> => {
    if (sql.includes("FROM equipamentos_provedor WHERE id")) return opts.provedor ?? null;
    if (sql.includes("FROM coletas_tecnicas")) {
      return sql.includes("equipamento_provedor_id IS NULL") || sql.includes("equipamento_provedor_id = ?")
        ? (opts.pendenteMesma ?? null)
        : (opts.coletaAtual ?? null);
    }
    return opts.chamado ?? null;
  };
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => {
        const stmt = { sql, binds };
        stmts.push(stmt);
        return {
          ...stmt,
          first: () => first(sql),
          all: async () => ({ results: [] }),
          run: async () => {
            if (opts.insertFalha && sql.includes("INSERT INTO equipamentos_provedor")) {
              throw new Error("UNIQUE");
            }
            return {
              success: true,
              meta: {
                last_row_id: sql.includes("equipamentos_provedor") ? 9 : 77,
                changes: opts.semLinhas ? 0 : 1,
              },
            };
          },
        };
      },
      first: () => first(sql),
      all: async () => ({ results: [] }),
    }),
  } as unknown as D1Database;
  return { db, stmts };
}

const CHAMADO = {
  tenant_id: 1,
  id: 31,
  protocolo: "NL-T",
  codigo_contrato: "C-100",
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
  confirmacao_solicitada_em: null,
  confirmacao_resolvido: null,
  confirmacao_comentario: null,
  confirmacao_em: null,
  confirmacao_expira_em: null,
  finalizacao_motivo: null,
};

describe("cadastrarEquipamentoProvedor", () => {
  const corpoOk = {
    corpoValido: true,
    corpo: { identificacao: "OLT-01", nome: "OLT Central", tipo: "olt", endereco: "10.0.0.5" },
  };

  it("sem identidade 401; identificação obrigatória; sucesso com tenant; duplicado 409", async () => {
    expect(await cadastrarEquipamentoProvedor(dbFalso().db, null, corpoOk)).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(
      await cadastrarEquipamentoProvedor(dbFalso().db, IDENT, {
        corpoValido: true,
        corpo: { nome: "X" },
      }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("identificação") });

    const fake = dbFalso();
    const r = await cadastrarEquipamentoProvedor(fake.db, IDENT, corpoOk);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.equipamento).toMatchObject({ id: 9, identificacao: "OLT-01", tipo: "olt" });
    const ins = fake.stmts.find((s) => s.sql.includes("INSERT INTO equipamentos_provedor"));
    expect(ins?.binds[0]).toBe(1);

    expect(
      await cadastrarEquipamentoProvedor(dbFalso({ insertFalha: true }).db, IDENT, corpoOk),
    ).toMatchObject({ ok: false, status: 409 });
  });
});

describe("solicitarColeta", () => {
  it("chamado inexistente 404; provedor inexistente 404; sucesso pendente", async () => {
    expect(
      await solicitarColeta(dbFalso({ chamado: null }).db, IDENT, 31, {
        corpoValido: true,
        corpo: {},
      }),
    ).toMatchObject({ ok: false, status: 404 });

    expect(
      await solicitarColeta(dbFalso({ chamado: CHAMADO, provedor: null }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { equipamentoProvedorId: 99 },
      }),
    ).toMatchObject({ ok: false, erro: expect.stringContaining("provedor não encontrado") });

    const fake = dbFalso({
      chamado: CHAMADO,
      provedor: { id: 9, tenant_id: 1, identificacao: "OLT-01", nome: "OLT Central", tipo: "olt", endereco: "10.0.0.5", local: null, observacao: null, ativo: 1, criado_em: "2026-12-14", atualizado_em: "2026-12-14" },
    });
    const r = await solicitarColeta(fake.db, IDENT, 31, {
      corpoValido: true,
      corpo: { identificacaoCliente: "SN-12345", equipamentoProvedorId: 9 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(false);
    expect(r.coleta).toMatchObject({ status: "pendente", identificacaoCliente: "SN-12345", equipamentoProvedor: "OLT-01" });
  });

  it("pendente idêntica já existe -> duplicado sem novo INSERT", async () => {
    const fake = dbFalso({
      chamado: CHAMADO,
      pendenteMesma: {
        id: 77,
        tenant_id: 1,
        chamado_id: 31,
        identificacao_cliente: "C-100",
        equipamento_provedor_id: null,
        equipamento_provedor_identificacao: null,
        status: "pendente",
        solicitado_por: "ana@provedor.ex",
        criada_em: "2026-12-14T11:00:00.000Z",
        concluida_em: null,
        erro: null,
        resultado_json: null,
      },
    });
    const r = await solicitarColeta(fake.db, IDENT, 31, { corpoValido: true, corpo: {} });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duplicado).toBe(true);
    expect(fake.stmts.some((s) => s.sql.includes("INSERT INTO coletas_tecnicas"))).toBe(false);
  });
});

describe("concluirColeta (lado do coletor)", () => {
  const pendente = {
    id: 77,
    tenant_id: 1,
    chamado_id: 31,
    identificacao_cliente: "C-100",
    equipamento_provedor_id: null,
    equipamento_provedor_identificacao: null,
    status: "pendente",
    solicitado_por: "ana@provedor.ex",
    criada_em: "2026-12-14T11:00:00.000Z",
    concluida_em: null,
    erro: null,
    resultado_json: null,
  };

  it("já concluída -> 409; sucesso sem resultado-objeto -> 400; sucesso grava resultado", async () => {
    expect(
      await concluirColeta(dbFalso({ coletaAtual: { ...pendente, status: "coletado" } }).db, 1, 77, {
        corpoValido: true,
        corpo: { sucesso: true, resultado: { sinalDbm: -21 } },
      }),
    ).toMatchObject({ ok: false, status: 409 });

    expect(
      await concluirColeta(dbFalso({ coletaAtual: pendente }).db, 1, 77, {
        corpoValido: true,
        corpo: { sucesso: true },
      }),
    ).toMatchObject({ ok: false, status: 400 });

    const fake = dbFalso({ coletaAtual: pendente });
    const r = await concluirColeta(fake.db, 1, 77, {
      corpoValido: true,
      corpo: { sucesso: true, resultado: { sinalDbm: -21 } },
    });
    expect(r).toEqual({ ok: true, id: 77, status: "coletado" });
    const upd = fake.stmts.find((s) => s.sql.includes("UPDATE coletas_tecnicas"));
    expect(upd?.binds[0]).toBe("coletado");
    expect(JSON.parse(String(upd?.binds[1]))).toEqual({ sinalDbm: -21 });
  });
});

describe("equipamentos: editar e excluir", () => {
  it("editar: 401; 400; 404; sucesso", async () => {
    const corpo = { identificacao: "OLT-9", nome: "OLT 9", tipo: "olt" };
    expect(
      await atualizarEquipamentoDoTenant(dbFalso().db, null, 9, { corpoValido: true, corpo }),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      await atualizarEquipamentoDoTenant(dbFalso().db, IDENT, 9, { corpoValido: true, corpo: {} }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await atualizarEquipamentoDoTenant(dbFalso({ semLinhas: true }).db, IDENT, 9, {
        corpoValido: true,
        corpo,
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await atualizarEquipamentoDoTenant(dbFalso().db, IDENT, 9, { corpoValido: true, corpo }),
    ).toMatchObject({ ok: true, equipamento: { id: 9, identificacao: "OLT-9", nome: "OLT 9" } });
  });

  it("excluir: 404; 409 com coletas; sucesso", async () => {
    expect(await excluirEquipamentoDoTenant(dbFalso({ provedor: null }).db, IDENT, 9)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(
      await excluirEquipamentoDoTenant(
        dbFalso({ provedor: { id: 9 }, pendenteMesma: { n: 1 } }).db,
        IDENT,
        9,
      ),
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await excluirEquipamentoDoTenant(dbFalso({ provedor: { id: 9 } }).db, IDENT, 9),
    ).toEqual({ ok: true });
  });
});
