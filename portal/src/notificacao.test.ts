import { describe, expect, it } from "vitest";
import {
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
