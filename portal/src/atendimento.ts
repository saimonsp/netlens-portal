import { identidadeAtendente } from "./auth";
import { DIAS_RETENCAO } from "./config";
import type { Env } from "./env";
import {
  PRIORIDADES,
  agoraIso,
  erro,
  gerarProtocolo,
  gerarToken,
  hashToken,
  isoDaquiPorHoras,
  json,
  prazoSlaIso,
} from "./util";

const TOKEN_VALIDADE_HORAS = 48;
const CODIGO_CONTRATO_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export interface ChamadoResumo {
  id: number;
  protocolo: string;
  codigoContrato: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  bairro: string | null;
  responsavel: string | null;
  prioridade: string;
  prazoAtendimentoEm: string | null;
  status: string;
  criadoEm: string;
  atualizadoEm: string;
  tokenExpiraEm: string;
  temFotos: boolean;
  fotosCount: number;
}

// Autenticação do atendente: ver src/auth.ts (sessão de login próprio,
// DEV_MODE local e Access com e-mail cadastrado). exigirAtendente foi para lá.

interface ChamadoRow {
  id: number;
  protocolo: string;
  codigo_contrato: string;
  tecnologia: string;
  plano_download_mbps: number | null;
  bairro: string | null;
  responsavel: string | null;
  prioridade: string;
  prazo_atendimento_em: string | null;
  status: string;
  criado_em: string;
  atualizado_em: string;
  token_expira_em: string;
  fotos_count: number;
}

function paraResumo(row: ChamadoRow): ChamadoResumo {
  const fotosCount = row.fotos_count ?? 0;
  return {
    id: row.id,
    protocolo: row.protocolo,
    codigoContrato: row.codigo_contrato,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.plano_download_mbps,
    bairro: row.bairro,
    responsavel: row.responsavel,
    prioridade: row.prioridade || "normal",
    prazoAtendimentoEm: row.prazo_atendimento_em,
    status: row.status,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
    tokenExpiraEm: row.token_expira_em,
    temFotos: fotosCount > 0,
    fotosCount,
  };
}

const COLUNAS =
  "id, protocolo, codigo_contrato, tecnologia, plano_download_mbps, bairro, responsavel, prioridade, prazo_atendimento_em, status, criado_em, atualizado_em, token_expira_em, " +
  "(SELECT COUNT(*) FROM fotos WHERE fotos.chamado_id = chamados.id) AS fotos_count";

/** E-mail do atendente logado (Cloudflare Access), quando presente. */
function emailDoAtendente(request: Request): string | null {
  const email = request.headers.get("CF-Access-Authenticated-User-Email")?.trim();
  return email ? email : null;
}

/** Registra ação do atendente (nunca derruba o fluxo principal). */
async function registrarAuditoria(
  env: Env,
  request: Request,
  acao: string,
  chamadoId: number | null,
  detalhe?: string,
): Promise<void> {
  try {
    const identidade = await identidadeAtendente(request, env).catch(() => null);
    const atendente = identidade?.email ?? emailDoAtendente(request) ?? "local-dev";
    await env.DB.prepare(
      "INSERT INTO auditoria (atendente, acao, chamado_id, detalhe, criado_em) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(atendente, acao, chamadoId, detalhe ?? null, agoraIso())
      .run();
  } catch {
    // Auditoria é apoio: falha nela não pode quebrar o atendimento.
  }
}

/** Texto curto opcional: null se ausente/vazio; undefined se inválido. */
function lerTextoOpcional(valor: unknown, maximo = 80): string | null | undefined {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string") return undefined;
  const limpo = valor.trim();
  if (limpo.length < 1 || limpo.length > maximo || /[\u0000-\u001F\u007F]/.test(limpo)) {
    return undefined;
  }
  return limpo;
}

export async function criarChamado(
  request: Request,
  env: Env,
): Promise<Response> {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }

  const dados = corpo as Record<string, unknown>;
  const codigoContrato = String(dados.codigoContrato ?? "").trim();
  const tecnologia = String(dados.tecnologia ?? "").trim();
  const planoBruto = dados.planoDownloadMbps;

  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return erro(
      400,
      "Código do contrato inválido (use letras, números, ponto, hífen ou underscore; até 64 caracteres).",
    );
  }
  if (tecnologia !== "fibra" && tecnologia !== "radio") {
    return erro(400, "Tecnologia deve ser 'fibra' ou 'radio'.");
  }

  let planoDownloadMbps: number | null = null;
  if (planoBruto !== undefined && planoBruto !== null && planoBruto !== "") {
    const n = Number(planoBruto);
    if (!Number.isInteger(n) || n < 1 || n > 10000) {
      return erro(400, "Velocidade do plano deve ser um inteiro entre 1 e 10000 Mbps.");
    }
    planoDownloadMbps = n;
  }

  // Bairro é opcional, mas quando informado vira a chave geográfica dos
  // problemas (bolsões de LOS/queda). Texto curto, sem caracteres de controle.
  let bairro: string | null = null;
  const bairroBruto = dados.bairro;
  if (bairroBruto !== undefined && bairroBruto !== null && bairroBruto !== "") {
    if (typeof bairroBruto !== "string") {
      return erro(400, "Bairro inválido.");
    }
    const limpo = bairroBruto.trim();
    if (limpo.length < 1 || limpo.length > 80 || /[\u0000-\u001F\u007F]/.test(limpo)) {
      return erro(400, "Bairro inválido (até 80 caracteres).");
    }
    bairro = limpo;
  }

  const responsavelLido = lerTextoOpcional(dados.responsavel);
  if (responsavelLido === undefined) {
    return erro(400, "Responsável inválido (até 80 caracteres).");
  }
  const responsavel =
    responsavelLido ?? (await identidadeAtendente(request, env))?.email ?? null;

  let prioridade: string = "normal";
  const prioridadeBruta = dados.prioridade;
  if (prioridadeBruta !== undefined && prioridadeBruta !== null && prioridadeBruta !== "") {
    if (
      typeof prioridadeBruta !== "string" ||
      !(PRIORIDADES as readonly string[]).includes(prioridadeBruta)
    ) {
      return erro(400, "Prioridade deve ser baixa, normal, alta ou urgente.");
    }
    prioridade = prioridadeBruta;
  }

  const token = gerarToken();
  const tokenHash = await hashToken(token);
  const agora = agoraIso();

  // Protocolo aleatório: em colisão (raríssima), tenta de novo.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const protocolo = gerarProtocolo();
    const prazoAtendimentoEm = prazoSlaIso(agora, prioridade);
    try {
      const resultado = await env.DB.prepare(
        `INSERT INTO chamados
           (protocolo, codigo_contrato, tecnologia, plano_download_mbps, bairro,
             responsavel, prioridade, prazo_atendimento_em,
             token_hash, token_expira_em, status, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aguardando', ?, ?)`,
      )
        .bind(
          protocolo,
          codigoContrato,
          tecnologia,
          planoDownloadMbps,
          bairro,
          responsavel,
          prioridade,
          prazoAtendimentoEm,
          tokenHash,
          isoDaquiPorHoras(TOKEN_VALIDADE_HORAS),
          agora,
          agora,
        )
        .run();
      if (resultado.success) {
        await registrarAuditoria(env, request, "criar", Number(resultado.meta.last_row_id), protocolo);
        const url = new URL(request.url);
        return json(
          {
            id: resultado.meta.last_row_id,
            protocolo,
            codigoContrato,
            tecnologia,
            planoDownloadMbps,
            bairro,
            responsavel,
            prioridade,
            prazoAtendimentoEm,
            temFotos: false,
            fotosCount: 0,
            status: "aguardando",
            criadoEm: agora,
            tokenExpiraEm: isoDaquiPorHoras(TOKEN_VALIDADE_HORAS),
            link: `${url.origin}/c/${token}`,
          },
          201,
        );
      }
    } catch {
      // UNIQUE em protocolo/token_hash: tenta outro protocolo.
    }
  }
  return erro(500, "Não foi possível criar o chamado. Tente novamente.");
}

