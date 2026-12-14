import { describe, expect, it } from "vitest";
import { LIMITES_PADRAO } from "../diagnostico";
import {
  enviarSubmissao,
  type AvisoNovoChamado,
  type ChamadoDoLink,
  type PortasEnvio,
} from "./enviar-submissao";

const CHAMADO: ChamadoDoLink = {
  tenantId: 1,
  id: 11,
  protocolo: "NL-TESTE",
  tecnologia: "fibra",
  planoDownloadMbps: 200,
  status: "aguardando",
  codigoContrato: "C-1",
};

const DADOS_OK = {
  consentimentoAceito: true,
  consentimentoVersao: "2026-12-etapa3",
  sintoma: "lenta",
  desdeQuando: "hoje",
  horario: "manha",
  afetaTodos: "sim",
  jaReiniciou: "sim",
  luzVermelhaLos: "nao",
};

function formCom(dados: unknown, extras?: (f: FormData) => void): FormData {
  const f = new FormData();
  if (dados !== undefined) f.append("dados", JSON.stringify(dados));
  extras?.(f);
  return f;
}

function portasFalsas(opts: { status?: string | null; batchFalha?: boolean } = {}) {
  const batches: unknown[][] = [];
  const puts: { chave: string }[] = [];
  const deletes: string[] = [];
  const avisos: AvisoNovoChamado[] = [];
  const stmt = (sql: string, binds: unknown[]) => ({ sql, binds });
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => ({
        ...stmt(sql, binds),
        first: async () =>
          opts.status === null ? null : { status: opts.status ?? "aguardando" },
        all: async () => ({ results: [] }),
        run: async () => ({ success: true, meta: { last_row_id: 1 } }),
      }),
    }),
    batch: async (lista: unknown[]) => {
      batches.push(lista);
      if (opts.batchFalha) throw new Error("batch falhou");
      return [];
    },
  } as unknown as D1Database;
  const portas: PortasEnvio = {
    db,
    photos: {
      put: async (chave: string) => {
        puts.push({ chave });
      },
      delete: async (chave: string) => {
        deletes.push(chave);
      },
    } as unknown as R2Bucket,
    limites: LIMITES_PADRAO,
    notificar: async (aviso) => {
      avisos.push(aviso);
    },
  };
  return { portas, batches, puts, deletes, avisos };
}

describe("enviarSubmissao (application)", () => {
  it("sem campo dados -> 400 ausentes", async () => {
    const { portas } = portasFalsas();
    const r = await enviarSubmissao(portas, { chamado: CHAMADO, form: new FormData() });
    expect(r).toMatchObject({ ok: false, status: 400, erro: "Dados do formulário ausentes." });
  });

  it("consentimento não aceito -> 400 e nada é gravado", async () => {
    const { portas, batches, puts } = portasFalsas();
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom({ ...DADOS_OK, consentimentoAceito: false }),
    });
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      erro: "É preciso aceitar o consentimento para enviar.",
    });
    expect(batches).toHaveLength(0);
    expect(puts).toHaveLength(0);
  });

  it("sintoma inválido e testes JSON quebrado -> 400", async () => {
    const { portas } = portasFalsas();
    const r1 = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom({ ...DADOS_OK, sintoma: "explodiu" }),
    });
    expect(r1).toMatchObject({ ok: false, erro: "Sintoma inválido." });

    const r2 = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK, (f) => f.append("testes", "{quebrado")),
    });
    expect(r2).toMatchObject({ ok: false, erro: "Testes inválidos." });
  });

  it("foto não-JPEG -> 400", async () => {
    const { portas } = portasFalsas();
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK, (f) =>
        f.append("fotoOnu", new File(["nao-e-jpeg"], "f.jpg", { type: "image/jpeg" })),
      ),
    });
    expect(r).toMatchObject({
      ok: false,
      erro: "Foto inválida: esperado JPEG reduzido pelo navegador.",
    });
  });

  it("já enviado (status != aguardando) -> 409 sem guardar foto nem gravar", async () => {
    const { portas, batches, puts } = portasFalsas({ status: "enviado" });
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK),
    });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(batches).toHaveLength(0);
    expect(puts).toHaveLength(0);
  });

  it("sucesso sem fotos: batch submissão+status, aviso ao provedor, diagnóstico presente", async () => {
    const { portas, batches, avisos } = portasFalsas();
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.status).toBe("enviado");
    expect(r.diagnostico.codigo).toBeTruthy();
    expect(r.resumoTexto).toContain("NL-TESTE");
    expect(r.whatsappUrl).toBeNull();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2); // submissão + UPDATE enviado
    expect(avisos).toHaveLength(1);
    expect(avisos[0].protocolo).toBe("NL-TESTE");
  });

  it("sucesso com foto JPEG: put no R2 com chave do chamado e linha no batch", async () => {
    const { portas, batches, puts } = portasFalsas();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]);
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK, (f) =>
        f.append("fotoOnu", new File([jpeg], "onu.jpg", { type: "image/jpeg" })),
      ),
    });
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(1);
    expect(puts[0].chave).toMatch(/^11\/.+\.jpg$/);
    expect(batches[0]).toHaveLength(3); // submissão + foto + UPDATE
  });

  it("falha no batch após foto guardada -> 500 e delete da chave no R2", async () => {
    const { portas, deletes, puts } = portasFalsas({ batchFalha: true });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]);
    const r = await enviarSubmissao(portas, {
      chamado: CHAMADO,
      form: formCom(DADOS_OK, (f) =>
        f.append("fotoOnu", new File([jpeg], "onu.jpg", { type: "image/jpeg" })),
      ),
    });
    expect(r).toMatchObject({
      ok: false,
      status: 500,
      erro: "Não foi possível registrar o envio. Tente novamente.",
    });
    expect(puts).toHaveLength(1);
    expect(deletes).toEqual([puts[0].chave]);
  });
});
