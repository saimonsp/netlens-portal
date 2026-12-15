import { describe, expect, it } from "vitest";
import { analisarChamado, type EntradaAnalise } from "./analise-chamado";

function entrada(parcial: Partial<EntradaAnalise> = {}): EntradaAnalise {
  return {
    chamado: { tecnologia: "fibra", planoDownloadMbps: 300 },
    submissao: {
      sintoma: "lenta",
      afetaTodos: 1,
      jaReiniciou: 1,
      luzVermelhaLos: "nao",
      diagnosticoCodigo: "ENTR-01",
    },
    testes: [],
    equipamento: null,
    ...parcial,
  };
}

describe("analisarChamado", () => {
  it("sem envio: problema info de aguardando e alertas base do RGC", () => {
    const r = analisarChamado(entrada({ submissao: null }));
    expect(r.problemas[0]).toMatchObject({ nivel: "info" });
    expect(r.problemas[0].titulo).toContain("Aguardando");
    expect(r.velocidades).toEqual([]);
    expect(r.alertas[0]).toContain("7 dias corridos");
  });

  it("LOS sim + sinal baixo: alertas de ONU/fibra com evidência remota", () => {
    const r = analisarChamado(
      entrada({
        submissao: {
          sintoma: "sem_internet",
          afetaTodos: 1,
          jaReiniciou: 0,
          luzVermelhaLos: "sim",
          diagnosticoCodigo: "FIBRA-01",
        },
        equipamento: { tipo: "olt", sinalDbm: null, nivelOpticoDbm: -29, losRemoto: true },
      }),
    );
    expect(r.problemas.some((p) => p.titulo.includes("LOS"))).toBe(true);
    expect(r.problemas.some((p) => p.titulo.includes("Sinal óptico baixo"))).toBe(true);
    expect(r.problemas.some((p) => p.titulo.includes("reiniciou"))).toBe(true);
    expect(r.alertas.some((a) => a.includes("ressarcimento"))).toBe(true);
  });

  it("cabo a 33% do plano: faixa abaixo do piso + alerta de escalonamento", () => {
    const r = analisarChamado(
      entrada({
        testes: [{ tipo: "cabo", downloadMbps: 100, uploadMbps: 40, foraRede: false }],
      }),
    );
    expect(r.velocidades[0]).toMatchObject({ pctContratada: 33, faixa: "abaixoPiso" });
    expect(r.problemas.some((p) => p.titulo.includes("só 33% do plano"))).toBe(true);
    expect(r.alertas.some((a) => a.includes("40%"))).toBe(true);
    expect(r.alertas.some((a) => a.includes("aferição oficial"))).toBe(true);
  });

  it("cabo a 90%: acima da meta; sem contratada: faixa semContratada", () => {
    const ok = analisarChamado(
      entrada({ testes: [{ tipo: "cabo", downloadMbps: 270, uploadMbps: 90, foraRede: false }] }),
    );
    expect(ok.velocidades[0].faixa).toBe("acimaMeta");

    const semPlano = analisarChamado(
      entrada({
        chamado: { tecnologia: "fibra", planoDownloadMbps: null },
        testes: [{ tipo: "cabo", downloadMbps: 270, uploadMbps: 90, foraRede: false }],
      }),
    );
    expect(semPlano.velocidades[0]).toMatchObject({ pctContratada: null, faixa: "semContratada" });
  });

  it("só Wi-Fi (sem cabo): evidência fraca + Wi-Fi degradado no cômodo", () => {
    const r = analisarChamado(
      entrada({
        testes: [
          { tipo: "wifi_lado", downloadMbps: 250, uploadMbps: 80, foraRede: false },
          { tipo: "wifi_comodo", downloadMbps: 60, uploadMbps: 20, foraRede: true },
        ],
      }),
    );
    expect(r.problemas.some((p) => p.titulo.includes("Sem teste por cabo"))).toBe(true);
    expect(r.problemas.some((p) => p.titulo.includes("degrada muito no cômodo"))).toBe(true);
    expect(r.problemas.some((p) => p.titulo.includes("fora da rede"))).toBe(true);
    expect(r.alertas.some((a) => a.includes("evidência é fraca"))).toBe(true);
  });
});