/**
 * Lista com filtros e paginação server-side (?limite, ?deslocamento,
 * ?busca, ?status=aguardando|enviado|fechado|expirado, ?tecnologia).
 * Sem parâmetros, mantém o comportamento histórico (mais recentes, máx. 200).
 */
export async function listarChamados(env: Env, url?: URL): Promise<Response> {
  const params = url?.searchParams;
  const limiteBruto = Number.parseInt(params?.get("limite") ?? "", 10);
  const limite = Number.isInteger(limiteBruto) ? Math.min(500, Math.max(1, limiteBruto)) : 200;
  const deslocBruto = Number.parseInt(params?.get("deslocamento") ?? "", 10);
  const deslocamento = Number.isInteger(deslocBruto) && deslocBruto > 0 ? deslocBruto : 0;

  const condicoes: string[] = [];
  const binds: unknown[] = [];
  const busca = params?.get("busca")?.trim();
  if (busca) {
    condicoes.push("(protocolo LIKE ? OR codigo_contrato LIKE ?)");
    binds.push(`%${busca}%`, `%${busca}%`);
  }
  const tecnologia = params?.get("tecnologia");
  if (tecnologia) {
    if (tecnologia !== "fibra" && tecnologia !== "radio") {
      return erro(400, "Tecnologia deve ser 'fibra' ou 'radio'.");
    }
    condicoes.push("tecnologia = ?");
    binds.push(tecnologia);
  }
  const status = params?.get("status");
  if (status) {
    const agora = new Date().toISOString();
    if (status === "expirado") {
      condicoes.push("(status = 'aguardando' AND token_expira_em <= ?)");
      binds.push(agora);
    } else if (status === "aguardando") {
      condicoes.push("(status = 'aguardando' AND token_expira_em > ?)");
      binds.push(agora);
    } else if (status === "enviado" || status === "fechado") {
      condicoes.push("status = ?");
      binds.push(status);
    } else {
      return erro(400, "Status deve ser aguardando, enviado, fechado ou expirado.");
    }
  }

  const onde = condicoes.length ? `WHERE ${condicoes.join(" AND ")}` : "";
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM chamados ${onde}`)
    .bind(...binds)
    .first<{ n: number }>();
  const { results } = await env.DB.prepare(
    `SELECT ${COLUNAS} FROM chamados ${onde} ORDER BY criado_em DESC LIMIT ? OFFSET ?`,
  )
    .bind(...binds, limite, deslocamento)
    .all<ChamadoRow>();
  return json({
    chamados: results.map(paraResumo),
    total: totalRow?.n ?? results.length,
    limite,
    deslocamento,
  });
}

function inteiroParaSimNaoNaoSei(valor: number | null): string {
  if (valor === 1) return "sim";
  if (valor === 0) return "nao";
  return "nao_sei";
}

export async function detalharChamado(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT ${COLUNAS} FROM chamados WHERE id = ?`,
  )
    .bind(id)
    .first<ChamadoRow>();
  if (!row) return erro(404, "Chamado não encontrado.");
  await registrarAuditoria(env, request, "ver_detalhe", id);

  const sub = await env.DB.prepare(
    `SELECT sintoma, desde_quando, horario, afeta_todos, ja_reiniciou,
            luz_vermelha_los, diagnostico_json, criado_em
       FROM submissoes WHERE chamado_id = ?`,
  )
    .bind(id)
    .first<{
      sintoma: string;
      desde_quando: string;
      horario: string;
      afeta_todos: number | null;
      ja_reiniciou: number | null;
      luz_vermelha_los: string;
      diagnostico_json: string | null;
      criado_em: string;
    }>();

  const fotosResult = await env.DB.prepare(
    `SELECT id, tipo, content_type, tamanho_bytes, criado_em
       FROM fotos WHERE chamado_id = ? ORDER BY tipo`,
  )
    .bind(id)
    .all<{
      id: number;
      tipo: string;
      content_type: string;
      tamanho_bytes: number;
      criado_em: string;
    }>();

  const testesResult = await env.DB.prepare(
    `SELECT tipo, download_mbps, upload_mbps, latencia_ms, jitter_ms,
            fora_da_rede, asn_origem
       FROM resultados_testes WHERE chamado_id = ?
       ORDER BY CASE tipo WHEN 'cabo' THEN 0 WHEN 'wifi_lado' THEN 1 ELSE 2 END`,
  )
    .bind(id)
    .all<{
      tipo: string;
      download_mbps: number;
      upload_mbps: number;
      latencia_ms: number;
      jitter_ms: number;
      fora_da_rede: number;
      asn_origem: number | null;
    }>();

  const fec = await env.DB.prepare(
    `SELECT causa_real, numero_mensagens, resumo_ajudou, fechado_em
       FROM fechamentos WHERE chamado_id = ?`,
  )
    .bind(id)
    .first<{
      causa_real: string;
      numero_mensagens: number;
      resumo_ajudou: string;
      fechado_em: string;
    }>();

  const equipRes = await env.DB.prepare(
    `SELECT tipo, sinal_dbm, nivel_optico_dbm, los, modelo, uptime_seg,
            clientes_wifi, canal_wifi, atualizado_em
       FROM equipamentos_snapshot WHERE codigo_contrato = ?`,
  )
    .bind(row.codigo_contrato)
    .all<{
      tipo: string;
      sinal_dbm: number | null;
      nivel_optico_dbm: number | null;
      los: number | null;
      modelo: string | null;
      uptime_seg: number | null;
      clientes_wifi: number | null;
      canal_wifi: number | null;
      atualizado_em: string;
    }>();
  const tipoPreferido = row.tecnologia === "radio" ? "radio" : "olt";
  const equipRow =
    equipRes.results.find((e) => e.tipo === tipoPreferido) ?? equipRes.results[0] ?? null;

  return json({
    chamado: paraResumo(row),
    equipamento: equipRow
      ? {
          tipo: equipRow.tipo,
          sinalDbm: equipRow.sinal_dbm,
          nivelOpticoDbm: equipRow.nivel_optico_dbm,
          losRemoto: equipRow.los === 1,
          modelo: equipRow.modelo,
          uptimeSeg: equipRow.uptime_seg,
          clientesWifi: equipRow.clientes_wifi,
          canalWifi: equipRow.canal_wifi,
          atualizadoEm: equipRow.atualizado_em,
        }
      : null,
    fechamento: fec
      ? {
          causaReal: fec.causa_real,
          numeroMensagens: fec.numero_mensagens,
          resumoAjudou: fec.resumo_ajudou,
          fechadoEm: fec.fechado_em,
        }
      : null,
    testes: testesResult.results.map((t) => ({
      tipo: t.tipo,
      downloadMbps: t.download_mbps,
      uploadMbps: t.upload_mbps,
      latenciaMs: t.latencia_ms,
      jitterMs: t.jitter_ms,
      foraRede: t.fora_da_rede === 1,
      asnOrigem: t.asn_origem,
    })),
    submissao: sub
      ? {
          sintoma: sub.sintoma,
          desdeQuando: sub.desde_quando,
          horario: sub.horario,
          afetaTodos: inteiroParaSimNaoNaoSei(sub.afeta_todos),
          jaReiniciou: inteiroParaSimNaoNaoSei(sub.ja_reiniciou),
          luzVermelhaLos: sub.luz_vermelha_los,
          diagnostico: sub.diagnostico_json
            ? (JSON.parse(sub.diagnostico_json) as unknown)
            : null,
          criadoEm: sub.criado_em,
        }
      : null,
    fotos: fotosResult.results.map((f) => ({
      id: f.id,
      tipo: f.tipo,
      tamanhoBytes: f.tamanho_bytes,
      criadoEm: f.criado_em,
    })),
  });
}

