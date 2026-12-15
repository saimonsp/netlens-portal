/**
 * Análise do chamado para o operador (Fase F4): possíveis problemas a
 * partir das respostas/testes do cliente, comparativo de velocidade
 * medida × contratada e alertas de conformidade.
 *
 * Referências ANATEL usadas SOMENTE como régua de triagem:
 * - Indicadores SCM: garantia de velocidade média ≥ 80% da contratada e
 *   piso de medições instantâneas de 40% (aferição oficial é média mensal
 *   10h–22h pela Entidade Aferidora — a medição pontual pelo cliente NÃO
 *   é prova de descumprimento, é evidência para investigar).
 * - RGC (Res. ANATEL 765/2023, vigor pleno desde 09/2025): reclamações
 *   resolvidas em até 7 dias corridos; demais solicitações em até 10;
 *   ressarcimento automático em indisponibilidade confirmada.
 */

export const PISO_INSTANTANEO_PCT = 40;
export const META_MEDIA_PCT = 80;

export type NivelProblema = "alerta" | "atencao" | "info";

export interface ProblemaIdentificado {
  titulo: string;
  detalhe: string;
  nivel: NivelProblema;
}

export type FaixaVelocidade = "acimaMeta" | "entrePisoEMeta" | "abaixoPiso" | "semContratada";

export interface ComparativoVelocidade {
  tipo: string;
  rotulo: string;
  downloadMbps: number;
  uploadMbps: number;
  contratadaMbps: number | null;
  pctContratada: number | null;
  faixa: FaixaVelocidade;
}

export interface AnaliseOperador {
  problemas: ProblemaIdentificado[];
  velocidades: ComparativoVelocidade[];
  alertas: string[];
}

export interface EntradaAnalise {
  chamado: { tecnologia: string; planoDownloadMbps: number | null };
  submissao: {
    sintoma: string;
    afetaTodos: number | null;
    jaReiniciou: number | null;
    luzVermelhaLos: string;
    diagnosticoCodigo: string | null;
  } | null;
  testes: {
    tipo: string;
    downloadMbps: number;
    uploadMbps: number;
    foraRede: boolean;
  }[];
  equipamento: {
    tipo: string;
    sinalDbm: number | null;
    nivelOpticoDbm: number | null;
    losRemoto: boolean;
  } | null;
}

const ROTULOS_TESTE: Record<string, string> = {
  cabo: "Cabo no computador",
  wifi_lado: "Wi-Fi ao lado do roteador",
  wifi_comodo: "Wi-Fi no cômodo",
};

const TITULOS_DIAGNOSTICO: Record<string, string> = {
  "FIBRA-01": "Problema provável na fibra ou na ONU",
  "ENTR-01": "Problema provável na entrada (ONU, roteador ou cabo)",
  "APAR-01": "Problema provável no aparelho/Wi-Fi do cliente",
  "WIFI-01": "Wi-Fi degradado no cômodo do problema",
  "WIFI-02": "Wi-Fi instável em relação ao cabo",
  "RADIO-01": "Sinal de rádio fraco — conferir antena/CPE",
  "INC-01": "Causa inconclusiva com as evidências atuais",
};

function faixa(pct: number | null): FaixaVelocidade {
  if (pct === null) return "semContratada";
  if (pct >= META_MEDIA_PCT) return "acimaMeta";
  if (pct >= PISO_INSTANTANEO_PCT) return "entrePisoEMeta";
  return "abaixoPiso";
}

