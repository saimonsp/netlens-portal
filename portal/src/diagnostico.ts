/**
 * Regras de diagnóstico da triagem (Etapa 4).
 *
 * Funções puras: mesma entrada -> mesma saída, sem rede, banco ou relógio.
 * Os limites ficam em `LimitesDiagnostico` (configuração) e são valores
 * iniciais, ainda não calibrados. Sem IA: cada código sai de uma regra
 * explícita abaixo. "Inconclusivo" (INC-01) é uma resposta válida.
 *
 * Nunca sugerir reset de fábrica nem mexer no cabo de fibra.
 */

export type CodigoDiagnostico =
  | "FIBRA-01"
  | "APAR-01"
  | "ENTR-01"
  | "WIFI-01"
  | "WIFI-02"
  | "RADIO-01"
  | "INC-01";

export type Confianca = "alta" | "media" | "baixa";

export interface LimitesDiagnostico {
  /** Cabo no máximo nesta fração do plano dispara ENTR-01 (fronteira inclusiva). */
  caboMinimoFracaoPlano: number;
  /** Wi-Fi ao lado abaixo desta fração do cabo dispara WIFI-01. */
  wifiLadoMinimoFracaoCabo: number;
  /** Cômodo abaixo desta fração do teste ao lado dispara WIFI-02. */
  wifiComodoMinimoFracaoWifiLado: number;
}

/** Limites iniciais do piloto — ainda não calibrados com dados reais. */
export const LIMITES_PADRAO: LimitesDiagnostico = {
  caboMinimoFracaoPlano: 0.6,
  wifiLadoMinimoFracaoCabo: 0.5,
  wifiComodoMinimoFracaoWifiLado: 0.4,
};

export interface TesteMedido {
  downloadMbps: number;
  uploadMbps: number;
  latenciaMs: number;
  jitterMs: number;
  /** true se o teste foi feito fora da rede do provedor (ASN diferente). */
  foraRede: boolean;
}

export interface EntradaDiagnostico {
  tecnologia: "fibra" | "radio";
  planoDownloadMbps: number | null;
  sintoma: string;
  /** true = afeta todos; false = nem todos; null = não informado/não sei. */
  afetaTodos: boolean | null;
  /** "sim" | "nao" | "nao_sei" */
  luzVermelhaLos: string;
  testes: {
    cabo: TesteMedido | null;
    wifiLado: TesteMedido | null;
    wifiComodo: TesteMedido | null;
  };
  /** Coleta automática do provedor (snapshot de equipamento), quando houver. */
  equipamento?: {
    sinalRadioDbm?: number | null;
    nivelOpticoDbm?: number | null;
    losRemoto?: boolean | null;
  } | null;
}

export interface Diagnostico {
  codigo: CodigoDiagnostico;
  causaProvavel: string;
  evidencias: string[];
  confianca: Confianca;
  proximosPassos: string[];
}

const PASSO_ANTENA_RADIO =
  "Provedor: conferir o sinal da antena no sistema do provedor.";

/** Formata número no padrão pt-BR (1 casa decimal), de forma determinística. */
export function formatarNumero(valor: number): string {
  return valor.toFixed(1).replace(".", ",");
}

function valido(teste: TesteMedido | null): teste is TesteMedido {
  return teste !== null && !teste.foraRede;
}

function finalizar(
  entrada: EntradaDiagnostico,
  diagnostico: Diagnostico,
): Diagnostico {
  if (entrada.tecnologia === "radio") {
    return {
      ...diagnostico,
      proximosPassos: [...diagnostico.proximosPassos, PASSO_ANTENA_RADIO],
    };
  }
  return diagnostico;
}