/** Foto privada: só sai por esta rota, atrás do Cloudflare Access. */
export async function obterFotoDoChamado(
  request: Request,
  env: Env,
  chamadoId: number,
  fotoId: number,
): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT r2_key, content_type FROM fotos WHERE id = ? AND chamado_id = ?",
  )
    .bind(fotoId, chamadoId)
    .first<{ r2_key: string; content_type: string }>();
  if (!row) return erro(404, "Foto não encontrada.");
  await registrarAuditoria(env, request, "ver_foto", chamadoId, `foto ${fotoId}`);

  const objeto = await env.PHOTOS.get(row.r2_key);
  if (!objeto) return erro(404, "Foto não encontrada.");

  const headers = new Headers();
  objeto.writeHttpMetadata(headers);
  headers.set("content-type", row.content_type || "image/jpeg");
  headers.set("cache-control", "private, no-store");
  headers.set("content-disposition", "inline");
  return new Response(objeto.body, { headers });
}

const CAUSAS_REAIS = [
  "FIBRA-01",
  "APAR-01",
  "ENTR-01",
  "WIFI-01",
  "WIFI-02",
  "RADIO-01",
  "INC-01",
  "outra",
  "nao_identificada",
] as const;
const RESUMO_AJUDOU = ["sim", "parcial", "nao"] as const;

