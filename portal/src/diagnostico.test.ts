import { describe, expect, it } from "vitest";
import {
  diagnosticar,
  type EntradaDiagnostico,
  type TesteMedido,
} from "./diagnostico";

function teste(downloadMbps: number, extra: Partial<TesteMedido> = {}): TesteMedido {
  return {
    downloadMbps,
    uploadMbps: downloadMbps / 2,
    latenciaMs: 10,
    jitterMs: 1,
    foraRede: false,
    ...extra,
  };
}

function entrada(extra: Partial<EntradaDiagnostico> = {}): EntradaDiagnostico {
  return {
    tecnologia: "fibra",
    planoDownloadMbps: 300,
    sintoma: "lenta",
    afetaTodos: true,
    luzVermelhaLos: "nao",
    testes: { cabo: null, wifiLado: null, wifiComodo: null },
    ...extra,
  };
}

describe("FIBRA-01", () => {
  it("fibra com LOS vermelha", () => {
    const d = diagnosticar(entrada({ luzVermelhaLos: "sim" }));
    expect(d.codigo).toBe("FIBRA-01");
    expect(d.causaProvavel).toBe("Sinal da fibra: provedor verificar");
    expect(d.confianca).toBe("alta");
    expect(d.evidencias.join(" ")).toContain("LOS");
  });

  it("tem precedência sobre aparelho único e cabo baixo", () => {
    const d = diagnosticar(
      entrada({
        luzVermelhaLos: "sim",
        sintoma: "um_aparelho",
        afetaTodos: false,
        testes: { cabo: teste(10), wifiLado: null, wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("FIBRA-01");
  });

  it("rádio com luz vermelha não vira FIBRA-01 (cai no fallback de sinal)", () => {
    const d = diagnosticar(
      entrada({ tecnologia: "radio", luzVermelhaLos: "sim" }),
    );
    expect(d.codigo).toBe("RADIO-01");
    expect(d.proximosPassos.join(" ")).toContain("sinal da antena");
  });
});

describe("APAR-01", () => {
  it("sintoma em um aparelho só, sem testes", () => {
    const d = diagnosticar(entrada({ sintoma: "um_aparelho", afetaTodos: null }));
    expect(d.codigo).toBe("APAR-01");
    expect(d.causaProvavel).toBe("Aparelho");
    expect(d.confianca).toBe("baixa");
  });

  it("nem todos afetados + cabo dentro do plano = confiança alta", () => {
    const d = diagnosticar(
      entrada({
        sintoma: "lenta",
        afetaTodos: false,
        testes: { cabo: teste(290), wifiLado: null, wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("APAR-01");
    expect(d.confianca).toBe("alta");
  });

  it("contradição (um aparelho, mas afeta todos) não dispara", () => {
    const d = diagnosticar(entrada({ sintoma: "um_aparelho", afetaTodos: true }));
    expect(d.codigo).toBe("INC-01");
  });
});

describe("ENTR-01", () => {
  it("cabo abaixo de 60% do plano", () => {
    const d = diagnosticar(
      entrada({ testes: { cabo: teste(100), wifiLado: null, wifiComodo: null } }),
    );
    expect(d.codigo).toBe("ENTR-01");
    expect(d.confianca).toBe("alta");
    expect(d.evidencias.join(" ")).toContain("100,0 Mbps");
    expect(d.evidencias.join(" ")).toContain("300,0 Mbps");
  });

  it("exatamente 60% do plano dispara (fronteira inclusiva)", () => {
    const d = diagnosticar(
      entrada({ testes: { cabo: teste(180), wifiLado: null, wifiComodo: null } }),
    );
    expect(d.codigo).toBe("ENTR-01");
    expect(d.confianca).toBe("alta");
  });

  it("cabo ruim vence sintoma de um aparelho só (não mascara o provedor)", () => {
    const d = diagnosticar(
      entrada({
        sintoma: "um_aparelho",
        afetaTodos: false,
        testes: { cabo: teste(80), wifiLado: teste(70), wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("ENTR-01");
  });

  it("sem plano informado não dispara", () => {
    const d = diagnosticar(
      entrada({
        planoDownloadMbps: null,
        testes: { cabo: teste(10), wifiLado: null, wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("INC-01");
    expect(d.evidencias.join(" ")).toContain("plano não informada");
  });

  it("limite configurável muda o resultado", () => {
    const d = diagnosticar(
      entrada({ testes: { cabo: teste(250), wifiLado: null, wifiComodo: null } }),
      { caboMinimoFracaoPlano: 0.9, wifiLadoMinimoFracaoCabo: 0.5, wifiComodoMinimoFracaoWifiLado: 0.4 },
    );
    expect(d.codigo).toBe("ENTR-01");
  });
});

describe("WIFI-01", () => {
  it("Wi-Fi ao lado abaixo de 50% do cabo", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: teste(280), wifiLado: teste(100), wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("WIFI-01");
    expect(d.confianca).toBe("alta");
    expect(d.evidencias.join(" ")).toContain("36%");
  });

  it("exatamente 50% do cabo não dispara", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: teste(280), wifiLado: teste(140), wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("INC-01");
  });
});

describe("WIFI-02", () => {
  it("cômodo abaixo de 40% do ao lado, sem cabo = confiança média", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: null, wifiLado: teste(200), wifiComodo: teste(60) },
      }),
    );
    expect(d.codigo).toBe("WIFI-02");
    expect(d.confianca).toBe("media");
  });

  it("com cabo válido = confiança alta", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: teste(280), wifiLado: teste(200), wifiComodo: teste(60) },
      }),
    );
    expect(d.codigo).toBe("WIFI-02");
    expect(d.confianca).toBe("alta");
  });

  it("exatamente 40% não dispara", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: null, wifiLado: teste(200), wifiComodo: teste(80) },
      }),
    );
    expect(d.codigo).toBe("INC-01");
  });
});