export function diagnosticar(
  entrada: EntradaDiagnostico,
  limites: LimitesDiagnostico = LIMITES_PADRAO,
): Diagnostico {
  const { cabo, wifiLado, wifiComodo } = entrada.testes;
  const caboValido = valido(cabo) ? cabo : null;
  const ladoValido = valido(wifiLado) ? wifiLado : null;
  const comodoValido = valido(wifiComodo) ? wifiComodo : null;
  const plano = entrada.planoDownloadMbps;

  const foraRedeEvidencias: string[] = [];
  if (cabo?.foraRede) foraRedeEvidencias.push("teste por cabo fora da rede do provedor");
  if (wifiLado?.foraRede) foraRedeEvidencias.push("teste ao lado do roteador fora da rede do provedor");
  if (wifiComodo?.foraRede) foraRedeEvidencias.push("teste no cômodo fora da rede do provedor");

  // FIBRA-01 — Fibra e LOS (relatada pelo cliente ou vista na OLT):
  // sinal da fibra, provedor verificar.
  const equip = entrada.equipamento ?? null;
  const nivelOpticoBaixo =
    equip?.nivelOpticoDbm !== null &&
    equip?.nivelOpticoDbm !== undefined &&
    equip.nivelOpticoDbm <= -27;
  if (
    entrada.tecnologia === "fibra" &&
    (entrada.luzVermelhaLos === "sim" || equip?.losRemoto === true || nivelOpticoBaixo)
  ) {
    const evidenciasFibra: string[] = [];
    if (entrada.luzVermelhaLos === "sim") {
      evidenciasFibra.push("Cliente relatou luz vermelha (LOS) acesa na ONU");
    }
    if (equip?.losRemoto === true) {
      evidenciasFibra.push("OLT indica LOS na ONT (coleta automática do provedor)");
    }
    if (nivelOpticoBaixo) {
      evidenciasFibra.push(
        `Nível óptico na OLT: ${formatarNumero(equip!.nivelOpticoDbm!)} dBm`,
      );
    }
    evidenciasFibra.push("Tecnologia do contrato: fibra");
    return finalizar(entrada, {
      codigo: "FIBRA-01",
      causaProvavel: "Sinal da fibra: provedor verificar",
      evidencias: evidenciasFibra,
      confianca: "alta",
      proximosPassos: [
        "Provedor verificar o sinal da fibra e a ONU no sistema e, se preciso, enviar técnico",
      ],
    });
  }

  // ENTR-01 — Cabo no máximo no limiar do plano: provedor primeiro.
  // Fica ANTES de APAR-01 de propósito: se o cabo medido já vai mal, o
  // sintoma "um aparelho só" não pode mascarar problema da rede (A04 da
  // simulação de operação). A fronteira é inclusiva (<=): exatamente no
  // limiar também entra, evitando falso INC-01 na fronteira.
  if (caboValido && plano && plano > 0) {
    const limiar = limites.caboMinimoFracaoPlano * plano;
    if (caboValido.downloadMbps <= limiar) {
      return finalizar(entrada, {
        codigo: "ENTR-01",
        causaProvavel: "Roteador, ONU ou rede do provedor",
        evidencias: [
          `Teste por cabo no roteador: ${formatarNumero(caboValido.downloadMbps)} Mbps`,
          `Plano contratado: ${formatarNumero(plano)} Mbps (limiar de ${Math.round(limites.caboMinimoFracaoPlano * 100)}%: ${formatarNumero(limiar)} Mbps)`,
        ],
        confianca: "alta",
        proximosPassos: [
          "Provedor verificar a ONU, o roteador e a rede até o cliente",
          "Repetir o teste por cabo em outro momento, se o problema for intermitente",
        ],
      });
    }
  }

  // APAR-01 — Problema em um aparelho só: aparelho do cliente.
  const sintomaUmAparelho = entrada.sintoma === "um_aparelho";
  const nemTodosAfetados = entrada.afetaTodos === false;
  if ((sintomaUmAparelho || nemTodosAfetados) && entrada.afetaTodos !== true) {
    const evidencias: string[] = [];
    if (sintomaUmAparelho) {
      evidencias.push("Sintoma principal relatado: problema em um aparelho só");
    }
    if (nemTodosAfetados) {
      evidencias.push("Nem todos os aparelhos da casa são afetados");
    }
    let confianca: Confianca = "baixa";
    if (
      caboValido &&
      plano &&
      plano > 0 &&
      caboValido.downloadMbps >= limites.caboMinimoFracaoPlano * plano
    ) {
      evidencias.push(
        `Teste por cabo do roteador: ${formatarNumero(caboValido.downloadMbps)} Mbps, dentro do plano de ${formatarNumero(plano)} Mbps`,
      );
      confianca = "alta";
    } else if (caboValido || ladoValido) {
      confianca = "media";
    }
    return finalizar(entrada, {
      codigo: "APAR-01",
      causaProvavel: "Aparelho",
      evidencias,
      confianca,
      proximosPassos: [
        "Testar o mesmo serviço em outro aparelho, na mesma rede, para confirmar que só este aparelho falha",
        "Se outro aparelho funciona na mesma rede, o provedor deve orientar sobre o aparelho com problema",
      ],
    });
  }

  // WIFI-01 — Cabo bom e Wi-Fi ao lado abaixo de 50% do cabo.
  if (caboValido && ladoValido && caboValido.downloadMbps > 0) {
    if (
      ladoValido.downloadMbps <
      limites.wifiLadoMinimoFracaoCabo * caboValido.downloadMbps
    ) {
      const fracao = Math.round(
        (ladoValido.downloadMbps / caboValido.downloadMbps) * 100,
      );
      return finalizar(entrada, {
        codigo: "WIFI-01",
        causaProvavel: "Roteador ou interferência",
        evidencias: [
          `Teste por cabo no roteador: ${formatarNumero(caboValido.downloadMbps)} Mbps`,
          `Wi-Fi ao lado do roteador: ${formatarNumero(ladoValido.downloadMbps)} Mbps (${fracao}% do teste por cabo)`,
        ],
        confianca: "alta",
        proximosPassos: [
          "Provedor orientar sobre a posição do roteador e possíveis interferências no ambiente",
          "Provedor verificar o equipamento Wi-Fi fornecido ao cliente",
        ],
      });
    }
  }

  // WIFI-02 — Cômodo abaixo de 40% do teste ao lado.
  if (ladoValido && comodoValido && ladoValido.downloadMbps > 0) {
    if (
      comodoValido.downloadMbps <
      limites.wifiComodoMinimoFracaoWifiLado * ladoValido.downloadMbps
    ) {
      const fracao = Math.round(
        (comodoValido.downloadMbps / ladoValido.downloadMbps) * 100,
      );
      return finalizar(entrada, {
        codigo: "WIFI-02",
        causaProvavel: "Cobertura do Wi-Fi",
        evidencias: [
          `Wi-Fi ao lado do roteador: ${formatarNumero(ladoValido.downloadMbps)} Mbps`,
          `Wi-Fi no cômodo com problema: ${formatarNumero(comodoValido.downloadMbps)} Mbps (${fracao}% do teste ao lado)`,
        ],
        // Sem teste por cabo, a confiança é no máximo média.
        confianca: caboValido ? "alta" : "media",
        proximosPassos: [
          "Provedor orientar sobre cobertura Wi-Fi no cômodo (posição do roteador e repetidores, se aplicável)",
        ],
      });
    }
  }

  // INC-01 — Nada acima ou dados insuficientes: inconclusivo é válido.
  const evidencias: string[] = [...foraRedeEvidencias];
  if (!caboValido && !cabo?.foraRede) {
    evidencias.push("Sem teste por cabo no roteador (evidência mais forte para separar provedor de Wi-Fi)");
  }
  if (!plano) {
    evidencias.push("Velocidade do plano não informada — impossível comparar o cabo com o contratado");
  }
  if (caboValido || ladoValido || comodoValido) {
    evidencias.push("Resultados disponíveis não atingiram nenhum limiar das regras");
  }
  if (evidencias.length === 0) {
    evidencias.push("Sem evidências suficientes nas respostas e testes coletados");
  }

  const proximosPassos: string[] = [];
  if (!caboValido) {
    proximosPassos.push("Coletar um teste com computador por cabo no roteador, se possível");
  }
  proximosPassos.push(
    "Provedor seguir a análise habitual com os dados disponíveis, sem presumir a causa só pela velocidade no Wi-Fi do celular",
  );

  // RADIO-01 — Rádio sem evidência suficiente nas regras acima: a hipótese
  // principal passa a ser o sinal da antena (era INC-01, invisível no painel).
  // `finalizar` acrescenta o passo de conferir a antena no sistema.
  if (entrada.tecnologia === "radio") {
    const sinal = entrada.equipamento?.sinalRadioDbm ?? null;
    if (sinal !== null && sinal <= -68) {
      // Coleta automática confirma antena fraca: confiança sobe com a queda.
      return finalizar(entrada, {
        codigo: "RADIO-01",
        causaProvavel: "Sinal da antena de rádio: provedor verificar",
        evidencias: [
          ...evidencias,
          `Sinal da antena (coleta automática do provedor): ${formatarNumero(sinal)} dBm`,
          "Tecnologia do contrato: rádio",
        ],
        confianca: sinal <= -75 ? "alta" : "media",
        proximosPassos,
      });
    }
    if (sinal !== null) {
      // Antena dentro do esperado: descarta com evidência e segue p/ INC-01.
      evidencias.push(
        `Sinal da antena (coleta automática do provedor): ${formatarNumero(sinal)} dBm — dentro do esperado`,
      );
    } else {
      return finalizar(entrada, {
        codigo: "RADIO-01",
        causaProvavel: "Sinal da antena de rádio: provedor verificar",
        evidencias: [...evidencias, "Tecnologia do contrato: rádio"],
        confianca: caboValido || ladoValido || comodoValido ? "media" : "baixa",
        proximosPassos,
      });
    }
  }

  return finalizar(entrada, {
    codigo: "INC-01",
    causaProvavel: "Inconclusivo",
    evidencias,
    confianca: "baixa",
    proximosPassos,
  });
}
