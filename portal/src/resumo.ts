import { formatarNumero, type Diagnostico } from "./diagnostico";

/** Resumo em texto (pt-BR) do chamado, para revisão e para o wa.me. */
export interface ResumoEntrada {
  protocolo: string;
  tecnologia: "fibra" | "radio";
  planoDownloadMbps: number | null;
  sintoma: string;
  desdeQuando: string;
  horario: string;
  afetaTodos: boolean | null;
  jaReiniciou: boolean | null;
  luzVermelhaLos: string;
  testes: {
    tipo: string;
    downloadMbps: number;
    uploadMbps: number;
    latenciaMs: number;
    jitterMs: number;
    foraRede: boolean;
  }[];
  equipamento?: {
    sinalRadioDbm?: number | null;
    nivelOpticoDbm?: number | null;
    losRemoto?: boolean | null;
  } | null;
}

const ROTULOS_SINTOMA: Record<string, string> = {
  sem_internet: "sem internet",
  lenta: "internet lenta",
  caindo: "conexão caindo/oscilando",
  um_aparelho: "problema em um aparelho só",
};
const ROTULOS_DESDE: Record<string, string> = {
  hoje: "hoje",
  ontem: "ontem",
  ha_dois_tres_dias: "há 2–3 dias",
  ha_mais_tempo: "há mais tempo",
  nao_sei: "não sei",
};
const ROTULOS_HORARIO: Record<string, string> = {
  manha: "manhã",
  tarde: "tarde",
  noite: "noite",
  madrugada: "madrugada",
  qualquer: "qualquer horário",
  nao_sei: "não sei",
};
const ROTULOS_TESTE: Record<string, string> = {
  cabo: "computador por cabo no roteador",
  wifi_lado: "Wi-Fi ao lado do roteador",
  wifi_comodo: "Wi-Fi no cômodo com problema",
};

function simNaoNaoSei(valor: boolean | null): string {
  if (valor === true) return "sim";
  if (valor === false) return "não";
  return "não sei";
}

const CONFIANCA_ROTULO: Record<Diagnostico["confianca"], string> = {
  alta: "alta",
  media: "média",
  baixa: "baixa",
};

export function montarResumo(entrada: ResumoEntrada, diagnostico: Diagnostico): string {
  const linhas: string[] = [
    `Resumo da triagem — protocolo ${entrada.protocolo}`,
    `Tecnologia: ${entrada.tecnologia === "radio" ? "rádio" : "fibra"}` +
      (entrada.planoDownloadMbps
        ? ` • plano de ${formatarNumero(entrada.planoDownloadMbps)} Mbps`
        : ""),
    `Sintoma: ${ROTULOS_SINTOMA[entrada.sintoma] ?? entrada.sintoma}` +
      ` (desde ${ROTULOS_DESDE[entrada.desdeQuando] ?? entrada.desdeQuando},` +
      ` horário: ${ROTULOS_HORARIO[entrada.horario] ?? entrada.horario})`,
    `Afeta todos os aparelhos: ${simNaoNaoSei(entrada.afetaTodos)}` +
      ` • Já reiniciou ONU/roteador: ${simNaoNaoSei(entrada.jaReiniciou)}`,
    `Luz vermelha (LOS) na ONU: ${simNaoNaoSei(
      entrada.luzVermelhaLos === "sim"
        ? true
        : entrada.luzVermelhaLos === "nao"
          ? false
          : null,
    )}`,
  ];

  if (entrada.testes.length === 0) {
    linhas.push("Testes de velocidade: nenhum realizado (pulados)");
  } else {
    linhas.push("Testes de velocidade:");
    for (const t of entrada.testes) {
      linhas.push(
        `- ${ROTULOS_TESTE[t.tipo] ?? t.tipo}: download ${formatarNumero(t.downloadMbps)} Mbps,` +
          ` upload ${formatarNumero(t.uploadMbps)} Mbps,` +
          ` latência ${formatarNumero(t.latenciaMs)} ms,` +
          ` variação (jitter) ${formatarNumero(t.jitterMs)} ms` +
          (t.foraRede ? " (fora da rede do provedor)" : ""),
      );
    }
  }

  const equip = entrada.equipamento ?? null;
  if (equip?.sinalRadioDbm !== null && equip?.sinalRadioDbm !== undefined) {
    linhas.push(`Sinal da antena (equipamento): ${formatarNumero(equip.sinalRadioDbm)} dBm`);
  }
  if (equip?.nivelOpticoDbm !== null && equip?.nivelOpticoDbm !== undefined) {
    linhas.push(`Nível óptico na OLT (equipamento): ${formatarNumero(equip.nivelOpticoDbm)} dBm`);
  }
  if (equip?.losRemoto) {
    linhas.push("LOS na ONT indicado pela OLT (equipamento): sim");
  }

  linhas.push(
    `Diagnóstico inicial automático: ${diagnostico.codigo} — ${diagnostico.causaProvavel}` +
      ` (confiança ${CONFIANCA_ROTULO[diagnostico.confianca]})`,
    "Ferramenta de apoio à coleta de informações. Não substitui a análise do provedor.",
  );

  return linhas.join("\n");
}

/**
 * Monta o link https://wa.me/<numero>?text=<resumo>.
 * Retorna null se o número não estiver configurado (ambiente sem WhatsApp).
 */
export function montarLinkWhatsApp(
  numeroBruto: string | null | undefined,
  resumo: string,
): string | null {
  const digitos = (numeroBruto ?? "").replace(/\D/g, "");
  if (digitos.length < 10 || digitos.length > 15) return null;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(resumo)}`;
}