/** Fecha (ou atualiza o fechamento de) um chamado. */
export async function salvarFechamento(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const existente = await env.DB.prepare("SELECT id FROM chamados WHERE id = ?")
    .bind(chamadoId)
    .first<{ id: number }>();
  if (!existente) return erro(404, "Chamado não encontrado.");

  let corpoJson: Record<string, unknown>;
  try {
    corpoJson = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }

  const causaReal = String(corpoJson.causaReal ?? "");
  if (!(CAUSAS_REAIS as readonly string[]).includes(causaReal)) {
    return erro(400, "Causa real inválida.");
  }
  const numeroMensagens = Number(corpoJson.numeroMensagens);
  if (!Number.isInteger(numeroMensagens) || numeroMensagens < 0 || numeroMensagens > 100000) {
    return erro(400, "Número de mensagens deve ser um inteiro entre 0 e 100000.");
  }
  const resumoAjudou = String(corpoJson.resumoAjudou ?? "");
  if (!(RESUMO_AJUDOU as readonly string[]).includes(resumoAjudou)) {
    return erro(400, "Informe se o resumo ajudou: sim, parcial ou nao.");
  }

  const agora = agoraIso();
  try {
    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO fechamentos
           (chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(chamado_id) DO UPDATE SET
           causa_real = excluded.causa_real,
           numero_mensagens = excluded.numero_mensagens,
           resumo_ajudou = excluded.resumo_ajudou,
           fechado_em = excluded.fechado_em`,
      ).bind(chamadoId, causaReal, numeroMensagens, resumoAjudou, agora),
      env.DB.prepare(
        "UPDATE chamados SET status = 'fechado', atualizado_em = ? WHERE id = ?",
      ).bind(agora, chamadoId),
    ];
    // Quem fechou vira o responsável registrado (quando vem do Access).
    const email = (await identidadeAtendente(request, env))?.email ?? null;
    if (email) {
      statements.push(
        env.DB.prepare("UPDATE chamados SET responsavel = ? WHERE id = ?").bind(email, chamadoId),
      );
    }
    await env.DB.batch(statements);
  } catch {
    return erro(500, "Não foi possível salvar o fechamento.");
  }

  await registrarAuditoria(env, request, "fechar", chamadoId, causaReal);
  return json({
    chamadoId,
    causaReal,
    numeroMensagens,
    resumoAjudou,
    fechadoEm: agora,
    status: "fechado",
  });
}

/** Atualiza responsável/prioridade (e recalcula o prazo de SLA da criação). */
export async function atribuirChamado(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const atual = await env.DB.prepare(
    "SELECT id, criado_em, responsavel, prioridade FROM chamados WHERE id = ?",
  )
    .bind(chamadoId)
    .first<{ id: number; criado_em: string; responsavel: string | null; prioridade: string }>();
  if (!atual) return erro(404, "Chamado não encontrado.");

  let corpoJson: Record<string, unknown>;
  try {
    corpoJson = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }

  const temResponsavel = "responsavel" in corpoJson;
  const responsavelLido = temResponsavel ? lerTextoOpcional(corpoJson.responsavel) : atual.responsavel;
  if (responsavelLido === undefined) {
    return erro(400, "Responsável inválido (até 80 caracteres).");
  }

  let prioridade = atual.prioridade || "normal";
  const prioridadeBruta = corpoJson.prioridade;
  const temPrioridade =
    prioridadeBruta !== undefined && prioridadeBruta !== null && prioridadeBruta !== "";
  if (temPrioridade) {
    if (
      typeof prioridadeBruta !== "string" ||
      !(PRIORIDADES as readonly string[]).includes(prioridadeBruta)
    ) {
      return erro(400, "Prioridade deve ser baixa, normal, alta ou urgente.");
    }
    prioridade = prioridadeBruta;
  }
  if (!temResponsavel && !temPrioridade) {
    return erro(400, "Informe o responsável ou a prioridade.");
  }

  const prazoAtendimentoEm = prazoSlaIso(atual.criado_em, prioridade);
  await env.DB.prepare(
    "UPDATE chamados SET responsavel = ?, prioridade = ?, prazo_atendimento_em = ? WHERE id = ?",
  )
    .bind(responsavelLido, prioridade, prazoAtendimentoEm, chamadoId)
    .run();

  await registrarAuditoria(env, request, "atribuir", chamadoId, prioridade);
  return json({
    chamadoId,
    responsavel: responsavelLido,
    prioridade,
    prazoAtendimentoEm,
  });
}

/**
 * Gera um link novo (48h) para chamado ainda não enviado — substitui o
 * token atual, invalidando o link anterior/expirado.
 */
export async function gerarNovoLink(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const atual = await env.DB.prepare(
    "SELECT id, protocolo, status FROM chamados WHERE id = ?",
  )
    .bind(chamadoId)
    .first<{ id: number; protocolo: string; status: string }>();
  if (!atual) return erro(404, "Chamado não encontrado.");
  if (atual.status !== "aguardando") {
    return erro(409, "Este chamado já foi enviado e não aceita novo link.");
  }
  const token = gerarToken();
  const expiraEm = isoDaquiPorHoras(TOKEN_VALIDADE_HORAS);
  await env.DB.prepare(
    "UPDATE chamados SET token_hash = ?, token_expira_em = ?, atualizado_em = ? WHERE id = ?",
  )
    .bind(await hashToken(token), expiraEm, agoraIso(), chamadoId)
    .run();
  await registrarAuditoria(env, request, "novo_link", chamadoId, atual.protocolo);
  const url = new URL(request.url);
  return json({
    chamadoId,
    protocolo: atual.protocolo,
    link: `${url.origin}/c/${token}`,
    tokenExpiraEm: expiraEm,
  });
}

/**
 * Sugestão de plano/bairro para um contrato já conhecido (snapshot do
 * coletor ou último chamado) — preenche o formulário de novo chamado.
 */
export async function sugerirContrato(
  env: Env,
  codigoContrato: string,
): Promise<Response> {
  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return erro(400, "Código do contrato inválido.");
  }
  const snap = await env.DB.prepare(
    "SELECT plano_mbps, bairro FROM equipamentos_snapshot WHERE codigo_contrato = ? ORDER BY atualizado_em DESC LIMIT 1",
  )
    .bind(codigoContrato)
    .first<{ plano_mbps: number | null; bairro: string | null }>();
  if (snap && (snap.plano_mbps !== null || snap.bairro)) {
    return json({
      encontrado: true,
      fonte: "equipamento",
      planoMbps: snap.plano_mbps,
      bairro: snap.bairro,
    });
  }
  const ultimo = await env.DB.prepare(
    "SELECT plano_download_mbps, bairro, tecnologia, prioridade FROM chamados WHERE codigo_contrato = ? ORDER BY criado_em DESC LIMIT 1",
  )
    .bind(codigoContrato)
    .first<{
      plano_download_mbps: number | null;
      bairro: string | null;
      tecnologia: string;
      prioridade: string;
    }>();
  if (ultimo && (ultimo.plano_download_mbps !== null || ultimo.bairro)) {
    return json({
      encontrado: true,
      fonte: "ultimo_chamado",
      planoMbps: ultimo.plano_download_mbps,
      bairro: ultimo.bairro,
      tecnologia: ultimo.tecnologia,
      prioridade: ultimo.prioridade,
    });
  }
  return json({ encontrado: false, fonte: null, planoMbps: null, bairro: null });
}

function escaparCsv(valor: string | number | null | undefined): string {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  if (/[",\n\r]/.test(texto)) return `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

/** Exporta todos os chamados em CSV (uma linha por chamado). */
export async function exportarCsv(request: Request, env: Env): Promise<Response> {
  await registrarAuditoria(env, request, "exportar_csv", null);
  const { results: linhas } = await env.DB.prepare(
    `SELECT c.id AS chamado_id, c.protocolo, c.codigo_contrato, c.tecnologia, c.plano_download_mbps,
            c.bairro, c.responsavel, c.prioridade, c.prazo_atendimento_em, c.status, c.criado_em, c.token_expira_em,
            s.sintoma, s.desde_quando, s.horario, s.afeta_todos, s.ja_reiniciou,
            s.luz_vermelha_los, s.diagnostico_json,
            f.causa_real, f.numero_mensagens, f.resumo_ajudou, f.fechado_em
       FROM chamados c
       LEFT JOIN submissoes s ON s.chamado_id = c.id
       LEFT JOIN fechamentos f ON f.chamado_id = c.id
      ORDER BY c.criado_em ASC`,
  ).all<Record<string, string | number | null>>();

  const { results: testes } = await env.DB.prepare(
    `SELECT chamado_id, tipo, download_mbps, upload_mbps, latencia_ms,
            jitter_ms, fora_da_rede, asn_origem
       FROM resultados_testes`,
  ).all<{
    chamado_id: number;
    tipo: string;
    download_mbps: number;
    upload_mbps: number;
    latencia_ms: number;
    jitter_ms: number;
    fora_da_rede: number;
    asn_origem: number | null;
  }>();
  // Mapa chamado_id -> tipo -> linha de teste. Os ids internos só indexam aqui.
  const testePorChamado = new Map<number, Map<string, (typeof testes)[number]>>();
  for (const t of testes) {
    if (!testePorChamado.has(t.chamado_id)) testePorChamado.set(t.chamado_id, new Map());
    testePorChamado.get(t.chamado_id)!.set(t.tipo, t);
  }

  const coluna = (
    map: Map<string, (typeof testes)[number]> | undefined,
    tipo: string,
    campo: "download_mbps" | "upload_mbps" | "latencia_ms" | "jitter_ms" | "fora_da_rede" | "asn_origem",
  ): string | number => {
    const t = map?.get(tipo);
    if (!t) return "";
    if (campo === "fora_da_rede") return t.fora_da_rede === 1 ? "sim" : "nao";
    return t[campo] ?? "";
  };
  const simNao = (v: number | null, temSubmissao: boolean): string =>
    !temSubmissao ? "" : v === 1 ? "sim" : v === 0 ? "nao" : "nao_sei";

  const cabecalho = [
    "protocolo", "codigo_contrato", "tecnologia", "plano_download_mbps", "bairro", "responsavel", "prioridade", "prazo_atendimento_em", "status",
    "criado_em", "token_expira_em",
    "sintoma", "desde_quando", "horario", "afeta_todos", "ja_reiniciou", "luz_vermelha_los",
    "diagnostico_codigo", "diagnostico_confianca",
    "cabo_download_mbps", "cabo_upload_mbps", "cabo_latencia_ms", "cabo_jitter_ms", "cabo_fora_rede", "cabo_asn_origem",
    "wifi_lado_download_mbps", "wifi_lado_upload_mbps", "wifi_lado_latencia_ms", "wifi_lado_jitter_ms", "wifi_lado_fora_rede", "wifi_lado_asn_origem",
    "wifi_comodo_download_mbps", "wifi_comodo_upload_mbps", "wifi_comodo_latencia_ms", "wifi_comodo_jitter_ms", "wifi_comodo_fora_rede", "wifi_comodo_asn_origem",
    "causa_real", "numero_mensagens", "resumo_ajudou", "fechado_em",
  ];

  const linhasCsv = linhas.map((r) => {
    let diagCodigo = "";
    let diagConfianca = "";
    const temSubmissao = r.sintoma !== null && r.sintoma !== undefined;
    if (typeof r.diagnostico_json === "string" && r.diagnostico_json) {
      try {
        const d = JSON.parse(r.diagnostico_json) as { codigo?: string; confianca?: string };
        diagCodigo = d.codigo ?? "";
        diagConfianca = d.confianca ?? "";
      } catch {
        diagCodigo = "";
      }
    }
    const mapa = testePorChamado.get(Number(r.chamado_id));
    return [
      r.protocolo, r.codigo_contrato, r.tecnologia, r.plano_download_mbps, r.bairro ?? "", r.responsavel ?? "", r.prioridade ?? "", r.prazo_atendimento_em ?? "", r.status,
      r.criado_em, r.token_expira_em,
      r.sintoma ?? "", r.desde_quando ?? "", r.horario ?? "",
      simNao(r.afeta_todos as number | null, temSubmissao),
      simNao(r.ja_reiniciou as number | null, temSubmissao),
      r.luz_vermelha_los ?? "",
      diagCodigo, diagConfianca,
      coluna(mapa, "cabo", "download_mbps"), coluna(mapa, "cabo", "upload_mbps"),
      coluna(mapa, "cabo", "latencia_ms"), coluna(mapa, "cabo", "jitter_ms"),
      coluna(mapa, "cabo", "fora_da_rede"), coluna(mapa, "cabo", "asn_origem"),
      coluna(mapa, "wifi_lado", "download_mbps"), coluna(mapa, "wifi_lado", "upload_mbps"),
      coluna(mapa, "wifi_lado", "latencia_ms"), coluna(mapa, "wifi_lado", "jitter_ms"),
      coluna(mapa, "wifi_lado", "fora_da_rede"), coluna(mapa, "wifi_lado", "asn_origem"),
      coluna(mapa, "wifi_comodo", "download_mbps"), coluna(mapa, "wifi_comodo", "upload_mbps"),
      coluna(mapa, "wifi_comodo", "latencia_ms"), coluna(mapa, "wifi_comodo", "jitter_ms"),
      coluna(mapa, "wifi_comodo", "fora_da_rede"), coluna(mapa, "wifi_comodo", "asn_origem"),
      r.causa_real ?? "", r.numero_mensagens ?? "", r.resumo_ajudou ?? "", r.fechado_em ?? "",
    ].map(escaparCsv).join(",");
  });

  const csv = "﻿" + [cabecalho.join(","), ...linhasCsv].join("\r\n") + "\r\n";
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="chamados-netlens.csv"',
      "cache-control": "no-store",
    },
  });
}

