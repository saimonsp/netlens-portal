import SpeedTest from "@cloudflare/speedtest";
import { CONSENTIMENTO_VERSAO } from "./config";
import type { Diagnostico } from "./diagnostico";

/**
 * Fluxo do cliente (Etapa 2).
 * Nenhuma coleta/rede acontece antes do aceite do consentimento:
 * as fotos ficam só na memória, reduzidas, e só são enviadas no passo final.
 */

const MAX_DIMENSAO_FOTO = 1280;
const MAX_ARQUIVO_ORIGINAL_BYTES = 15 * 1024 * 1024;

type EtapaNome =
  | "consentimento"
  | "sintomas"
  | "fotos"
  | "testes"
  | "revisao"
  | "sucesso";

const PASSOS: Record<EtapaNome, string> = {
  consentimento: "Passo 1 de 5 — consentimento",
  sintomas: "Passo 2 de 5 — sobre o problema",
  fotos: "Passo 3 de 5 — fotos (opcional)",
  testes: "Passo 4 de 5 — testes de velocidade (opcional)",
  revisao: "Passo 5 de 5 — conferência e envio",
  sucesso: "Concluído",
};

const PROGRESSO: Record<EtapaNome, number> = {
  consentimento: 10,
  sintomas: 35,
  fotos: 55,
  testes: 75,
  revisao: 90,
  sucesso: 100,
};

const ORDEM_ETAPAS: EtapaNome[] = [
  "consentimento",
  "sintomas",
  "fotos",
  "testes",
  "revisao",
];

/** Perguntas da etapa de sintomas, uma por vez, na ordem exibida. */
const ORDEM_PERGUNTAS = [
  "sintoma",
  "luzVermelhaLos",
  "afetaTodos",
  "desdeQuando",
  "horario",
  "jaReiniciou",
] as const;

const GUIA_PERGUNTAS: Record<string, string> = {
  sintoma:
    "Primeiro, me conta: o que está acontecendo? Toque na opção que mais combina.",
  luzVermelhaLos:
    "Agora olhe a caixinha do provedor (ONU): tem alguma luz vermelha acesa? Se não achar, escolha “Não sei olhar”.",
  afetaTodos: "Esse problema acontece em todos os aparelhos da casa, ou só em alguns?",
  desdeQuando: "Desde quando isso começou?",
  horario: "Em que horário costuma acontecer? Se for qualquer horário, também pode marcar.",
  jaReiniciou:
    "Última pergunta: você já reiniciou a ONU/roteador tirando da tomada? Não é o botão RESET.",
};

const MENSAGENS_ETAPA: Record<EtapaNome, string> = {
  consentimento:
    "Oi! Sou o assistente da triagem. Vou te guiar em perguntas rápidas — leva 2 a 3 minutos e fotos/testes são opcionais.",
  sintomas: GUIA_PERGUNTAS.sintoma,
  fotos:
    "Se conseguir, uma foto só das luzes ajuda muito o atendente. Não fotografe etiquetas com senha — e pode pular, sem problema.",
  testes:
    "Se puder, comece pelo teste (a) por cabo no computador — é o que mais ajuda a separar provedor de Wi-Fi. Ou pule tudo.",
  revisao: "Quase lá! Confira tudo antes de enviar.",
  sucesso:
    "Pronto! Recebi tudo e já registrei o seu chamado. Guarde o protocolo aqui embaixo.",
};

function definirMensagem(texto: string): void {
  const balao = el("assistente-msg");
  balao.textContent = texto;
  balao.classList.remove("pulsar");
  void balao.offsetWidth; // reinicia a animação mesmo com texto igual
  balao.classList.add("pulsar");
}

function atualizarTrilha(etapa: EtapaNome): void {
  const indiceAtual =
    etapa === "sucesso" ? ORDEM_ETAPAS.length : ORDEM_ETAPAS.indexOf(etapa);
  document.querySelectorAll<HTMLButtonElement>("[data-etapa-trilha]").forEach((botao) => {
    const nome = botao.dataset.etapaTrilha as EtapaNome;
    const indice = ORDEM_ETAPAS.indexOf(nome);
    botao.classList.toggle("atual", indice === indiceAtual);
    botao.classList.toggle("feito", indice < indiceAtual);
    botao.disabled = indice >= indiceAtual;
    if (indice === indiceAtual) botao.setAttribute("aria-current", "step");
    else botao.removeAttribute("aria-current");
  });
}

function primeiraSemResposta(): number {
  const indice = ORDEM_PERGUNTAS.findIndex((grupo) => valorRadio(grupo) === "");
  return indice === -1 ? ORDEM_PERGUNTAS.length - 1 : indice;
}

let indicePergunta = 0;

function atualizarPontos(): void {
  const liberado = primeiraSemResposta();
  document.querySelectorAll<HTMLButtonElement>(".ponto-pergunta").forEach((botao) => {
    const indice = Number(botao.dataset.indice);
    botao.classList.toggle("feito", valorRadio(ORDEM_PERGUNTAS[indice]) !== "");
    botao.classList.toggle("atual", indice === indicePergunta);
    botao.disabled = indice > liberado && indice !== indicePergunta;
  });
}

function mostrarPergunta(indice: number, saudacao?: string): void {
  indicePergunta = Math.max(0, Math.min(indice, ORDEM_PERGUNTAS.length - 1));
  const grupo = ORDEM_PERGUNTAS[indicePergunta];
  document.querySelectorAll<HTMLElement>("[data-pergunta]").forEach((campo) => {
    campo.hidden = campo.dataset.pergunta !== grupo;
  });
  definirMensagem(`${saudacao ? `${saudacao} ` : ""}${GUIA_PERGUNTAS[grupo]}`);
  atualizarProgressoSintomas();
}

type TipoTeste = "cabo" | "wifi_lado" | "wifi_comodo";

interface ResultadoTeste {
  tipo: TipoTeste;
  downloadMbps: number;
  uploadMbps: number;
  latenciaMs: number;
  jitterMs: number;
  foraRede: boolean;
  asnOrigem: number | null;
}

interface VerificacaoRede {
  asnOrigem: number | null;
  asnProvedor: number | null;
  mesmaRede: boolean | null;
  comparacao: "ok" | "nao_medida";
}

