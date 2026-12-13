import type { Env } from "./env";
import {
  agoraIso,
  erro,
  gerarProtocolo,
  gerarToken,
  hashToken,
  isoDaquiPorHoras,
  json,
} from "./util";

const TOKEN_VALIDADE_HORAS = 48;
const CODIGO_CONTRATO_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export interface ChamadoResumo {
  id: number;
  protocolo: string;
  codigoContrato: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  status: string;
  criadoEm: string;
  atualizadoEm: string;
  tokenExpiraEm: string;
}

/**
 * Autenticação do atendente.
 * - Local (DEV_MODE=1 no .dev.vars): libera, para testar sem Access.
 * - Produção: quem bloqueia é o Cloudflare Access no prefixo /atendimento/*;
 *   aqui apenas conferimos se o header do Access chegou (fail-closed):
 *   sem header e sem DEV_MODE, a API responde 401.
 */
export function exigirAtendente(request: Request, env: Env): Response | null {
  if (env.DEV_MODE === "1") return null;
  const email = request.headers.get("CF-Access-Authenticated-User-Email");
  if (email) return null;
  return erro(
    401,
    "Não autenticado. Em produção, proteja /atendimento/* com o Cloudflare Access.",
  );
}

interface ChamadoRow {
  id: number;
  protocolo: string;
  codigo_contrato: string;
  tecnologia: string;
  plano_download_mbps: number | null;
  status: string;
  criado_em: string;
  atualizado_em: string;
  token_expira_em: string;
}

function paraResumo(row: ChamadoRow): ChamadoResumo {
  return {
    id: row.id,
    protocolo: row.protocolo,
    codigoContrato: row.codigo_contrato,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.plano_download_mbps,
    status: row.status,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
    tokenExpiraEm: row.token_expira_em,
  };
}

const COLUNAS =
  "id, protocolo, codigo_contrato, tecnologia, plano_download_mbps, status, criado_em, atualizado_em, token_expira_em";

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

  const token = gerarToken();
  const tokenHash = await hashToken(token);
  const agora = agoraIso();

  // Protocolo aleatório: em colisão (raríssima), tenta de novo.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const protocolo = gerarProtocolo();
    try {
      const resultado = await env.DB.prepare(
        `INSERT INTO chamados
           (protocolo, codigo_contrato, tecnologia, plano_download_mbps,
            token_hash, token_expira_em, status, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, 'aguardando', ?, ?)`,
      )
        .bind(
          protocolo,
          codigoContrato,
          tecnologia,
          planoDownloadMbps,
          tokenHash,
          isoDaquiPorHoras(TOKEN_VALIDADE_HORAS),
          agora,
          agora,
        )
        .run();
      if (resultado.success) {
        const url = new URL(request.url);
        return json(
          {
            id: resultado.meta.last_row_id,
            protocolo,
            codigoContrato,
            tecnologia,
            planoDownloadMbps,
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

export async function listarChamados(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUNAS} FROM chamados ORDER BY criado_em DESC LIMIT 200`,
  ).all<ChamadoRow>();
  return json({ chamados: results.map(paraResumo) });
}

function inteiroParaSimNaoNaoSei(valor: number | null): string {
  if (valor === 1) return "sim";
  if (valor === 0) return "nao";
  return "nao_sei";
}

export async function detalharChamado(
  env: Env,
  id: number,
): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT ${COLUNAS} FROM chamados WHERE id = ?`,
  )
    .bind(id)
    .first<ChamadoRow>();
  if (!row) return erro(404, "Chamado não encontrado.");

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

  return json({
    chamado: paraResumo(row),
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
    await env.DB.batch([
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
    ]);
  } catch {
    return erro(500, "Não foi possível salvar o fechamento.");
  }

  return json({
    chamadoId,
    causaReal,
    numeroMensagens,
    resumoAjudou,
    fechadoEm: agora,
    status: "fechado",
  });
}

function escaparCsv(valor: string | number | null | undefined): string {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  if (/[",\n\r]/.test(texto)) return `"${texto.replace(/"/g, '""')}"`;
  return texto;
}

/** Exporta todos os chamados em CSV (uma linha por chamado). */
export async function exportarCsv(env: Env): Promise<Response> {
  const { results: linhas } = await env.DB.prepare(
    `SELECT c.id AS chamado_id, c.protocolo, c.codigo_contrato, c.tecnologia, c.plano_download_mbps,
            c.status, c.criado_em, c.token_expira_em,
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
    "protocolo", "codigo_contrato", "tecnologia", "plano_download_mbps", "status",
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
      r.protocolo, r.codigo_contrato, r.tecnologia, r.plano_download_mbps, r.status,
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
} | null> {
  if (!token || token.length > 200) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT id, protocolo, tecnologia, plano_download_mbps, token_expira_em
       FROM chamados WHERE token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{
      id: number;
      protocolo: string;
      tecnologia: string;
      plano_download_mbps: number | null;
      token_expira_em: string;
    }>();
  if (!row) return null;
  if (new Date(row.token_expira_em).getTime() <= Date.now()) return null;
  return {
    id: row.id,
    protocolo: row.protocolo,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.plano_download_mbps,
  };
}