/** Valida o token do link do cliente. Não revela se existe ou expirou. */
export async function buscarPorToken(
  env: Env,
  token: string,
): Promise<{
  id: number;
  protocolo: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  status: string;
  codigoContrato: string;
} | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT id, protocolo, tecnologia, plano_download_mbps AS planoDownloadMbps, token_expira_em, status, codigo_contrato
       FROM chamados WHERE token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{
      id: number;
      protocolo: string;
      tecnologia: string;
      planoDownloadMbps: number | null;
      token_expira_em: string;
      status: string;
      codigo_contrato: string;
    }>();
  if (!row) return null;
  if (new Date(row.token_expira_em).getTime() <= Date.now()) return null;
  return {
    id: row.id,
    protocolo: row.protocolo,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.planoDownloadMbps,
    status: row.status,
    codigoContrato: row.codigo_contrato,
  };
}

const TIPOS_EQUIPAMENTO = ["olt", "radio", "roteador", "gw"] as const;

/** Número opcional em faixa: null se ausente; undefined se inválido. */
function numeroOpcional(valor: unknown, minimo: number, maximo: number): number | null | undefined {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor < minimo || valor > maximo) {
    return undefined;
  }
  return valor;
}

/** Inteiro opcional em faixa: null se ausente; undefined se inválido. */
function inteiroOpcional(valor: unknown, minimo: number, maximo: number): number | null | undefined {
  const n = numeroOpcional(valor, minimo, maximo);
  if (n === null || n === undefined) return n;
  return Number.isInteger(n) ? n : undefined;
}

