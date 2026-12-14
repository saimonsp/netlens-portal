import { CONSENTIMENTO_VERSAO, MAX_FOTO_BYTES } from "../config";
import {
  diagnosticar,
  type Diagnostico,
  type LimitesDiagnostico,
} from "../diagnostico";
import { buscarEquipamentoDoChamado } from "../infra/chamado-repository";
import {
  gravarEnvioDoCliente,
  inserirEvento,
  statusAtualDoChamado,
} from "../infra/chamado-write-repository";
import { montarLinkWhatsApp, montarResumo } from "../resumo";
import { agoraIso } from "../util";

/**
 * Caso de uso: envio do cliente pelo link (Fase C3b).
 *
 * O handler HTTP (submissao.ts) resolve o token, confere o tamanho do
 * corpo e faz o parse do multipart; daqui para baixo é regra: validar
 * consentimento/sintomas/fotos/testes, diagnosticar no servidor, gravar
 * tudo (R2 + batch D1) e só então avisar o provedor. Dependências
 * externas chegam como portas em `PortasEnvio`.
 */

const SINTOMAS = ["sem_internet", "lenta", "caindo", "um_aparelho"] as const;
const DESDE_QUANDO = [
  "hoje",
  "ontem",
  "ha_dois_tres_dias",
  "ha_mais_tempo",
  "nao_sei",
] as const;
const HORARIOS = [
  "manha",
  "tarde",
  "noite",
  "madrugada",
  "qualquer",
  "nao_sei",
] as const;
const SIM_NAO_NAO_SEI = ["sim", "nao", "nao_sei"] as const;
const LUZ_LOS = SIM_NAO_NAO_SEI;

type Sintoma = (typeof SINTOMAS)[number];
type DesdeQuando = (typeof DESDE_QUANDO)[number];
type Horario = (typeof HORARIOS)[number];

interface DadosSubmissao {
  sintoma: Sintoma;
  desdeQuando: DesdeQuando;
  horario: Horario;
  afetaTodos: 1 | 0 | null;
  jaReiniciou: 1 | 0 | null;
  luzVermelhaLos: string;
}

interface FotoValidada {
  tipo: "onu" | "roteador";
  bytes: ArrayBuffer;
  tamanho: number;
}

export const TIPOS_TESTE = ["cabo", "wifi_lado", "wifi_comodo"] as const;
export type TipoTeste = (typeof TIPOS_TESTE)[number];

export interface ResultadoTesteValidado {
  tipo: TipoTeste;
  downloadMbps: number;
  uploadMbps: number;
  latenciaMs: number;
  jitterMs: number;
  foraRede: boolean;
  asnOrigem: number | null;
}

export interface ChamadoDoLink {
  tenantId: number;
  id: number;
  protocolo: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  status: string;
  codigoContrato: string;
}

export interface AvisoNovoChamado {
  tenantId: number;
  protocolo: string;
  tecnologia: string;
  codigoDiagnostico: string;
  confianca: string;
  criadoEm: string;
}

export interface PortasEnvio {
  db: D1Database;
  photos: Pick<R2Bucket, "put" | "delete">;
  limites: LimitesDiagnostico;
  whatsappNumber?: string;
  notificar: (aviso: AvisoNovoChamado) => Promise<void>;
}

export type ResultadoEnviarSubmissao =
  | {
      ok: true;
      protocolo: string;
      status: "enviado";
      criadoEm: string;
      diagnostico: Diagnostico;
      resumoTexto: string;
      whatsappUrl: string | null;
    }
  | { ok: false; status: number; erro: string };

function falha(status: number, erro: string): ResultadoEnviarSubmissao {
  return { ok: false, status, erro };
}

function numeroNaFaixa(valor: unknown, maximo: number): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return null;
  if (valor < 0 || valor > maximo) return null;
  return valor;
}

type FalhaValidacao = { status: number; erro: string };