describe("RADIO-01", () => {
  it("rádio sem evidência nas regras vira sinal da antena (confiança média com testes)", () => {
    const d = diagnosticar(
      entrada({
        tecnologia: "radio",
        planoDownloadMbps: 35,
        testes: { cabo: null, wifiLado: teste(12), wifiComodo: teste(8) },
      }),
    );
    expect(d.codigo).toBe("RADIO-01");
    expect(d.causaProvavel).toContain("antena");
    expect(d.confianca).toBe("media");
  });

  it("rádio sem nenhum teste = confiança baixa", () => {
    const d = diagnosticar(entrada({ tecnologia: "radio" }));
    expect(d.codigo).toBe("RADIO-01");
    expect(d.confianca).toBe("baixa");
  });

  it("regra específica de rádio continua vencendo o fallback", () => {
    const d = diagnosticar(
      entrada({
        tecnologia: "radio",
        planoDownloadMbps: 35,
        testes: { cabo: null, wifiLado: teste(25), wifiComodo: teste(7) },
      }),
    );
    expect(d.codigo).toBe("WIFI-02");
  });
});

describe("equipamento (coleta automática)", () => {
  it("fibra sem LOS relatado mas nível óptico baixo na OLT vira FIBRA-01", () => {
    const d = diagnosticar(
      entrada({
        sintoma: "sem_internet",
        equipamento: { nivelOpticoDbm: -28.5, losRemoto: false },
      }),
    );
    expect(d.codigo).toBe("FIBRA-01");
    expect(d.confianca).toBe("alta");
    expect(d.evidencias.join(" ")).toContain("OLT");
  });

  it("rádio com sinal muito fraco confirmado vira RADIO-01 alta", () => {
    const d = diagnosticar(
      entrada({
        tecnologia: "radio",
        planoDownloadMbps: 35,
        testes: { cabo: null, wifiLado: teste(9), wifiComodo: teste(5) },
        equipamento: { sinalRadioDbm: -78 },
      }),
    );
    expect(d.codigo).toBe("RADIO-01");
    expect(d.confianca).toBe("alta");
    expect(d.evidencias.join(" ")).toContain("-78,0 dBm");
  });

  it("rádio com sinal bom descarta a antena e cai em INC-01 com a evidência", () => {
    const d = diagnosticar(
      entrada({
        tecnologia: "radio",
        planoDownloadMbps: 35,
        equipamento: { sinalRadioDbm: -55 },
      }),
    );
    expect(d.codigo).toBe("INC-01");
    expect(d.evidencias.join(" ")).toContain("dentro do esperado");
  });
});

describe("INC-01 e casos-limite", () => {
  it("sem nenhum teste", () => {
    const d = diagnosticar(entrada());
    expect(d.codigo).toBe("INC-01");
    expect(d.causaProvavel).toBe("Inconclusivo");
    expect(d.confianca).toBe("baixa");
    expect(d.evidencias.join(" ")).toContain("Sem teste por cabo");
  });

  it("testes bons, nenhum limiar atingido", () => {
    const d = diagnosticar(
      entrada({
        testes: { cabo: teste(290), wifiLado: teste(200), wifiComodo: teste(150) },
      }),
    );
    expect(d.codigo).toBe("INC-01");
    expect(d.evidencias.join(" ")).toContain("não atingiram");
  });

  it("teste por cabo fora da rede não dispara ENTR-01", () => {
    const d = diagnosticar(
      entrada({
        testes: {
          cabo: teste(10, { foraRede: true }),
          wifiLado: null,
          wifiComodo: null,
        },
      }),
    );
    expect(d.codigo).toBe("INC-01");
    expect(d.evidencias.join(" ")).toContain("fora da rede");
  });

  it("cliente via rádio sempre ganha o passo da antena", () => {
    const d = diagnosticar(
      entrada({
        tecnologia: "radio",
        testes: { cabo: teste(50), wifiLado: null, wifiComodo: null },
      }),
    );
    expect(d.codigo).toBe("ENTR-01");
    expect(d.proximosPassos).toContain(
      "Provedor: conferir o sinal da antena no sistema do provedor.",
    );
  });

  it("nenhum próximo passo sugere reset de fábrica ou mexer no cabo de fibra", () => {
    const cenarios = [
      entrada({ luzVermelhaLos: "sim" }),
      entrada({ sintoma: "um_aparelho", afetaTodos: false }),
      entrada({ testes: { cabo: teste(10), wifiLado: teste(5), wifiComodo: teste(1) } }),
      entrada({ tecnologia: "radio" }),
    ];
    for (const cenario of cenarios) {
      const passos = diagnosticar(cenario).proximosPassos.join(" ").toLowerCase();
      expect(passos).not.toContain("reset");
      expect(passos).not.toContain("fábrica");
      expect(passos).not.toContain("mexer no cabo");
      expect(passos).not.toContain("desconectar");
    }
  });
});