/**
 * Recebe snapshot de equipamento do coletor do provedor (rede local):
 * credenciais/MIBs ficam no coletor; aqui chega só o estado por contrato.
 * Autenticação: header x-netlens-secret == EQUIPAMENTOS_SECRET (fail-closed).
 */
export async function receberSnapshotEquipamento(
  request: Request,
  env: Env,
): Promise<Response> {
  const segredo = env.EQUIPAMENTOS_SECRET;
  if (!segredo) return erro(503, "Integração de equipamentos não configurada.");
  if (request.headers.get("x-netlens-secret") !== segredo) {
    return erro(401, "Não autorizado.");
  }

  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const dados = corpo as Record<string, unknown>;

  const contrato = String(dados.codigoContrato ?? "").trim();
  if (!CODIGO_CONTRATO_REGEX.test(contrato)) {
    return erro(400, "Código do contrato inválido.");
  }
  const tipo = String(dados.tipo ?? "");
  if (!(TIPOS_EQUIPAMENTO as readonly string[]).includes(tipo)) {
    return erro(400, "Tipo deve ser olt, radio, roteador ou gw.");
  }
  const sinalDbm = numeroOpcional(dados.sinalDbm, -120, 0);
  const nivelOpticoDbm = numeroOpcional(dados.nivelOpticoDbm, -45, 5);
  const uptimeSeg = inteiroOpcional(dados.uptimeSeg, 0, 100_000_000);
  const clientesWifi = inteiroOpcional(dados.clientesWifi, 0, 1000);
  const canalWifi = inteiroOpcional(dados.canalWifi, 1, 200);
  const planoMbps = inteiroOpcional(dados.planoMbps, 1, 10000);
  const bairro = lerTextoOpcional(dados.bairro);
  if (
    sinalDbm === undefined || nivelOpticoDbm === undefined || uptimeSeg === undefined ||
    clientesWifi === undefined || canalWifi === undefined || planoMbps === undefined ||
    bairro === undefined
  ) {
    return erro(400, "Valores numéricos de equipamento inválidos.");
  }
  let los: number | null = null;
  if (dados.los !== undefined && dados.los !== null) {
    if (typeof dados.los !== "boolean") return erro(400, "los deve ser true ou false.");
    los = dados.los ? 1 : 0;
  }
  const modelo = lerTextoOpcional(dados.modelo);
  const origem = lerTextoOpcional(dados.origem);
  if (modelo === undefined || origem === undefined) {
    return erro(400, "Modelo/origem inválidos (até 80 caracteres).");
  }

  const agora = agoraIso();
  await env.DB.prepare(
    `INSERT INTO equipamentos_snapshot
       (codigo_contrato, tipo, sinal_dbm, nivel_optico_dbm, los, modelo,
        uptime_seg, clientes_wifi, canal_wifi, plano_mbps, bairro, origem, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(codigo_contrato, tipo) DO UPDATE SET
       sinal_dbm = excluded.sinal_dbm,
       nivel_optico_dbm = excluded.nivel_optico_dbm,
       los = excluded.los,
       modelo = excluded.modelo,
       uptime_seg = excluded.uptime_seg,
       clientes_wifi = excluded.clientes_wifi,
       canal_wifi = excluded.canal_wifi,
       plano_mbps = excluded.plano_mbps,
       bairro = excluded.bairro,
       origem = excluded.origem,
       atualizado_em = excluded.atualizado_em`,
  )
    .bind(
      contrato, tipo, sinalDbm, nivelOpticoDbm, los, modelo,
      uptimeSeg, clientesWifi, canalWifi, planoMbps, bairro, origem ?? "coletor", agora,
    )
    .run();

  return json({ ok: true, codigoContrato: contrato, tipo, atualizadoEm: agora });
}

/**
 * Chamado para acompanhamento do cliente (somente leitura pelo token).
 * Link ainda não enviado e vencido continua inválido (nada é revelado);
 * depois do envio, o acompanhamento segue legível mesmo após as 48h —
 * quem tem o link já viu o diagnóstico na tela de sucesso.
 */