/** Valida/testa o campo opcional "testes" (JSON) do envio do cliente. */
function validarTestes(
  bruto: string | File | null,
): ResultadoTesteValidado[] | FalhaValidacao {
  if (bruto === null) return [];
  if (typeof bruto !== "string") return { status: 400, erro: "Testes inválidos." };
  let lista: unknown;
  try {
    lista = JSON.parse(bruto);
  } catch {
    return { status: 400, erro: "Testes inválidos." };
  }
  if (!Array.isArray(lista) || lista.length > TIPOS_TESTE.length) {
    return { status: 400, erro: "Testes inválidos." };
  }
  const vistos = new Set<string>();
  const testes: ResultadoTesteValidado[] = [];
  for (const item of lista as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") return { status: 400, erro: "Teste inválido." };
    if (!pertenceA(item.tipo, TIPOS_TESTE)) return { status: 400, erro: "Tipo de teste inválido." };
    if (vistos.has(item.tipo)) return { status: 400, erro: "Teste repetido." };
    vistos.add(item.tipo);
    const downloadMbps = numeroNaFaixa(item.downloadMbps, 10_000);
    const uploadMbps = numeroNaFaixa(item.uploadMbps, 10_000);
    const latenciaMs = numeroNaFaixa(item.latenciaMs, 10_000);
    const jitterMs = numeroNaFaixa(item.jitterMs, 10_000);
    if (
      downloadMbps === null ||
      uploadMbps === null ||
      latenciaMs === null ||
      jitterMs === null ||
      typeof item.foraRede !== "boolean"
    ) {
      return { status: 400, erro: "Resultado de teste inválido." };
    }
    let asnOrigem: number | null = null;
    if (item.asnOrigem !== null && item.asnOrigem !== undefined) {
      if (
        !Number.isInteger(item.asnOrigem) ||
        (item.asnOrigem as number) < 0 ||
        (item.asnOrigem as number) > 4_294_967_295
      ) {
        return { status: 400, erro: "ASN inválido." };
      }
      asnOrigem = item.asnOrigem as number;
    }
    testes.push({
      tipo: item.tipo,
      downloadMbps,
      uploadMbps,
      latenciaMs,
      jitterMs,
      foraRede: item.foraRede,
      asnOrigem,
    });
  }
  return testes;
}

function pertenceA<T extends readonly string[]>(
  valor: unknown,
  opcoes: T,
): valor is T[number] {
  return typeof valor === "string" && (opcoes as readonly string[]).includes(valor);
}

function simNaoNaoSeiParaInteiro(valor: unknown): 1 | 0 | null | undefined {
  if (valor === "sim") return 1;
  if (valor === "nao") return 0;
  if (valor === "nao_sei") return null;
  return undefined;
}

/** Foto reduzida no cliente deve ser JPEG (canvas.toBlob). Confere o magic. */
function ehJpeg(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}

type ResultadoFoto =
  | { ok: true; foto: FotoValidada }
  | { ok: false; status: number; erro: string };

function falhaFoto(status: number, erro: string): ResultadoFoto {
  return { ok: false, status, erro };
}

async function lerFoto(
  form: FormData,
  campo: string,
  tipo: "onu" | "roteador",
): Promise<ResultadoFoto> {
  const valor = form.get(campo);
  if (valor === null) {
    return { ok: true, foto: { tipo, bytes: new ArrayBuffer(0), tamanho: 0 } };
  }
  // No runtime do Workers, File é estrutural: confere size/arrayBuffer.
  const arquivo = valor as unknown as File;
  if (
    typeof arquivo !== "object" ||
    typeof arquivo.size !== "number" ||
    typeof arquivo.arrayBuffer !== "function" ||
    arquivo.size === 0
  ) {
    return falhaFoto(400, "Foto inválida.");
  }
  if (arquivo.size > MAX_FOTO_BYTES) {
    return falhaFoto(
      400,
      "Foto muito grande após a redução. Tire outra foto ou pule esta etapa.",
    );
  }
  const bytes = await arquivo.arrayBuffer();
  if (!ehJpeg(new Uint8Array(bytes))) {
    return falhaFoto(400, "Foto inválida: esperado JPEG reduzido pelo navegador.");
  }
  return { ok: true, foto: { tipo, bytes, tamanho: arquivo.size } };
}

