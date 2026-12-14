import { buscarPorToken, buscarStatusPorToken } from "./atendimento";
import {
  LIMITES_PADRAO,
  diagnosticar,
  type LimitesDiagnostico,
} from "./diagnostico";
import { notificarNovoChamado } from "./notificacao";
import { montarLinkWhatsApp, montarResumo } from "./resumo";
import {
  CONSENTIMENTO_VERSAO,
  MAX_CORPO_ENVIO_BYTES,
  MAX_FOTO_BYTES,
} from "./config";
import type { Env } from "./env";
import { agoraIso, erro, json } from "./util";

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

function numeroNaFaixa(valor: unknown, maximo: number): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return null;
  if (valor < 0 || valor > maximo) return null;
  return valor;
}

/** Valida/testa o campo opcional "testes" (JSON) do envio do cliente. */
function validarTestes(bruto: string | File | null): ResultadoTesteValidado[] | Response {
  if (bruto === null) return [];
  if (typeof bruto !== "string") return erro(400, "Testes inválidos.");
  let lista: unknown;
  try {
    lista = JSON.parse(bruto);
  } catch {
    return erro(400, "Testes inválidos.");
  }
  if (!Array.isArray(lista) || lista.length > TIPOS_TESTE.length) {
    return erro(400, "Testes inválidos.");
  }
  const vistos = new Set<string>();
  const testes: ResultadoTesteValidado[] = [];
  for (const item of lista as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") return erro(400, "Teste inválido.");
    if (!pertenceA(item.tipo, TIPOS_TESTE)) return erro(400, "Tipo de teste inválido.");
    if (vistos.has(item.tipo)) return erro(400, "Teste repetido.");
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
      return erro(400, "Resultado de teste inválido.");
    }
    let asnOrigem: number | null = null;
    if (item.asnOrigem !== null && item.asnOrigem !== undefined) {
      if (
        !Number.isInteger(item.asnOrigem) ||
        (item.asnOrigem as number) < 0 ||
        (item.asnOrigem as number) > 4_294_967_295
      ) {
        return erro(400, "ASN inválido.");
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
  | { ok: false; resposta: Response };

function falhaFoto(status: number, mensagem: string): ResultadoFoto {
  return { ok: false, resposta: erro(status, mensagem) };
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
    return falhaFoto(
      400,
      "Foto inválida: esperado JPEG reduzido pelo navegador.",
    );
  }
  return { ok: true, foto: { tipo, bytes, tamanho: arquivo.size } };
}

export async function contextoPublico(
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");
  let medicaoUrl: string | null = null;
  if (env.MEDICAO_URL) {
    try {
      const u = new URL(env.MEDICAO_URL);
      if (u.protocol === "http:" || u.protocol === "https:") medicaoUrl = u.origin;
    } catch {
      medicaoUrl = null;
    }
  }
  return json({
    protocolo: chamado.protocolo,
    tecnologia: chamado.tecnologia,
    status: chamado.status,
    medicaoUrl,
  });
}

/**
 * Acompanhamento do cliente (somente leitura pelo token): status atual,
 * datas de envio/fechamento e o diagnóstico já mostrado na tela de sucesso.
 */
export async function statusPublico(
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarStatusPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");

  const sub = await env.DB.prepare(
    "SELECT diagnostico_json, criado_em FROM submissoes WHERE chamado_id = ?",
  )
    .bind(chamado.id)
    .first<{ diagnostico_json: string | null; criado_em: string }>();
  const fec = await env.DB.prepare(
    "SELECT fechado_em FROM fechamentos WHERE chamado_id = ?",
  )
    .bind(chamado.id)
    .first<{ fechado_em: string }>();

  let diagnostico: unknown = null;
  if (sub?.diagnostico_json) {
    try {
      diagnostico = JSON.parse(sub.diagnostico_json) as unknown;
    } catch {
      diagnostico = null;
    }
  }

  return json({
    protocolo: chamado.protocolo,
    status: chamado.status,
    criadoEm: chamado.criadoEm,
    atualizadoEm: chamado.atualizadoEm,
    enviadoEm: sub?.criado_em ?? null,
    fechadoEm: fec?.fechado_em ?? null,
    diagnostico,
  });
}

/** Limites das regras a partir de env (%), com fallback aos padrões do piloto. */
function fracaoEnv(valor: string | undefined, padrao: number): number {
  const n = Number.parseFloat(valor ?? "");
  return Number.isFinite(n) && n >= 1 && n <= 99 ? n / 100 : padrao;
}

function lerLimites(env: Env): LimitesDiagnostico {
  return {
    caboMinimoFracaoPlano: fracaoEnv(env.LIMITE_CABO_PCT, LIMITES_PADRAO.caboMinimoFracaoPlano),
    wifiLadoMinimoFracaoCabo: fracaoEnv(env.LIMITE_WIFI_LADO_PCT, LIMITES_PADRAO.wifiLadoMinimoFracaoCabo),
    wifiComodoMinimoFracaoWifiLado: fracaoEnv(
      env.LIMITE_WIFI_COMODO_PCT,
      LIMITES_PADRAO.wifiComodoMinimoFracaoWifiLado,
    ),
  };
}

export async function enviarSubmissao(
  request: Request,
  env: Env,
  token: string,
  ctx?: ExecutionContext,
): Promise<Response> {
  const chamado = await buscarPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");

  const tamanhoCorpo = Number(request.headers.get("content-length") || 0);
  if (tamanhoCorpo > MAX_CORPO_ENVIO_BYTES) {
    return erro(413, "Envio muito grande.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return erro(400, "Envio inválido.");
  }

  const dadosBrutos = form.get("dados");
  if (typeof dadosBrutos !== "string") {
    return erro(400, "Dados do formulário ausentes.");
  }
  let dadosJson: Record<string, unknown>;
  try {
    dadosJson = JSON.parse(dadosBrutos) as Record<string, unknown>;
  } catch {
    return erro(400, "Dados do formulário inválidos.");
  }

  if (
    dadosJson.consentimentoAceito !== true ||
    dadosJson.consentimentoVersao !== CONSENTIMENTO_VERSAO
  ) {
    return erro(400, "É preciso aceitar o consentimento para enviar.");
  }
  if (!pertenceA(dadosJson.sintoma, SINTOMAS)) {
    return erro(400, "Sintoma inválido.");
  }
  if (!pertenceA(dadosJson.desdeQuando, DESDE_QUANDO)) {
    return erro(400, "Informe desde quando o problema acontece.");
  }
  if (!pertenceA(dadosJson.horario, HORARIOS)) {
    return erro(400, "Informe em que horário o problema acontece.");
  }
  const afetaTodos = simNaoNaoSeiParaInteiro(dadosJson.afetaTodos);
  if (afetaTodos === undefined) return erro(400, "Informe se afeta todos os aparelhos.");
  const jaReiniciou = simNaoNaoSeiParaInteiro(dadosJson.jaReiniciou);
  if (jaReiniciou === undefined) return erro(400, "Informe se já reiniciou os equipamentos.");
  if (!pertenceA(dadosJson.luzVermelhaLos, LUZ_LOS)) {
    return erro(400, "Informe se há luz vermelha (LOS) na ONU.");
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
    if (!resultado.ok) return resultado.resposta;
    if (resultado.foto.tamanho > 0) fotos.push(resultado.foto);
  }

  const testesValidados = validarTestes(form.get("testes"));
  if (!Array.isArray(testesValidados)) return testesValidados;
  const testes = testesValidados;

  // Snapshot de equipamento do provedor (coleta automática), se houver.
  const equipRows = await env.DB.prepare(
    "SELECT tipo, sinal_dbm, nivel_optico_dbm, los FROM equipamentos_snapshot WHERE codigo_contrato = ?",
  )
    .bind(chamado.codigoContrato)
    .all<{
      tipo: string;
      sinal_dbm: number | null;
      nivel_optico_dbm: number | null;
      los: number | null;
    }>();
  const equipPreferido = chamado.tecnologia === "radio" ? "radio" : "olt";
  const equipRow =
    equipRows.results.find((e) => e.tipo === equipPreferido) ?? equipRows.results[0] ?? null;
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
  const diagnostico = diagnosticar(
    {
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
    },
    lerLimites(env),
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
  const whatsappUrl = montarLinkWhatsApp(env.WHATSAPP_NUMBER, resumoTexto);

  // Um link só pode ser enviado uma vez.
  const atual = await env.DB.prepare(
    "SELECT status FROM chamados WHERE id = ?",
  )
    .bind(chamado.id)
    .first<{ status: string }>();
  if (!atual) return erro(404, "Link inválido ou expirado.");
  if (atual.status !== "aguardando") {
    return erro(409, "Este chamado já foi enviado. Se precisar corrigir algo, avise o atendimento.");
  }

  const agora = agoraIso();
  const chaves: { tipo: string; chave: string; tamanho: number }[] = [];

  try {
    for (const foto of fotos) {
      const chave = `${chamado.id}/${crypto.randomUUID()}.jpg`;
      await env.PHOTOS.put(chave, foto.bytes, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      chaves.push({ tipo: foto.tipo, chave, tamanho: foto.tamanho });
    }
  } catch {
    await Promise.allSettled(chaves.map((c) => env.PHOTOS.delete(c.chave)));
    return erro(500, "Não foi possível guardar a foto. Tente novamente.");
  }

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO submissoes
         (chamado_id, sintoma, desde_quando, horario, afeta_todos,
          ja_reiniciou, luz_vermelha_los, consentimento, consentimento_versao,
          diagnostico_json, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    ).bind(
      chamado.id,
      dados.sintoma,
      dados.desdeQuando,
      dados.horario,
      dados.afetaTodos,
      dados.jaReiniciou,
      dados.luzVermelhaLos,
      CONSENTIMENTO_VERSAO,
      JSON.stringify(diagnostico),
      agora,
    ),
  ];
  for (const foto of chaves) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO fotos (chamado_id, tipo, r2_key, content_type, tamanho_bytes, criado_em)
         VALUES (?, ?, ?, 'image/jpeg', ?, ?)`,
      ).bind(chamado.id, foto.tipo, foto.chave, foto.tamanho, agora),
    );
  }
  for (const teste of testes) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO resultados_testes
           (chamado_id, tipo, download_mbps, upload_mbps, latencia_ms,
            jitter_ms, fora_da_rede, asn_origem, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        chamado.id,
        teste.tipo,
        teste.downloadMbps,
        teste.uploadMbps,
        teste.latenciaMs,
        teste.jitterMs,
        teste.foraRede ? 1 : 0,
        teste.asnOrigem,
        agora,
      ),
    );
  }
  statements.push(
    env.DB.prepare(
      "UPDATE chamados SET status = 'enviado', atualizado_em = ? WHERE id = ?",
    ).bind(agora, chamado.id),
  );

  try {
    await env.DB.batch(statements);
  } catch {
    await Promise.allSettled(chaves.map((c) => env.PHOTOS.delete(c.chave)));
    return erro(500, "Não foi possível registrar o envio. Tente novamente.");
  }

  // Alertas opcionais ao provedor (webhook/e-mail/WhatsApp): best-effort,
  // o chamado já foi gravado e a resposta não espera a entrega.
  await notificarNovoChamado(env, ctx, {
    protocolo: chamado.protocolo,
    tecnologia: chamado.tecnologia,
    codigoDiagnostico: diagnostico.codigo,
    confianca: diagnostico.confianca,
    criadoEm: agora,
  });

  return json(
    {
      protocolo: chamado.protocolo,
      status: "enviado",
      criadoEm: agora,
      diagnostico,
      resumoTexto,
      whatsappUrl,
    },
    201,
  );
}