export async function buscarStatusPorToken(
  env: Env,
  token: string,
): Promise<ChamadoResumo | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT ${COLUNAS} FROM chamados WHERE token_hash = ?`,
  )
    .bind(tokenHash)
    .first<ChamadoRow>();
  if (!row) return null;
  if (
    row.status === "aguardando" &&
    new Date(row.token_expira_em).getTime() <= Date.now()
  ) {
    return null;
  }
  return paraResumo(row);
}

// ---- Analytics operacional (agregado no servidor) --------------------------
// A lista do painel é limitada e não traz diagnóstico/causa/mensagens; este
// endpoint agrega tudo no Worker para a administração enxergar acurácia das
// regras, gargalos de evidência, reincidência e bolsões por bairro.

function pct1(parte: number, total: number): number | null {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : null;
}

function media1(valores: number[]): number | null {
  if (!valores.length) return null;
  return Math.round((valores.reduce((a, b) => a + b, 0) / valores.length) * 10) / 10;
}

interface LinhaChamadoAnalytics {
  id: number;
  codigo_contrato: string;
  tecnologia: string;
  status: string;
  criado_em: string;
  token_expira_em: string;
  bairro: string | null;
  prioridade: string;
  prazo_atendimento_em: string | null;
}

interface LinhaSubmissaoAnalytics {
  chamado_id: number;
  sintoma: string;
  desde_quando: string;
  horario: string;
  luz_vermelha_los: string;
  diagnostico_json: string | null;
  criado_em: string;
}

interface LinhaFechamentoAnalytics {
  chamado_id: number;
  causa_real: string;
  numero_mensagens: number;
  resumo_ajudou: string;
  fechado_em: string;
}

export async function exportarAnalytics(env: Env): Promise<Response> {
  const agoraMs = Date.now();
  const corte7d = new Date(agoraMs - 7 * 86_400_000).toISOString();
  const [chamadosRes, subsRes, fecRes, testesRes, fotosRes, audRes] = await Promise.all([
    env.DB.prepare(
      "SELECT id, codigo_contrato, tecnologia, status, criado_em, token_expira_em, bairro, prioridade, prazo_atendimento_em FROM chamados",
    ).all<LinhaChamadoAnalytics>(),
    env.DB.prepare(
      "SELECT chamado_id, sintoma, desde_quando, horario, luz_vermelha_los, diagnostico_json, criado_em FROM submissoes",
    ).all<LinhaSubmissaoAnalytics>(),
    env.DB.prepare(
      "SELECT chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em FROM fechamentos",
    ).all<LinhaFechamentoAnalytics>(),
    env.DB.prepare(
      "SELECT chamado_id, tipo, fora_da_rede FROM resultados_testes",
    ).all<{ chamado_id: number; tipo: string; fora_da_rede: number }>(),
    env.DB.prepare(
      "SELECT chamado_id FROM fotos GROUP BY chamado_id",
    ).all<{ chamado_id: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM auditoria WHERE criado_em >= ?",
    )
      .bind(corte7d)
      .all<{ n: number }>(),
  ]);

  const chamados = chamadosRes.results;
  const digPorChamado = new Map<number, { codigo: string | null; confianca: string | null }>();
  const subPorChamado = new Map<number, LinhaSubmissaoAnalytics>();
  for (const s of subsRes.results) {
    subPorChamado.set(s.chamado_id, s);
    let codigo: string | null = null;
    let confianca: string | null = null;
    if (s.diagnostico_json) {
      try {
        const d = JSON.parse(s.diagnostico_json) as { codigo?: string; confianca?: string };
        codigo = d.codigo ?? null;
        confianca = d.confianca ?? null;
      } catch {
        codigo = null;
      }
    }
    digPorChamado.set(s.chamado_id, { codigo, confianca });
  }
  const fecPorChamado = new Map(fecRes.results.map((f) => [f.chamado_id, f]));
  const tiposPorChamado = new Map<number, Set<string>>();
  const foraRedeIds = new Set<number>();
  for (const t of testesRes.results) {
    if (!tiposPorChamado.has(t.chamado_id)) tiposPorChamado.set(t.chamado_id, new Set());
    tiposPorChamado.get(t.chamado_id)!.add(t.tipo);
    if (t.fora_da_rede === 1) foraRedeIds.add(t.chamado_id);
  }
  const comFotoIds = new Set(fotosRes.results.map((f) => f.chamado_id));

  const contar = (dist: Record<string, number>, chave: string) => {
    dist[chave] = (dist[chave] ?? 0) + 1;
  };
  const porStatus: Record<string, number> = {};
  const diagnosticoDist: Record<string, number> = {};
  const causaDist: Record<string, number> = {};
  const demanda = {
    sintoma: {} as Record<string, number>,
    horario: {} as Record<string, number>,
    desdeQuando: {} as Record<string, number>,
  };
  for (const c of chamados) {
    const efetivo =
      c.status === "aguardando" && new Date(c.token_expira_em).getTime() <= agoraMs
        ? "expirado"
        : c.status;
    contar(porStatus, efetivo);
  }
  for (const s of subsRes.results) {
    const d = digPorChamado.get(s.chamado_id);
    if (d?.codigo) contar(diagnosticoDist, d.codigo);
    contar(demanda.sintoma, s.sintoma);
    contar(demanda.horario, s.horario);
    contar(demanda.desdeQuando, s.desde_quando);
  }
  for (const f of fecRes.results) contar(causaDist, f.causa_real);

  const submetidos = chamados.filter((c) => subPorChamado.has(c.id));
  const comDiagFechados = chamados.filter(
    (c) => digPorChamado.get(c.id)?.codigo && fecPorChamado.has(c.id),
  );
  const blocoAcerto = (lista: LinhaChamadoAnalytics[]) => {
    const acertos = lista.filter(
      (c) => digPorChamado.get(c.id)?.codigo === fecPorChamado.get(c.id)?.causa_real,
    ).length;
    return { total: lista.length, acertos, pct: pct1(acertos, lista.length) };
  };
  const semInc = comDiagFechados.filter((c) => digPorChamado.get(c.id)?.codigo !== "INC-01");
  const porCodigo: Record<string, { diagnosticados: number; acertos: number; precisaoPct: number | null }> = {};
  for (const c of comDiagFechados) {
    const codigo = digPorChamado.get(c.id)!.codigo!;
    if (!porCodigo[codigo]) porCodigo[codigo] = { diagnosticados: 0, acertos: 0, precisaoPct: null };
    porCodigo[codigo].diagnosticados++;
    if (codigo === fecPorChamado.get(c.id)?.causa_real) porCodigo[codigo].acertos++;
  }
  for (const codigo of Object.keys(porCodigo)) {
    const b = porCodigo[codigo];
    b.precisaoPct = pct1(b.acertos, b.diagnosticados);
  }
  const porConfianca: Record<string, { total: number; acertos: number; pct: number | null }> = {};
  for (const conf of ["alta", "media", "baixa"]) {
    porConfianca[conf] = blocoAcerto(
      comDiagFechados.filter((c) => digPorChamado.get(c.id)?.confianca === conf),
    );
  }
  const porTecnologia: Record<string, unknown> = {};
  for (const tec of ["fibra", "radio"]) {
    const lista = chamados.filter((c) => c.tecnologia === tec);
    const subs = lista.filter((c) => subPorChamado.has(c.id));
    const inc = subs.filter((c) => digPorChamado.get(c.id)?.codigo === "INC-01").length;
    const radio01 = subs.filter((c) => digPorChamado.get(c.id)?.codigo === "RADIO-01").length;
    const fech = comDiagFechados.filter((c) => c.tecnologia === tec);
    porTecnologia[tec] = {
      total: lista.length,
      submetidos: subs.length,
      inc01: inc,
      radio01,
      incPct: pct1(inc, subs.length),
      acertoPct: blocoAcerto(fech).pct,
    };
  }

  const nSub = submetidos.length;
  const evidencia = {
    comTesteCaboPct: pct1(submetidos.filter((c) => tiposPorChamado.get(c.id)?.has("cabo")).length, nSub),
    comAlgumTestePct: pct1(submetidos.filter((c) => (tiposPorChamado.get(c.id)?.size ?? 0) > 0).length, nSub),
    comFotoPct: pct1(submetidos.filter((c) => comFotoIds.has(c.id)).length, nSub),
    foraRedePct: pct1(submetidos.filter((c) => foraRedeIds.has(c.id)).length, nSub),
    losPct: pct1(submetidos.filter((c) => subPorChamado.get(c.id)?.luz_vermelha_los === "sim").length, nSub),
    cronicosPct: pct1(submetidos.filter((c) => subPorChamado.get(c.id)?.desde_quando === "ha_mais_tempo").length, nSub),
  };

  const horasEntre = (de: string, ate: string) => (new Date(ate).getTime() - new Date(de).getTime()) / 3_600_000;
  const temposLinkEnvio = submetidos.map((c) => horasEntre(c.criado_em, subPorChamado.get(c.id)!.criado_em));
  const temposEnvioFechamento = fecRes.results
    .map((f) => {
      const sub = subPorChamado.get(f.chamado_id);
      return sub ? horasEntre(sub.criado_em, f.fechado_em) : null;
    })
    .filter((v): v is number => v !== null);

  const porAjudou: Record<string, { total: number; mediaMensagens: number | null }> = {};
  for (const a of ["sim", "parcial", "nao"]) {
    const lista = fecRes.results.filter((f) => f.resumo_ajudou === a);
    porAjudou[a] = {
      total: lista.length,
      mediaMensagens: media1(lista.map((f) => f.numero_mensagens)),
    };
  }

  const porContrato = new Map<string, number>();
  for (const c of chamados) porContrato.set(c.codigo_contrato, (porContrato.get(c.codigo_contrato) ?? 0) + 1);
  const repetidos = [...porContrato.entries()].filter(([, n]) => n > 1);
  const porBairro = new Map<string, number>();
  for (const c of chamados) {
    const chave = c.bairro?.trim() ? c.bairro.trim() : "(sem bairro)";
    porBairro.set(chave, (porBairro.get(chave) ?? 0) + 1);
  }

  const slaPorPrioridade: Record<string, number> = {};
  for (const c of chamados) contar(slaPorPrioridade, c.prioridade || "normal");
  const slaAtrasados = chamados.filter(
    (c) =>
      c.status === "enviado" &&
      c.prazo_atendimento_em !== null &&
      new Date(c.prazo_atendimento_em).getTime() <= agoraMs,
  ).length;

  return json({
    geradoEm: new Date().toISOString(),
    periodoRetencaoDias: DIAS_RETENCAO,
    total: chamados.length,
    taxaRespostaPct: pct1(nSub, chamados.length),
    sla: { atrasados: slaAtrasados, porPrioridade: slaPorPrioridade },
    auditoria: { ultimos7Dias: audRes.results[0]?.n ?? 0 },
    porStatus,
    diagnostico: diagnosticoDist,
    causaReal: causaDist,
    acuracia: {
      geral: blocoAcerto(comDiagFechados),
      semInc01: blocoAcerto(semInc),
      porCodigo,
      porConfianca,
    },
    porTecnologia,
    evidencia,
    demanda,
    mensagens: {
      media: media1(fecRes.results.map((f) => f.numero_mensagens)),
      total: fecRes.results.reduce((a, f) => a + f.numero_mensagens, 0),
      fechados: fecRes.results.length,
      porResumoAjudou: porAjudou,
    },
    temposHoras: {
      linkAteEnvio: media1(temposLinkEnvio),
      envioAteFechamento: media1(temposEnvioFechamento),
    },
    reincidencia: {
      contratosRepetidos: repetidos.length,
      chamadosReincidentes: repetidos.reduce((a, [, n]) => a + n, 0),
      exemplos: repetidos
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([contrato, total]) => ({ contrato, total })),
    },
    bairros: [...porBairro.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([bairro, total]) => ({ bairro, total })),
    chamadosComSubmissao: nSub,
    chamadosSemSubmissao: chamados.length - nSub,
  });
}