export async function enviarSubmissao(
  portas: PortasEnvio,
  entrada: { chamado: ChamadoDoLink; form: FormData },
): Promise<ResultadoEnviarSubmissao> {
  const { chamado, form } = entrada;

  const dadosBrutos = form.get("dados");
  if (typeof dadosBrutos !== "string") {
    return falha(400, "Dados do formulário ausentes.");
  }
  let dadosJson: Record<string, unknown>;
  try {
    dadosJson = JSON.parse(dadosBrutos) as Record<string, unknown>;
  } catch {
    return falha(400, "Dados do formulário inválidos.");
  }

  if (
    dadosJson.consentimentoAceito !== true ||
    dadosJson.consentimentoVersao !== CONSENTIMENTO_VERSAO
  ) {
    return falha(400, "É preciso aceitar o consentimento para enviar.");
  }
  if (!pertenceA(dadosJson.sintoma, SINTOMAS)) {
    return falha(400, "Sintoma inválido.");
  }
  if (!pertenceA(dadosJson.desdeQuando, DESDE_QUANDO)) {
    return falha(400, "Informe desde quando o problema acontece.");
  }
  if (!pertenceA(dadosJson.horario, HORARIOS)) {
    return falha(400, "Informe em que horário o problema acontece.");
  }
  const afetaTodos = simNaoNaoSeiParaInteiro(dadosJson.afetaTodos);
  if (afetaTodos === undefined) return falha(400, "Informe se afeta todos os aparelhos.");
  const jaReiniciou = simNaoNaoSeiParaInteiro(dadosJson.jaReiniciou);
  if (jaReiniciou === undefined) return falha(400, "Informe se já reiniciou os equipamentos.");
  if (!pertenceA(dadosJson.luzVermelhaLos, LUZ_LOS)) {
    return falha(400, "Informe se há luz vermelha (LOS) na ONU.");
  }

  const dados: DadosSubmissao = {
    sintoma: dadosJson.sintoma,
    desdeQuando: dadosJson.desdeQuando,
    horario: dadosJson.horario,
    afetaTodos,
    jaReiniciou,
    luzVermelhaLos: dadosJson.luzVermelhaLos,
  };

  const fotos: FotoValidada[] = [];
  for (const [campo, tipo] of [
    ["fotoOnu", "onu"],
    ["fotoRoteador", "roteador"],
  ] as const) {
    const resultado = await lerFoto(form, campo, tipo);
    if (!resultado.ok) return falha(resultado.status, resultado.erro);
    if (resultado.foto.tamanho > 0) fotos.push(resultado.foto);
  }

  const testesValidados = validarTestes(form.get("testes"));
  if (!Array.isArray(testesValidados)) return falha(testesValidados.status, testesValidados.erro);
  const testes = testesValidados;

  // Snapshot de equipamento do provedor (coleta automática), se houver.
  const equipRow = await buscarEquipamentoDoChamado(
    portas.db,
    chamado.codigoContrato,
    chamado.tecnologia,
    chamado.tenantId,
  );
  const equipamento = equipRow
    ? {
        sinalRadioDbm: equipRow.sinal_dbm,
        nivelOpticoDbm: equipRow.nivel_optico_dbm,
        losRemoto: equipRow.los === 1,
      }
    : null;

  // Diagnóstico calculado no servidor, a partir dos dados validados.
  const testePorTipo = (tipo: TipoTeste) =>
    testes.find((t) => t.tipo === tipo) ?? null;
  const diagEntrada = {
    tecnologia: chamado.tecnologia === "radio" ? "radio" : "fibra",
    planoDownloadMbps: chamado.planoDownloadMbps,
    sintoma: dados.sintoma,
    afetaTodos: dados.afetaTodos === 1 ? true : dados.afetaTodos === 0 ? false : null,
    luzVermelhaLos: dados.luzVermelhaLos,
    testes: {
      cabo: testePorTipo("cabo"),
      wifiLado: testePorTipo("wifi_lado"),
      wifiComodo: testePorTipo("wifi_comodo"),
    },
    equipamento,
  } as const;
  const diagnostico = diagnosticar(
    {
      ...diagEntrada,
      tecnologia: diagEntrada.tecnologia,
    },
    portas.limites,
  );
  const resumoTexto = montarResumo(
    {
      protocolo: chamado.protocolo,
      tecnologia: chamado.tecnologia === "radio" ? "radio" : "fibra",
      planoDownloadMbps: chamado.planoDownloadMbps,
      sintoma: dados.sintoma,
      desdeQuando: dados.desdeQuando,
      horario: dados.horario,
      afetaTodos: dados.afetaTodos === 1 ? true : dados.afetaTodos === 0 ? false : null,
      jaReiniciou: dados.jaReiniciou === 1 ? true : dados.jaReiniciou === 0 ? false : null,
      luzVermelhaLos: dados.luzVermelhaLos,
      testes,
      equipamento,
    },
    diagnostico,
  );
  const whatsappUrl = montarLinkWhatsApp(portas.whatsappNumber, resumoTexto);

  // Um link só pode ser enviado uma vez.
  const statusAtual = await statusAtualDoChamado(portas.db, chamado.id, chamado.tenantId);
  if (statusAtual === null) return falha(404, "Link inválido ou expirado.");
  if (statusAtual !== "aguardando") {
    return falha(409, "Este chamado já foi enviado. Se precisar corrigir algo, avise o atendimento.");
  }

  const agora = agoraIso();
  const chaves: { tipo: string; chave: string; tamanho: number }[] = [];

  try {
    for (const foto of fotos) {
      const chave = `${chamado.id}/${crypto.randomUUID()}.jpg`;
      await portas.photos.put(chave, foto.bytes, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      chaves.push({ tipo: foto.tipo, chave, tamanho: foto.tamanho });
    }
  } catch {
    await Promise.allSettled(chaves.map((c) => portas.photos.delete(c.chave)));
    return falha(500, "Não foi possível guardar a foto. Tente novamente.");
  }

  try {
    await gravarEnvioDoCliente(
      portas.db,
      {
        tenantId: chamado.tenantId,
        chamadoId: chamado.id,
        sintoma: dados.sintoma,
        desdeQuando: dados.desdeQuando,
        horario: dados.horario,
        afetaTodos: dados.afetaTodos,
        jaReiniciou: dados.jaReiniciou,
        luzVermelhaLos: dados.luzVermelhaLos,
        consentimentoVersao: CONSENTIMENTO_VERSAO,
        diagnosticoJson: JSON.stringify(diagnostico),
        agora,
      },
      chaves,
      testes,
    );
  } catch {
    await Promise.allSettled(chaves.map((c) => portas.photos.delete(c.chave)));
    return falha(500, "Não foi possível registrar o envio. Tente novamente.");
  }

  await inserirEvento(portas.db, {
    tenantId: chamado.tenantId,
    chamadoId: chamado.id,
    tipo: "sistema",
    autor: "cliente",
    texto: `Cliente enviou as respostas da triagem (diagnóstico ${diagnostico.codigo}).`,
    agora,
  }).catch(() => undefined);

  // Alertas opcionais ao provedor (webhook/e-mail/WhatsApp): best-effort,
  // o chamado já foi gravado e a resposta não espera a entrega.
  await portas.notificar({
    tenantId: chamado.tenantId,
    protocolo: chamado.protocolo,
    tecnologia: chamado.tecnologia,
    codigoDiagnostico: diagnostico.codigo,
    confianca: diagnostico.confianca,
    criadoEm: agora,
  });

  return {
    ok: true,
    protocolo: chamado.protocolo,
    status: "enviado",
    criadoEm: agora,
    diagnostico,
    resumoTexto,
    whatsappUrl,
  };
}