const SUFIXO_DOM: Record<TipoTeste, string> = {
  cabo: "cabo",
  wifi_lado: "wifiLado",
  wifi_comodo: "wifiComodo",
};

const ROTULO_TESTE: Record<TipoTeste, string> = {
  cabo: "Computador por cabo",
  wifi_lado: "Wi-Fi ao lado do roteador",
  wifi_comodo: "Wi-Fi no cômodo com problema",
};

const resultadosTestes: Record<TipoTeste, ResultadoTeste | null> = {
  cabo: null,
  wifi_lado: null,
  wifi_comodo: null,
};

const redeVerificada: Record<TipoTeste, VerificacaoRede | null> = {
  cabo: null,
  wifi_lado: null,
  wifi_comodo: null,
};

const executando = new Set<TipoTeste>();

interface Respostas {
  sintoma: string;
  desdeQuando: string;
  horario: string;
  afetaTodos: string;
  jaReiniciou: string;
  luzVermelhaLos: string;
}

interface FotoEstado {
  blob: Blob;
  url: string;
  tamanhoOriginal: number;
}

const ROTULOS: Record<string, Record<string, string>> = {
  sintoma: {
    sem_internet: "Sem internet",
    lenta: "Internet lenta",
    caindo: "Conexão caindo / oscilando",
    um_aparelho: "Problema em um aparelho só",
  },
  desdeQuando: {
    hoje: "Hoje",
    ontem: "Ontem",
    ha_dois_tres_dias: "Há 2–3 dias",
    ha_mais_tempo: "Há mais tempo",
    nao_sei: "Não sei",
  },
  horario: {
    manha: "Manhã",
    tarde: "Tarde",
    noite: "Noite",
    madrugada: "Madrugada",
    qualquer: "Qualquer horário",
    nao_sei: "Não sei",
  },
  simNaoNaoSei: {
    sim: "Sim",
    nao: "Não",
    nao_sei: "Não sei",
  },
};

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} não encontrado`);
  return node as T;
}

const tokenMatch = location.pathname.match(/^\/c\/([^/]+)$/);
const TOKEN = tokenMatch ? decodeURIComponent(tokenMatch[1]) : "";

/** Origem do servidor de medição: a do portal ou MEDICAO_URL (contexto). */
let medicaoOrigem = location.origin;

const fotos: Record<"onu" | "roteador", FotoEstado | null> = {
  onu: null,
  roteador: null,
};

function mostrarEtapa(etapa: EtapaNome): void {
  for (const nome of Object.keys(PASSOS) as EtapaNome[]) {
    el(`etapa-${nome}`).hidden = nome !== etapa;
  }
  el("passo-texto").textContent = PASSOS[etapa];
  const pct = PROGRESSO[etapa];
  el("barra-progresso").style.width = `${pct}%`;
  el("progresso-barra-externa").setAttribute("aria-valuenow", String(pct));
  atualizarTrilha(etapa);
  if (etapa === "sintomas") {
    mostrarPergunta(primeiraSemResposta());
  } else {
    definirMensagem(MENSAGENS_ETAPA[etapa]);
  }
  window.scrollTo({ top: 0 });
}

function valorRadio(nome: string): string {
  const item = document.querySelector<HTMLInputElement>(
    `input[name="${nome}"]:checked`,
  );
  return item ? item.value : "";
}

function lerRespostas(): Respostas | null {
  const respostas: Respostas = {
    sintoma: valorRadio("sintoma"),
    desdeQuando: valorRadio("desdeQuando"),
    horario: valorRadio("horario"),
    afetaTodos: valorRadio("afetaTodos"),
    jaReiniciou: valorRadio("jaReiniciou"),
    luzVermelhaLos: valorRadio("luzVermelhaLos"),
  };
  const completo = Object.values(respostas).every((v) => v !== "");
  return completo ? respostas : null;
}

const DICAS_SINTOMA: Record<string, string> = {
  sem_internet:
    "Sem internet em casa? Se estiver nos dados móveis, dá para pular os testes mais adiante — suas respostas já ajudam. A pergunta da luz vermelha logo abaixo é a mais importante neste caso.",
  lenta:
    "Internet lenta em tudo ou só em alguns aparelhos ajuda o atendente a separar problema da rede de problema de Wi-Fi.",
  caindo:
    "Oscilando? A pergunta “em que horário” logo abaixo ajuda a ver se piora em horário de pico.",
  um_aparelho:
    "Se for um aparelho só, toque em “Não, só alguns” na pergunta sobre todos os aparelhos — isso aponta para o aparelho, não para a conexão.",
};

function atualizarBotaoSintomas(): void {
  const botao = el<HTMLButtonElement>("btn-ir-fotos");
  if (indicePergunta < ORDEM_PERGUNTAS.length - 1) {
    botao.textContent = "Próxima pergunta";
    botao.disabled = valorRadio(ORDEM_PERGUNTAS[indicePergunta]) === "";
  } else {
    botao.textContent = "Continuar para fotos";
    botao.disabled = !lerRespostas();
  }
}

/** Atualiza contador/dicas/pontos e o botão conforme a pergunta atual. */
function atualizarProgressoSintomas(): void {
  const respondidas = ORDEM_PERGUNTAS.filter(
    (grupo) => valorRadio(grupo) !== "",
  ).length;
  el("contador-sintomas").textContent =
    `Pergunta ${indicePergunta + 1} de ${ORDEM_PERGUNTAS.length}` +
    ` · ${respondidas} de ${ORDEM_PERGUNTAS.length} respondidas` +
    (respondidas === ORDEM_PERGUNTAS.length ? " — pode continuar" : "");
  atualizarBotaoSintomas();
  atualizarPontos();

  const sintoma = valorRadio("sintoma");
  const dica = el("dica-sintoma");
  const textoDica = DICAS_SINTOMA[sintoma];
  dica.hidden = !textoDica;
  if (textoDica) dica.textContent = textoDica;
  el("dica-los").hidden = valorRadio("luzVermelhaLos") !== "sim";
}

/**
 * Carrega a imagem via <img> (o navegador aplica a orientação EXIF ao exibir).
 * Quem chama deve revogar a URL após desenhar no canvas.
 */
function carregarImagem(
  file: File,
): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  return new Promise((resolve, reject) => {
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não consegui abrir esta foto."));
    };
    img.src = url;
  });
}

function canvasParaBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Não consegui reduzir a foto."));
      },
      "image/jpeg",
      0.82,
    );
  });
}

/**
 * Reduz a foto desenhando em canvas e reencodando JPEG: o resultado é uma
 * imagem nova, sem EXIF. Faz reduções pela metade para não estourar a
 * memória/limite de canvas do iOS em fotos grandes.
 */
async function reduzirFoto(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("O arquivo escolhido não é uma imagem.");
  }
  if (file.size > MAX_ARQUIVO_ORIGINAL_BYTES) {
    throw new Error("Foto muito grande. Escolha outra foto.");
  }
  const { img, url: urlOriginal } = await carregarImagem(file);
  let largura = img.naturalWidth || img.width;
  let altura = img.naturalHeight || img.height;
  if (!largura || !altura) throw new Error("Não consegui abrir esta foto.");

  let fonte: CanvasImageSource = img;
  while (Math.max(largura, altura) > MAX_DIMENSAO_FOTO * 2) {
    const metadeL = Math.max(1, Math.round(largura / 2));
    const metadeA = Math.max(1, Math.round(altura / 2));
    const canvas = document.createElement("canvas");
    canvas.width = metadeL;
    canvas.height = metadeA;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas não suportado neste navegador.");
    ctx.drawImage(fonte, 0, 0, metadeL, metadeA);
    fonte = canvas;
    largura = metadeL;
    altura = metadeA;
  }

  const escala = Math.min(1, MAX_DIMENSAO_FOTO / Math.max(largura, altura));
  const finalL = Math.max(1, Math.round(largura * escala));
  const finalA = Math.max(1, Math.round(altura * escala));
  const canvas = document.createElement("canvas");
  canvas.width = finalL;
  canvas.height = finalA;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas não suportado neste navegador.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, finalL, finalA);
  ctx.drawImage(fonte, 0, 0, finalL, finalA);
  URL.revokeObjectURL(urlOriginal);
  return canvasParaBlob(canvas);
}

function formatarKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

function atualizarBotaoFotos(): void {
  const temFoto = fotos.onu !== null || fotos.roteador !== null;
  el<HTMLButtonElement>("btn-ir-revisao").textContent = temFoto
    ? "Continuar para testes (opcional)"
    : "Pular fotos — continuar para testes";
}

function configurarFoto(
  tipo: "onu" | "roteador",
  inputId: string,
  previewId: string,
  metaId: string,
  removerId: string,
): void {
  const input = el<HTMLInputElement>(inputId);
  const preview = el<HTMLImageElement>(previewId);
  const meta = el(metaId);
  const remover = el<HTMLButtonElement>(removerId);

  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const erroFotos = el("erro-fotos");
    erroFotos.textContent = "Preparando a foto…";
    try {
      const blob = await reduzirFoto(file);
      if (fotos[tipo]) URL.revokeObjectURL(fotos[tipo]!.url);
      const url = URL.createObjectURL(blob);
      fotos[tipo] = { blob, url, tamanhoOriginal: file.size };
      preview.src = url;
      preview.hidden = false;
      meta.textContent =
        `Foto reduzida para ${formatarKb(blob.size)} ` +
        `(original ${formatarKb(file.size)}). Sem localização EXIF.`;
      remover.hidden = false;
      erroFotos.textContent = "";
      atualizarBotaoFotos();
      definirMensagem(
        tipo === "onu"
          ? "Foto da ONU anotada! Se conseguir, uma do roteador também ajuda — ou pode pular."
          : "Foto do roteador anotada! Pode continuar.",
      );
    } catch (e) {
      erroFotos.textContent =
        e instanceof Error ? e.message : "Não consegui usar esta foto.";
    }
  });

  remover.addEventListener("click", () => {
    if (fotos[tipo]) URL.revokeObjectURL(fotos[tipo]!.url);
    fotos[tipo] = null;
    input.value = "";
    preview.hidden = true;
    preview.removeAttribute("src");
    meta.textContent = "";
    remover.hidden = true;
    atualizarBotaoFotos();
    definirMensagem(MENSAGENS_ETAPA.fotos);
  });
}

function formatarNumero(valor: number): string {
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function textoResultado(teste: ResultadoTeste): string {
  return (
    `Download: ${formatarNumero(teste.downloadMbps)} Mbps • ` +
    `Upload: ${formatarNumero(teste.uploadMbps)} Mbps • ` +
    `Latência: ${formatarNumero(teste.latenciaMs)} ms • ` +
    `Variação (jitter): ${formatarNumero(teste.jitterMs)} ms`
  );
}

function textoRedeVerificacao(verificacao: VerificacaoRede | null): string {
  if (!verificacao || verificacao.comparacao !== "ok") {
    return "Rede não medida neste ambiente (verificação indisponível).";
  }
  if (verificacao.mesmaRede) {
    return "Na rede do provedor (conferido antes do teste).";
  }
  return "Fora da rede do provedor — resultado marcado como tal.";
}

async function verificarRedeAtual(): Promise<VerificacaoRede> {
  if (!TOKEN) throw new Error("Link inválido.");
  const resposta = await fetch(
    `/api/public/${encodeURIComponent(TOKEN)}/rede`,
  );
  const corpo = (await resposta.json().catch(() => ({}))) as Partial<VerificacaoRede> & {
    erro?: string;
  };
  if (!resposta.ok) {
    throw new Error(corpo.erro || "Não consegui verificar a rede.");
  }
  return {
    asnOrigem: corpo.asnOrigem ?? null,
    asnProvedor: corpo.asnProvedor ?? null,
    mesmaRede: corpo.mesmaRede ?? null,
    comparacao: corpo.comparacao === "ok" ? "ok" : "nao_medida",
  };
}

/**
 * Perfil reduzido de medição (o padrão da lib passaria de 1 GB por teste).
 * Limite desta configuração: ~83 MB de download + ~48 MB de upload por ponto,
 * na prática menor em links lentos (o motor para o sentido após 1 s/amostra).
 * Os logs de resultados da lib ficam desligados (logAimApiUrl/logMeasurementApiUrl):
 * o tráfego vai só para /__down e /__up deste portal.
 */
function medirVelocidade(
  tipo: TipoTeste,
  foraRede: boolean,
  asnOrigem: number | null,
): Promise<ResultadoTeste> {
  return new Promise((resolve, reject) => {
    let ultimoErro = "";
    const engine = new SpeedTest({
      autoStart: false,
      measurementTargets: [medicaoOrigem],
      logAimApiUrl: null,
      logMeasurementApiUrl: null,
      measureDownloadLoadedLatency: false,
      measureUploadLoadedLatency: false,
      bandwidthFinishRequestDuration: 1000,
      abortTestDuration: 60000,
      measurements: [
        { type: "latency", numPackets: 20 },
        { type: "download", bytes: 100000, count: 3, bypassMinDuration: true },
        { type: "download", bytes: 1000000, count: 3 },
        { type: "download", bytes: 10000000, count: 3 },
        { type: "download", bytes: 25000000, count: 2 },
        { type: "upload", bytes: 100000, count: 3 },
        { type: "upload", bytes: 1000000, count: 3 },
        { type: "upload", bytes: 10000000, count: 2 },
        { type: "upload", bytes: 25000000, count: 1 },
      ],
    });
    engine.onError = (mensagem: string, status?: number) => {
      ultimoErro = status ? `${mensagem} (HTTP ${status})` : mensagem;
    };
    engine.onFinish = (results) => {
      const resumo = results.getSummary();
      const jitterMs = resumo.jitter ?? results.getUnloadedJitter();
      const downloadBps = resumo.download;
      const uploadBps = resumo.upload;
      const latenciaMs = resumo.latency ?? results.getUnloadedLatency();
      if (
        downloadBps === undefined ||
        uploadBps === undefined ||
        latenciaMs === undefined ||
        jitterMs === undefined ||
        jitterMs === null
      ) {
        reject(
          new Error(
            "A medição não produziu um resultado completo." +
              (ultimoErro ? ` Detalhe: ${ultimoErro}` : ""),
          ),
        );
        return;
      }
      const arredondar = (v: number, casas: number) => {
        const f = 10 ** casas;
        return Math.round(v * f) / f;
      };
      resolve({
        tipo,
        downloadMbps: arredondar(downloadBps / 1_000_000, 2),
        uploadMbps: arredondar(uploadBps / 1_000_000, 2),
        latenciaMs: arredondar(latenciaMs, 1),
        jitterMs: arredondar(jitterMs, 1),
        foraRede,
        asnOrigem,
      });
    };
    engine.play();
  });
}

function definirAberto(tipo: TipoTeste, aberto: boolean): void {
  const s = SUFIXO_DOM[tipo];
  el(`corpo-${s}`).hidden = !aberto;
  const alternar = el<HTMLButtonElement>(`alternar-${s}`);
  alternar.setAttribute("aria-expanded", String(aberto));
  const seta = alternar.querySelector(".chevron");
  if (seta) seta.textContent = aberto ? "▴" : "▾";
}

function atualizarChipTeste(tipo: TipoTeste): void {
  const s = SUFIXO_DOM[tipo];
  const chip = el(`status-bloco-${s}`);
  const resultado = resultadosTestes[tipo];
  if (!resultado) {
    chip.textContent = "não feito";
    chip.classList.remove("feito");
  } else {
    chip.textContent =
      `✓ ${formatarNumero(resultado.downloadMbps)} Mbps` +
      (resultado.foraRede ? " (fora da rede)" : "");
    chip.classList.add("feito");
  }
}

function definirFluxo(tipo: TipoTeste, rodando: boolean): void {
  el(`fluxo-${SUFIXO_DOM[tipo]}`).hidden = !rodando;
}

function limparResultadoTeste(tipo: TipoTeste): void {
  definirFluxo(tipo, false);
  const s = SUFIXO_DOM[tipo];
  resultadosTestes[tipo] = null;
  atualizarChipTeste(tipo);
  el(`resultado-${s}`).hidden = true;
  el(`resultado-texto-${s}`).textContent = "";
  el(`resultado-rede-${s}`).textContent = "";
  el(`erro-${s}`).textContent = "";
  el(`status-${s}`).textContent = "";
  el<HTMLButtonElement>(`refazer-${s}`).hidden = true;
  el<HTMLButtonElement>(`remover-${s}`).hidden = true;
  const iniciar = el<HTMLButtonElement>(`iniciar-${s}`);
  iniciar.hidden = false;
  iniciar.disabled = false;
}

function aoIniciarTeste(tipo: TipoTeste): void {
  const s = SUFIXO_DOM[tipo];
  limparResultadoTeste(tipo);
  const iniciar = el<HTMLButtonElement>(`iniciar-${s}`);
  const status = el(`status-${s}`);
  iniciar.disabled = true;
  status.textContent = "Verificando a rede…";
  void (async () => {
    try {
      const verificacao = await verificarRedeAtual();
      redeVerificada[tipo] = verificacao;
      const texto = el(`confirmacao-texto-${s}`);
      const cancelar = el<HTMLButtonElement>(`cancelar-${s}`);
      if (verificacao.comparacao === "ok" && verificacao.mesmaRede === false) {
        texto.textContent =
          "Detectamos que esta conexão parece estar fora da rede do provedor " +
          "(dados móveis?). Para medir a internet de casa, ligue o Wi-Fi, " +
          "aguarde conectar e refaça. Se medir mesmo assim, o resultado será " +
          "marcado como “fora da rede do provedor”.";
        cancelar.textContent = "Entendi — sair para ligar o Wi-Fi";
      } else if (verificacao.comparacao === "ok") {
        texto.textContent =
          "Você está na rede do provedor. Este teste pode consumir até cerca " +
          "de 130 MB de franquia. Começar?";
        cancelar.textContent = "Agora não";
      } else {
        texto.textContent =
          "Não foi possível confirmar a rede neste ambiente (“não medido”). " +
          "Este teste pode consumir até cerca de 130 MB de franquia. Começar?";
        cancelar.textContent = "Agora não";
      }
      el(`confirmacao-${s}`).hidden = false;
      status.textContent = "";
    } catch (e) {
      status.textContent = "";
      el(`erro-${s}`).textContent =
        e instanceof Error ? e.message : "Não consegui verificar a rede.";
      iniciar.disabled = false;
    }
  })();
}

function configurarMensagemAcompanhamento(): void {
  el<HTMLButtonElement>("acomp-enviar").addEventListener("click", async () => {
    const msg = el("acomp-mensagem-msg");
    msg.textContent = "";
    const texto = el<HTMLTextAreaElement>("acomp-mensagem-texto").value.trim();
    if (!texto || !TOKEN) return;
    try {
      const resposta = await fetch(
        `/api/public/${encodeURIComponent(TOKEN)}/mensagens`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ texto }),
        },
      );
      const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string };
      if (!resposta.ok) throw new Error(corpo.erro || "Não consegui enviar a mensagem.");
      el<HTMLTextAreaElement>("acomp-mensagem-texto").value = "";
      msg.textContent = "Mensagem enviada ao atendimento.";
      await atualizarAcompanhamento();
    } catch (e) {
      msg.textContent =
        e instanceof Error ? e.message : "Não consegui enviar a mensagem.";
    }
  });
}

function configurarConfirmacao(): void {
  const enviar = async (resolvido: boolean) => {
    const msg = el("confirmacao-msg");
    msg.textContent = "";
    try {
      if (!TOKEN) throw new Error("Link inválido.");
      const comentario =
        el<HTMLTextAreaElement>("confirmacao-comentario").value.trim() || null;
      const resposta = await fetch(
        `/api/public/${encodeURIComponent(TOKEN)}/confirmar`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ resolvido, comentario }),
        },
      );
      const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string };
      if (!resposta.ok) {
        throw new Error(corpo.erro || "Não consegui registrar sua resposta.");
      }
      msg.textContent = resolvido
        ? "Obrigado! Registramos que o problema foi resolvido."
        : "Registrado. O atendimento vai continuar a partir do seu comentário.";
      await atualizarAcompanhamento();
    } catch (e) {
      msg.textContent =
        e instanceof Error ? e.message : "Não consegui registrar sua resposta.";
    }
  };
  el<HTMLButtonElement>("confirmar-resolvido").addEventListener("click", () => {
    void enviar(true);
  });
  el<HTMLButtonElement>("confirmar-nao-resolvido").addEventListener("click", () => {
    void enviar(false);
  });
}

function configurarTeste(tipo: TipoTeste): void {
  const s = SUFIXO_DOM[tipo];
  const iniciar = el<HTMLButtonElement>(`iniciar-${s}`);
  const refazer = el<HTMLButtonElement>(`refazer-${s}`);
  const remover = el<HTMLButtonElement>(`remover-${s}`);
  const confirmar = el<HTMLButtonElement>(`confirmar-${s}`);
  const cancelar = el<HTMLButtonElement>(`cancelar-${s}`);
  const confirmacao = el(`confirmacao-${s}`);
  const status = el(`status-${s}`);
  const erroEl = el(`erro-${s}`);

  el<HTMLButtonElement>(`alternar-${s}`).addEventListener("click", () => {
    if (executando.has(tipo)) return;
    definirAberto(tipo, el(`corpo-${s}`).hidden);
  });

  const comecar = () => aoIniciarTeste(tipo);
  iniciar.addEventListener("click", comecar);
  refazer.addEventListener("click", comecar);

  cancelar.addEventListener("click", () => {
    confirmacao.hidden = true;
    iniciar.hidden = false;
    iniciar.disabled = false;
    status.textContent = "Teste não realizado — você pode pular.";
  });

  remover.addEventListener("click", () => {
    if (executando.has(tipo)) return;
    redeVerificada[tipo] = null;
    limparResultadoTeste(tipo);
    definirAberto(tipo, true);
    status.textContent = "Resultado removido. Você pode pular este teste.";
  });

  confirmar.addEventListener("click", () => {
    const verificacao = redeVerificada[tipo];
    confirmacao.hidden = true;
    executando.add(tipo);
    iniciar.hidden = true;
    refazer.hidden = true;
    remover.hidden = true;
    erroEl.textContent = "";
    status.textContent =
      "Medindo… aguarde (pode levar até cerca de 1 minuto) e não feche esta página.";
    definirFluxo(tipo, true);
    void (async () => {
      try {
        const foraRede =
          verificacao?.comparacao === "ok" && verificacao.mesmaRede === false;
        const resultado = await medirVelocidade(
          tipo,
          foraRede,
          verificacao?.asnOrigem ?? null,
        );
        resultadosTestes[tipo] = resultado;
        el(`resultado-texto-${s}`).textContent = textoResultado(resultado);
        el(`resultado-rede-${s}`).textContent = textoRedeVerificacao(verificacao);
        el(`resultado-${s}`).hidden = false;
        status.textContent = "";
        refazer.hidden = false;
        remover.hidden = false;
        atualizarChipTeste(tipo);
        definirAberto(tipo, false);
        definirMensagem(
          `Ótimo, teste “${ROTULO_TESTE[tipo]}” anotado (${formatarNumero(resultado.downloadMbps)} Mbps). ` +
            "Você pode abrir outro teste ou pular e conferir no fim.",
        );
      } catch (e) {
        erroEl.textContent =
          (e instanceof Error ? e.message : "Não foi possível medir.") +
          " Você pode tentar de novo ou pular este teste.";
        iniciar.hidden = false;
        iniciar.disabled = false;
        status.textContent = "";
      } finally {
        definirFluxo(tipo, false);
        executando.delete(tipo);
      }
    })();
  });
}

function montarRevisao(respostas: Respostas): void {
  const dl = el("resumo-respostas");
  dl.innerHTML = "";
  const itens: [string, string][] = [
    ["Sintoma", ROTULOS.sintoma[respostas.sintoma] ?? respostas.sintoma],
    ["Desde quando", ROTULOS.desdeQuando[respostas.desdeQuando] ?? respostas.desdeQuando],
    ["Horário", ROTULOS.horario[respostas.horario] ?? respostas.horario],
    ["Afeta todos os aparelhos", ROTULOS.simNaoNaoSei[respostas.afetaTodos] ?? respostas.afetaTodos],
    ["Já reiniciou a ONU/roteador", ROTULOS.simNaoNaoSei[respostas.jaReiniciou] ?? respostas.jaReiniciou],
    ["Luz vermelha (LOS) na ONU", ROTULOS.simNaoNaoSei[respostas.luzVermelhaLos] ?? respostas.luzVermelhaLos],
  ];
  for (const [termo, valor] of itens) {
    const dt = document.createElement("dt");
    dt.textContent = termo;
    const dd = document.createElement("dd");
    dd.textContent = valor;
    dl.append(dt, dd);
  }

  const divFotos = el("resumo-fotos");
  divFotos.innerHTML = "";
  const rotuloTipo: Record<string, string> = {
    onu: "Foto da ONU",
    roteador: "Foto do roteador",
  };
  for (const tipo of ["onu", "roteador"] as const) {
    const estado = fotos[tipo];
    const p = document.createElement("p");
    if (estado) {
      p.textContent = `${rotuloTipo[tipo]}: será enviada (${formatarKb(estado.blob.size)}).`;
      const img = document.createElement("img");
      img.className = "foto-miniatura";
      img.src = estado.url;
      img.alt = `Prévia da foto ${tipo === "onu" ? "da ONU" : "do roteador"}`;
      divFotos.append(p, img);
    } else {
      p.textContent = `${rotuloTipo[tipo]}: não enviada (pulado).`;
      divFotos.appendChild(p);
    }
  }

  const divTestes = el("resumo-testes");
  divTestes.innerHTML = "";
  const tituloTestes = document.createElement("h3");
  tituloTestes.textContent = "Testes de velocidade";
  divTestes.appendChild(tituloTestes);
  const comResultados = (Object.keys(resultadosTestes) as TipoTeste[]).filter(
    (tipo) => resultadosTestes[tipo] !== null,
  );
  if (comResultados.length === 0) {
    const p = document.createElement("p");
    p.textContent = "Nenhum teste enviado (pulados).";
    divTestes.appendChild(p);
  } else {
    for (const tipo of comResultados) {
      const resultado = resultadosTestes[tipo]!;
      const p = document.createElement("p");
      p.textContent =
        `${ROTULO_TESTE[tipo]}: ${textoResultado(resultado)}` +
        (resultado.foraRede ? " — fora da rede do provedor." : ".");
      divTestes.appendChild(p);
    }
  }
  definirMensagem("Quase lá! Confira suas respostas e toque em Enviar ao atendimento.");
}

function preencherLista(id: string, itens: string[]): void {
  const ul = el(id);
  ul.innerHTML = "";
  for (const item of itens) {
    const li = document.createElement("li");
    li.textContent = item;
    ul.appendChild(li);
  }
}

let acompTimer: number | null = null;

function rotuloStatusCliente(status: string): string {
  if (status === "fechado") return "Concluído pelo atendimento";
  if (status === "enviado") return "Recebido — em análise pelo atendimento";
  return "Aguardando seu envio";
}

async function atualizarAcompanhamento(): Promise<void> {
  if (!TOKEN) return;
  try {
    const resposta = await fetch(
      `/api/public/${encodeURIComponent(TOKEN)}/status`,
    );
    if (!resposta.ok) return;
    const corpo = (await resposta.json().catch(() => ({}))) as {
      status?: string;
      enviadoEm?: string | null;
      fechadoEm?: string | null;
      diagnostico?: Diagnostico | null;
      confirmacaoResolvido?: boolean | null;
      confirmacaoEm?: string | null;
      confirmacaoExpiraEm?: string | null;
      podeConfirmar?: boolean;
      timeline?: { tipo: string; autor: string; texto: string; criadoEm: string }[];
    };
    el("acomp-status").textContent = rotuloStatusCliente(corpo.status ?? "");
    const partes: string[] = [];
    if (corpo.enviadoEm) {
      partes.push(`Enviado em ${new Date(corpo.enviadoEm).toLocaleString("pt-BR")}`);
    }
    if (corpo.fechadoEm) {
      partes.push(`Concluído em ${new Date(corpo.fechadoEm).toLocaleString("pt-BR")}`);
    }
    el("acomp-detalhe").textContent = partes.join(" · ");
    const ulAcomp = el("acomp-timeline");
    ulAcomp.innerHTML = "";
    for (const ev of corpo.timeline || []) {
      const li = document.createElement("li");
      const rotulo =
        ev.tipo === "mensagem_atendente"
          ? "Atendimento: "
          : ev.tipo === "mensagem_cliente"
            ? "Você: "
            : "";
      li.textContent = `${rotulo}${ev.texto}`;
      ulAcomp.appendChild(li);
    }
    el("acomp-mensagem").hidden = !(corpo.status === "enviado" || corpo.status === "fechado");
    const podeConfirmar = corpo.podeConfirmar === true;
    el("confirmacao-cliente").hidden = !podeConfirmar;
    if (podeConfirmar) {
      el("acomp-status").textContent = "Aguardando sua confirmação se o problema foi resolvido";
      el("confirmacao-prazo").textContent = corpo.confirmacaoExpiraEm
        ? `Responda até ${new Date(corpo.confirmacaoExpiraEm).toLocaleString("pt-BR")} — sem resposta até lá, consideraremos o problema resolvido e encerraremos.`
        : "";
    }
    const feitaEl = el("confirmacao-feita");
    if (corpo.confirmacaoResolvido === true) {
      feitaEl.hidden = false;
      feitaEl.textContent = `Você confirmou que o problema foi resolvido${corpo.confirmacaoEm ? ` em ${new Date(corpo.confirmacaoEm).toLocaleString("pt-BR")}` : ""}. Obrigado!`;
    } else if (corpo.confirmacaoResolvido === false) {
      feitaEl.hidden = false;
      feitaEl.textContent =
        "Você informou que o problema ainda não foi resolvido. O atendimento vai continuar a partir do seu comentário.";
    } else {
      feitaEl.hidden = true;
    }
    if (corpo.diagnostico && el("diagnostico-sucesso").hidden) {
      preencherSucesso({ diagnostico: corpo.diagnostico });
    }
    if (corpo.status === "fechado" && acompTimer !== null) {
      window.clearInterval(acompTimer);
      acompTimer = null;
    }
  } catch {
    // Sem conexão: mantém o último status mostrado.
  }
}

function iniciarAcompanhamento(): void {
  void atualizarAcompanhamento();
  if (acompTimer === null) {
    acompTimer = window.setInterval(() => void atualizarAcompanhamento(), 30000);
  }
}

function preencherSucesso(corpo: {
  diagnostico?: Diagnostico;
  whatsappUrl?: string | null;
}): void {
  const diagnostico = corpo.diagnostico;
  el("diagnostico-sucesso").hidden = !diagnostico;
  if (diagnostico) {
    const rotuloConfianca: Record<Diagnostico["confianca"], string> = {
      alta: "alta",
      media: "média",
      baixa: "baixa",
    };
    el("diag-codigo").textContent = diagnostico.codigo;
    el("diag-causa").textContent = diagnostico.causaProvavel;
    el("diag-confianca").textContent = rotuloConfianca[diagnostico.confianca];
    preencherLista("diag-evidencias", diagnostico.evidencias);
    preencherLista("diag-passos", diagnostico.proximosPassos);
  }

  const botaoWhats = el<HTMLAnchorElement>("btn-whatsapp");
  if (corpo.whatsappUrl) {
    botaoWhats.href = corpo.whatsappUrl;
    botaoWhats.hidden = false;
    el("whatsapp-aviso").hidden = true;
  } else {
    botaoWhats.hidden = true;
    el("whatsapp-aviso").hidden = false;
  }
}

async function enviar(respostas: Respostas): Promise<void> {
  const botao = el<HTMLButtonElement>("btn-enviar");
  const erroEnvio = el("erro-envio");
  erroEnvio.textContent = "";
  botao.disabled = true;
  botao.textContent = "Enviando…";
  try {
    if (!TOKEN) throw new Error("Link inválido.");
    const form = new FormData();
    form.append(
      "dados",
      JSON.stringify({
        consentimentoAceito: true,
        consentimentoVersao: CONSENTIMENTO_VERSAO,
        sintoma: respostas.sintoma,
        desdeQuando: respostas.desdeQuando,
        horario: respostas.horario,
        afetaTodos: respostas.afetaTodos,
        jaReiniciou: respostas.jaReiniciou,
        luzVermelhaLos: respostas.luzVermelhaLos,
      }),
    );
    if (fotos.onu) form.append("fotoOnu", fotos.onu.blob, "onu.jpg");
    if (fotos.roteador)
      form.append("fotoRoteador", fotos.roteador.blob, "roteador.jpg");
    const testesParaEnviar = (
      Object.keys(resultadosTestes) as TipoTeste[]
    ).filter((tipo) => resultadosTestes[tipo] !== null);
    if (testesParaEnviar.length > 0) {
      form.append(
        "testes",
        JSON.stringify(testesParaEnviar.map((tipo) => resultadosTestes[tipo])),
      );
    }

    const resposta = await fetch(`/api/public/${encodeURIComponent(TOKEN)}/enviar`, {
      method: "POST",
      body: form,
    });
    const corpo = (await resposta.json().catch(() => ({}))) as {
      erro?: string;
      protocolo?: string;
      diagnostico?: Diagnostico;
      whatsappUrl?: string | null;
    };
    if (!resposta.ok) {
      throw new Error(corpo.erro || `Não foi possível enviar (erro ${resposta.status}).`);
    }
    el("sucesso-protocolo").textContent = corpo.protocolo ?? "";
    preencherSucesso(corpo);
    mostrarEtapa("sucesso");
    iniciarAcompanhamento();
  } catch (e) {
    erroEnvio.textContent =
      (e instanceof Error ? e.message : "Não foi possível enviar.") +
      " Suas respostas e fotos continuam nesta tela — verifique a conexão e toque em Enviar novamente.";
  } finally {
    botao.disabled = false;
    botao.textContent = "Enviar ao atendimento";
  }
}

function configurarTema(): void {
  const botao = el<HTMLButtonElement>("btn-tema");
  const aplicar = (escuro: boolean): void => {
    document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
    botao.setAttribute("aria-pressed", String(escuro));
    botao.textContent = escuro ? "Tema escuro" : "Tema claro";
    try {
      localStorage.setItem("netlens-tema", escuro ? "escuro" : "claro");
    } catch {
      // sem localStorage: vale só nesta visita
    }
  };
  const temaEfetivoEscuro = (): boolean =>
    document.documentElement.dataset.tema === "escuro" ||
    (document.documentElement.dataset.tema !== "claro" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const escuroAtual = temaEfetivoEscuro();
  botao.setAttribute("aria-pressed", String(escuroAtual));
  botao.textContent = escuroAtual ? "Tema escuro" : "Tema claro";
  botao.addEventListener("click", () => aplicar(!temaEfetivoEscuro()));
}

function configurarAjuda(): void {
  const painel = el<HTMLDetailsElement>("ajuda");
  document.querySelectorAll<HTMLElement>("[data-ajuda]").forEach((link) => {
    link.addEventListener("click", (evento) => {
      evento.preventDefault();
      const alvo = el(link.dataset.ajuda ?? "");
      painel.open = true;
      alvo.scrollIntoView({ behavior: "smooth", block: "start" });
      alvo.classList.add("destacar");
      window.setTimeout(() => alvo.classList.remove("destacar"), 2600);
    });
  });
}

function iniciar(): void {
  configurarTema();
  configurarAjuda();
  atualizarBotaoFotos();
  atualizarProgressoSintomas();
  const aceite = el<HTMLInputElement>("aceite");
  const btnAceitar = el<HTMLButtonElement>("btn-aceitar");

  aceite.addEventListener("change", () => {
    btnAceitar.disabled = !aceite.checked;
  });

  el<HTMLButtonElement>("btn-recusar").addEventListener("click", () => {
    el("recusa-msg").hidden = false;
    el("erro-consentimento").textContent = "";
  });
  el<HTMLButtonElement>("btn-voltar-recusa").addEventListener("click", () => {
    el("recusa-msg").hidden = true;
  });

  btnAceitar.addEventListener("click", async () => {
    const erroConsentimento = el("erro-consentimento");
    erroConsentimento.textContent = "";
    btnAceitar.disabled = true;
    btnAceitar.textContent = "Verificando o link…";
    try {
      if (!TOKEN) throw new Error("Link inválido ou expirado.");
      const resposta = await fetch(
        `/api/public/${encodeURIComponent(TOKEN)}/contexto`,
      );
      const corpo = (await resposta.json().catch(() => ({}))) as {
        erro?: string;
        protocolo?: string;
        status?: string;
        medicaoUrl?: string | null;
      };
      if (!resposta.ok) {
        throw new Error(corpo.erro || "Link inválido ou expirado.");
      }
      if (corpo.medicaoUrl) medicaoOrigem = corpo.medicaoUrl;
      if (corpo.status === "enviado" || corpo.status === "fechado") {
        el("sucesso-protocolo").textContent = corpo.protocolo ?? "";
        preencherSucesso({});
        mostrarEtapa("sucesso");
        iniciarAcompanhamento();
        return;
      }
      mostrarEtapa("sintomas");
    } catch (e) {
      erroConsentimento.textContent =
        e instanceof Error ? e.message : "Não consegui verificar o link.";
    } finally {
      btnAceitar.disabled = !aceite.checked;
      btnAceitar.textContent = "Entendi e aceito — começar";
    }
  });

  el<HTMLButtonElement>("btn-voltar-consentimento").addEventListener("click", () => {
    if (indicePergunta > 0) mostrarPergunta(indicePergunta - 1);
    else mostrarEtapa("consentimento");
  });

  el<HTMLButtonElement>("btn-ir-fotos").addEventListener("click", () => {
    if (indicePergunta < ORDEM_PERGUNTAS.length - 1) {
      if (valorRadio(ORDEM_PERGUNTAS[indicePergunta]) !== "") {
        mostrarPergunta(indicePergunta + 1, "Perfeito, anotado!");
      }
      return;
    }
    if (!lerRespostas()) {
      el("erro-sintomas").textContent =
        "Responda todas as perguntas desta etapa para continuar.";
      return;
    }
    el("erro-sintomas").textContent = "";
    mostrarEtapa("fotos");
  });

  el("etapa-sintomas").addEventListener("change", (evento) => {
    if ((evento.target as HTMLElement).closest('input[type="radio"]')) {
      atualizarProgressoSintomas();
      const eraIndice = indicePergunta;
      window.setTimeout(() => {
        if (
          indicePergunta === eraIndice &&
          indicePergunta < ORDEM_PERGUNTAS.length - 1 &&
          valorRadio(ORDEM_PERGUNTAS[indicePergunta]) !== ""
        ) {
          mostrarPergunta(indicePergunta + 1, "Perfeito, anotado!");
        }
      }, 380);
    }
  });

  document.querySelectorAll<HTMLButtonElement>(".ponto-pergunta").forEach((botao) => {
    botao.addEventListener("click", () => {
      const indice = Number(botao.dataset.indice);
      if (indice <= primeiraSemResposta()) mostrarPergunta(indice);
    });
  });

  el<HTMLButtonElement>("btn-voltar-sintomas").addEventListener("click", () => {
    mostrarEtapa("sintomas");
  });

  configurarFoto("onu", "fotoOnuInput", "fotoOnuPreview", "fotoOnuMeta", "fotoOnuRemover");
  configurarFoto(
    "roteador",
    "fotoRoteadorInput",
    "fotoRoteadorPreview",
    "fotoRoteadorMeta",
    "fotoRoteadorRemover",
  );

  const aoEntrarTestes = (): void => {
    const respostas = lerRespostas();
    if (!respostas) {
      mostrarEtapa("sintomas");
      el("erro-sintomas").textContent =
        "Responda todas as perguntas desta etapa para continuar.";
      return;
    }
    const semInternet = respostas.sintoma === "sem_internet";
    el("aviso-sem-internet").hidden = !semInternet;
    el("testes-corpo").hidden = semInternet;
    mostrarEtapa("testes");
    if (semInternet) {
      definirMensagem(
        "Você marcou “sem internet”. Se estiver nos dados móveis, recomendo pular os testes e enviar só as respostas — marcar “Fazer um teste mesmo assim” só se estiver no Wi-Fi de casa.",
      );
    }
  };

  document.querySelectorAll<HTMLButtonElement>("[data-etapa-trilha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      if (botao.disabled) return;
      switch (botao.dataset.etapaTrilha) {
        case "consentimento":
          mostrarEtapa("consentimento");
          break;
        case "sintomas":
          mostrarEtapa("sintomas");
          break;
        case "fotos":
          mostrarEtapa("fotos");
          break;
        case "testes":
          aoEntrarTestes();
          break;
        case "revisao":
          irRevisao();
          break;
      }
    });
  });

  el<HTMLButtonElement>("btn-ir-revisao").addEventListener("click", aoEntrarTestes);

  el<HTMLButtonElement>("btn-mostrar-testes").addEventListener("click", () => {
    el("testes-corpo").hidden = false;
    el<HTMLButtonElement>("btn-mostrar-testes").hidden = true;
    definirAberto("wifi_lado", true);
  });

  const irRevisao = (): void => {
    const respostas = lerRespostas();
    if (!respostas) {
      mostrarEtapa("sintomas");
      return;
    }
    montarRevisao(respostas);
    mostrarEtapa("revisao");
  };

  el<HTMLButtonElement>("btn-ir-revisao-testes").addEventListener("click", irRevisao);
  el<HTMLButtonElement>("btn-pular-testes-topo").addEventListener("click", irRevisao);

  el<HTMLButtonElement>("btn-editar-respostas").addEventListener("click", () => {
    mostrarEtapa("sintomas");
  });
  el<HTMLButtonElement>("btn-editar-fotos").addEventListener("click", () => {
    mostrarEtapa("fotos");
  });
  el<HTMLButtonElement>("btn-editar-testes").addEventListener("click", aoEntrarTestes);

  el<HTMLButtonElement>("btn-voltar-fotos-testes").addEventListener("click", () => {
    mostrarEtapa("fotos");
  });

  configurarConfirmacao();
  configurarMensagemAcompanhamento();

  configurarTeste("cabo");
  configurarTeste("wifi_lado");
  configurarTeste("wifi_comodo");

  el<HTMLButtonElement>("btn-voltar-fotos").addEventListener("click", aoEntrarTestes);

  el<HTMLButtonElement>("btn-enviar").addEventListener("click", () => {
    const respostas = lerRespostas();
    if (!respostas) {
      mostrarEtapa("sintomas");
      return;
    }
    void enviar(respostas);
  });

  mostrarEtapa("consentimento");
}

iniciar();
