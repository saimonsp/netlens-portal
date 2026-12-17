import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env";
import {
  avisarVisitasPrecisando,
  emitirEventoTenant,
  montarPayloadWebhook,
  montarTextoAviso,
  montarTextoRelatorio,
} from "./notificacao";

describe("notificação de novo chamado", () => {
  const aviso = {
    tenantId: 1,
    protocolo: "NL-TESTE1234",
    tecnologia: "fibra",
    codigoDiagnostico: "WIFI-02",
    confianca: "alta",
    criadoEm: "2026-12-13T12:00:00.000Z",
  };

  it("payload do webhook carrega protocolo e diagnóstico", () => {
    expect(montarPayloadWebhook(aviso)).toEqual({
      tipo: "chamado_enviado",
      tenantId: 1,
      protocolo: "NL-TESTE1234",
      tecnologia: "fibra",
      diagnostico: { codigo: "WIFI-02", confianca: "alta" },
      criadoEm: "2026-12-13T12:00:00.000Z",
    });
  });

  it("texto do aviso cita protocolo e código", () => {
    const texto = montarTextoAviso(aviso);
    expect(texto).toContain("NL-TESTE1234");
    expect(texto).toContain("WIFI-02");
  });

  it("relatório soma os dias", () => {
    const texto = montarTextoRelatorio([
      { dia: "2026-12-01", total: 3 },
      { dia: "2026-12-02", total: 4 },
    ]);
    expect(texto).toContain("2026-12-01: 3 chamado(s)");
    expect(texto).toContain("Total: 7");
  });
});

describe("avisarVisitasPrecisando (alerta diário de agenda)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const envFalso = (opts: { webhook?: string; email?: boolean } = {}) =>
    ({
      DB: {
        prepare: () => ({
          bind: () => ({ first: async () => null }),
          first: async () => null,
        }),
      },
      WEBHOOK_URL: opts.webhook ?? "",
      RESEND_API_KEY: opts.email ? "chave-resend" : "",
      ALERTA_EMAIL_FROM: opts.email ? "de@provedor.ex" : "",
      ALERTA_EMAIL_TO: opts.email ? "dono@provedor.ex" : "",
    }) as unknown as Env;

  const itens = [
    {
      protocolo: "NL-AAAA1111",
      codigoContrato: "1001",
      tecnico: "joao@provedor.ex",
      janelaFim: "2026-12-14T17:00:00.000Z",
      motivoPrecisa: "vencida",
    },
    {
      protocolo: "NL-BBBB2222",
      codigoContrato: "1002",
      tecnico: "maria@provedor.ex",
      janelaFim: "2026-12-15T17:00:00.000Z",
      motivoPrecisa: "nao_produtiva",
    },
  ];

  it("com webhook+e-mail: dispara os dois com resumo e itens", async () => {
    const chamadas: { url: string; corpo: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { body?: string }) => {
        chamadas.push({ url, corpo: JSON.parse(init?.body ?? "{}") as Record<string, unknown> });
        return new Response("{}");
      }),
    );
    await avisarVisitasPrecisando(envFalso({ webhook: "https://hook.ex/agenda", email: true }), {
      tenantId: 1,
      itens,
    });
    expect(chamadas).toHaveLength(2);
    expect(chamadas[0].corpo).toMatchObject({
      tipo: "visitas_precisando_reagendar",
      tenantId: 1,
      total: 2,
      vencidas: 1,
      naoProdutivas: 1,
    });
    expect(chamadas[1].corpo.subject).toContain("precisando reagendar");
    expect(String(chamadas[1].corpo.text)).toContain("NL-AAAA1111");
    expect(String(chamadas[1].corpo.text)).toContain("NL-BBBB2222");
  });

  it("sem canais configurados: nenhuma chamada de rede; lista vazia: idem", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await avisarVisitasPrecisando(envFalso(), { tenantId: 1, itens });
    await avisarVisitasPrecisando(envFalso({ webhook: "https://hook.ex/x", email: true }), {
      tenantId: 1,
      itens: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
