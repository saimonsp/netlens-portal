import { describe, expect, it } from "vitest";
import type { Diagnostico } from "./diagnostico";
import { montarLinkWhatsApp, montarResumo, type ResumoEntrada } from "./resumo";

const diagnostico: Diagnostico = {
  codigo: "WIFI-02",
  causaProvavel: "Cobertura do Wi-Fi",
  evidencias: ["Wi-Fi ao lado do roteador: 200,0 Mbps"],
  confianca: "media",
  proximosPassos: ["Provedor orientar sobre cobertura"],
};

const entrada: ResumoEntrada = {
  protocolo: "NL-TESTE123",
  tecnologia: "fibra",
  planoDownloadMbps: 300,
  sintoma: "lenta",
  desdeQuando: "hoje",
  horario: "noite",
  afetaTodos: true,
  jaReiniciou: false,
  luzVermelhaLos: "nao",
  testes: [
    {
      tipo: "wifi_lado",
      downloadMbps: 200,
      uploadMbps: 100,
      latenciaMs: 12.5,
      jitterMs: 2,
      foraRede: false,
    },
    {
      tipo: "wifi_comodo",
      downloadMbps: 60,
      uploadMbps: 30,
      latenciaMs: 40,
      jitterMs: 8,
      foraRede: true,
    },
  ],
};

describe("montarResumo", () => {
  it("contém protocolo, sintoma, testes e diagnóstico", () => {
    const resumo = montarResumo(entrada, diagnostico);
    expect(resumo).toContain("NL-TESTE123");
    expect(resumo).toContain("internet lenta");
    expect(resumo).toContain("Wi-Fi ao lado do roteador: download 200,0 Mbps");
    expect(resumo).toContain("fora da rede do provedor");
    expect(resumo).toContain("WIFI-02 — Cobertura do Wi-Fi");
    expect(resumo).toContain("confiança média");
    expect(resumo).toContain("Não substitui a análise do provedor");
  });

  it("sem testes, diz explicitamente que foram pulados", () => {
    const resumo = montarResumo({ ...entrada, testes: [] }, diagnostico);
    expect(resumo).toContain("nenhum realizado (pulados)");
  });
});

describe("montarLinkWhatsApp", () => {
  it("monta wa.me com número só de dígitos e texto codificado", () => {
    const link = montarLinkWhatsApp("+55 (11) 99999-9999", "olá mundo");
    expect(link).toBe("https://wa.me/5511999999999?text=ol%C3%A1%20mundo");
  });

  it("sem número configurado, retorna null", () => {
    expect(montarLinkWhatsApp("", "x")).toBeNull();
    expect(montarLinkWhatsApp(null, "x")).toBeNull();
    expect(montarLinkWhatsApp("123", "x")).toBeNull();
  });
});
