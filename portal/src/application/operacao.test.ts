import { describe, expect, it } from "vitest";
import type { Identidade } from "./identidade";
import {
  anexarArquivo,
  criarGrupo,
  criarProblema,
  resolverProblemaMestre,
  vincularProblema,
} from "./operacao";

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
    problema?: Record<string, unknown> | null;
    insertFalha?: boolean;
  } = {},
) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const first = async (sql: string): Promise<unknown> => {
    if (sql.includes("FROM equipamentos_provedor")) return opts.provedor ?? null;
    if (sql.includes("FROM problemas")) return opts.problema ?? null;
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
            if (opts.insertFalha) throw new Error("UNIQUE");
            return {
              success: true,
              meta: {
                last_row_id: sql.includes("grupos_atendimento")
                  ? 5
                  : sql.includes("problemas")
                    ? 41
                    : 66,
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
  codigo_contrato: "C-1",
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
  confirmacao_nota: null,
  finalizacao_motivo: null,
  tipo: "incidente",
  categoria: null,
  subcategoria: null,
  tags: "[]",
  sla_pausado_em: null,
  grupo_id: null,
  problema_id: null,
};

describe("grupos", () => {
  it("401 sem identidade; 400 sem nome; sucesso; duplicado 409", async () => {
    expect(await criarGrupo(dbFalso().db, null, { corpoValido: true, corpo: { nome: "Campo" } })).toMatchObject({
      ok: false,
      status: 401,
    });
    expect(
      await criarGrupo(dbFalso().db, IDENT, { corpoValido: true, corpo: { nome: " " } }),
    ).toMatchObject({ ok: false, status: 400 });
    const ok = await criarGrupo(dbFalso().db, IDENT, {
      corpoValido: true,
      corpo: { nome: "Campo", descricao: "Equipe externa" },
    });
    expect(ok).toEqual({ ok: true, grupo: { id: 5, nome: "Campo", descricao: "Equipe externa" } });
    expect(
      await criarGrupo(dbFalso({ insertFalha: true }).db, IDENT, {
        corpoValido: true,
        corpo: { nome: "Campo" },
      }),
    ).toMatchObject({ ok: false, status: 409 });
  });
});

describe("problema-mestre", () => {
  it("criar/validações; vincular valida chamado e problema; resolver", async () => {
    expect(
      await criarProblema(dbFalso().db, IDENT, { corpoValido: true, corpo: { titulo: "" } }),
    ).toMatchObject({ ok: false, status: 400 });
    const criado = await criarProblema(dbFalso().db, IDENT, {
      corpoValido: true,
      corpo: { titulo: "Rompimento OLT-01" },
    });
    expect(criado.ok).toBe(true);
    if (!criado.ok) return;
    expect(criado.problema).toMatchObject({ id: 41, status: "aberta", chamadosVinculados: 0 });

    expect(
      await vincularProblema(dbFalso({ chamado: null }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { problemaId: 41 },
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await vincularProblema(dbFalso({ chamado: CHAMADO, problema: null }).db, IDENT, 31, {
        corpoValido: true,
        corpo: { problemaId: 41 },
      }),
    ).toMatchObject({ ok: false, status: 404 });

    const ok = await vincularProblema(
      dbFalso({ chamado: CHAMADO, problema: { id: 41, tenant_id: 1, titulo: "Rompimento", descricao: null, status: "aberta", criado_por: "ana@provedor.ex", criado_em: "2026-12-14", resolvido_em: null } }).db,
      IDENT,
      31,
      { corpoValido: true, corpo: { problemaId: 41 } },
    );
    expect(ok).toEqual({ ok: true, chamadoId: 31, problemaId: 41 });

    const resolvido = await resolverProblemaMestre(
      dbFalso({ problema: { id: 41, tenant_id: 1, titulo: "Rompimento", descricao: null, status: "resolvida", criado_por: "ana@provedor.ex", criado_em: "2026-12-14", resolvido_em: "2026-12-14" } }).db,
      IDENT,
      41,
    );
    expect(resolvido).toMatchObject({ ok: false, status: 409 });
  });
});

describe("anexos", () => {
  const fotos = () => {
    const puts: string[] = [];
    const deletes: string[] = [];
    return {
      puts,
      deletes,
      port: {
        put: async (chave: string) => {
          puts.push(chave);
        },
        delete: async (chave: string) => {
          deletes.push(chave);
        },
      },
    };
  };
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0xff, 0xd9]).buffer as ArrayBuffer;

  it("formato não aceito 400; grande demais 413; JPEG ok grava no R2 e no banco", async () => {
    const f1 = fotos();
    expect(
      await anexarArquivo(dbFalso({ chamado: CHAMADO }).db, IDENT, 31, { nome: "x.txt", bytes: new TextEncoder().encode("oi").buffer as ArrayBuffer }, f1.port),
    ).toMatchObject({ ok: false, status: 400 });

    const grande = new ArrayBuffer(5 * 1024 * 1024 + 1);
    expect(
      await anexarArquivo(dbFalso({ chamado: CHAMADO }).db, IDENT, 31, { nome: "x.jpg", bytes: grande }, f1.port),
    ).toMatchObject({ ok: false, status: 413 });

    const f2 = fotos();
    const r = await anexarArquivo(dbFalso({ chamado: CHAMADO }).db, IDENT, 31, { nome: "foto-onu.jpg", bytes: JPEG }, f2.port);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.anexo).toMatchObject({ nome: "foto-onu.jpg", contentType: "image/jpeg" });
    expect(f2.puts[0]).toContain("31/anexo-");
    expect(f2.puts[0]).toContain(".jpg");
  });

  it("falha ao registrar -> apaga o objeto do R2", async () => {
    const f = fotos();
    const r = await anexarArquivo(
      dbFalso({ chamado: CHAMADO, insertFalha: true }).db,
      IDENT,
      31,
      { nome: "foto.jpg", bytes: JPEG },
      f.port,
    );
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(f.deletes).toHaveLength(1);
  });
});