export function analisarChamado(entrada: EntradaAnalise): AnaliseOperador {
  const { chamado, submissao, testes, equipamento } = entrada;
  const problemas: ProblemaIdentificado[] = [];
  const alertas: string[] = [
    "Informe o protocolo e o prazo ao cliente: reclamações devem ser resolvidas em até 7 dias corridos e as demais solicitações em até 10 (RGC — Res. ANATEL 765/2023).",
    "Não encerre como resolvido sem evidência registrada no chamado (rastreabilidade/resolutividade — RGC).",
  ];

  if (!submissao) {
    problemas.push({
      titulo: "Aguardando envio do cliente",
      detalhe: "Sem respostas ainda: cobre pelo link ou gere um novo se ele expirar.",
      nivel: "info",
    });
    return { problemas, velocidades: [], alertas };
  }

  const codigo = submissao.diagnosticoCodigo;
  if (codigo && TITULOS_DIAGNOSTICO[codigo]) {
    problemas.push({
      titulo: TITULOS_DIAGNOSTICO[codigo],
      detalhe: `Diagnóstico automático ${codigo} a partir das respostas e testes enviados.`,
      nivel: codigo === "INC-01" ? "atencao" : "alerta",
    });
  }

  if (submissao.luzVermelhaLos === "sim") {
    const remoto = equipamento?.losRemoto
      ? " O sistema do provedor também indica LOS remoto."
      : equipamento?.nivelOpticoDbm !== null && equipamento?.nivelOpticoDbm !== undefined
        ? ` Último nível óptico coletado: ${equipamento.nivelOpticoDbm} dBm.`
        : "";
    problemas.push({
      titulo: "Possível problema na ONU/fibra (LOS acesa)",
      detalhe: `O cliente relatou luz vermelha na ONU.${remoto} Conferir sinal/OLT antes da visita.`,
      nivel: "alerta",
    });
  }

  if (equipamento) {
    if (chamado.tecnologia !== "radio" && equipamento.nivelOpticoDbm !== null && equipamento.nivelOpticoDbm <= -27) {
      problemas.push({
        titulo: `Sinal óptico baixo na ONU (${equipamento.nivelOpticoDbm} dBm)`,
        detalhe: "Abaixo da faixa usual de operação: verificar caixa de terminação, conector e rota da fibra.",
        nivel: "alerta",
      });
    }
    if (chamado.tecnologia === "radio" && equipamento.sinalDbm !== null && equipamento.sinalDbm <= -75) {
      problemas.push({
        titulo: `Sinal de rádio fraco (${equipamento.sinalDbm} dBm)`,
        detalhe: "Conferir alinhamento/visada da antena e o nível na CPE antes de despachar visita.",
        nivel: "alerta",
      });
    }
  }

  if (submissao.sintoma === "sem_internet" && submissao.afetaTodos === 1) {
    problemas.push({
      titulo: "Sem internet em todos os aparelhos",
      detalhe: "Sintoma de rede/ONU, não de um aparelho só: priorizar verificação remota (OLT/sinal) antes de orientar Wi-Fi.",
      nivel: "alerta",
    });
    alertas.push(
      "Com indisponibilidade confirmada, avaliar ressarcimento automático do período (RGC).",
    );
  }

  if (submissao.jaReiniciou === 0) {
    problemas.push({
      titulo: "Cliente ainda não reiniciou ONU/roteador",
      detalhe: "Orientar o reinício (desligar 2 minutos) e registrar a orientação antes de agendar visita por falha de Wi-Fi.",
      nivel: "info",
    });
  }

  const velocidades: ComparativoVelocidade[] = testes.map((t) => {
    const pct =
      chamado.planoDownloadMbps && chamado.planoDownloadMbps > 0
        ? Math.round((t.downloadMbps / chamado.planoDownloadMbps) * 100)
        : null;
    return {
      tipo: t.tipo,
      rotulo: ROTULOS_TESTE[t.tipo] ?? t.tipo,
      downloadMbps: t.downloadMbps,
      uploadMbps: t.uploadMbps,
      contratadaMbps: chamado.planoDownloadMbps,
      pctContratada: pct,
      faixa: faixa(pct),
    };
  });

  const cabo = velocidades.find((v) => v.tipo === "cabo");
  const wifiLado = velocidades.find((v) => v.tipo === "wifi_lado");
  const wifiComodo = velocidades.find((v) => v.tipo === "wifi_comodo");

  if (cabo?.faixa === "abaixoPiso") {
    problemas.push({
      titulo: `Por cabo, só ${cabo.pctContratada}% do plano (${cabo.downloadMbps} Mbps de ${cabo.contratadaMbps} Mbps)`,
      detalhe:
        "Abaixo do piso instantâneo de 40% (referência SCM/ANATEL): investigar na rede/OLT e no roteador do cliente; repetir a medição por cabo.",
      nivel: "alerta",
    });
    alertas.push(
      "Medição pontual abaixo de 40% da contratada: escalar verificação na rede e repetir a medição. Por ser pontual e do cliente, não é a aferição oficial (média mensal 10h–22h, meta de 80%).",
    );
  } else if (cabo?.faixa === "entrePisoEMeta") {
    problemas.push({
      titulo: `Por cabo, ${cabo.pctContratada}% do plano — entre o piso (40%) e a meta média (80%)`,
      detalhe:
        "Não fecha descumprimento numa medição só, mas merece investigação (ONU, roteador, cabo de rede e congestionamento).",
      nivel: "atencao",
    });
  }

  if (!cabo && testes.length > 0) {
    problemas.push({
      titulo: "Sem teste por cabo no computador",
      detalhe:
        "Sem o cabo, a evidência de velocidade é fraca (Wi-Fi/dados móveis): não conclua culpa do cliente nem da rede só com Wi-Fi.",
      nivel: "atencao",
    });
    alertas.push(
      "Sem teste por cabo, a evidência é fraca: peça a medição por cabo antes de concluir a causa (transparência — RGC).",
    );
  }

  if (wifiLado && wifiComodo && wifiLado.downloadMbps > 0 && wifiComodo.downloadMbps < wifiLado.downloadMbps * 0.6) {
    problemas.push({
      titulo: "Wi-Fi degrada muito no cômodo do problema",
      detalhe:
        "Queda forte entre ao lado do roteador e o cômodo: cobertura, interferência ou posição do roteador — tratar Wi-Fi antes de cogitar falha da rede externa.",
      nivel: "atencao",
    });
  }

  if (testes.some((t) => t.foraRede)) {
    problemas.push({
      titulo: "Medição fora da rede do provedor",
      detalhe:
        "Algum teste rodou fora da rede de casa (ex.: dados móveis): repetir a medição na rede do cliente antes de concluir.",
      nivel: "atencao",
    });
  }

  return { problemas, velocidades, alertas };
}
