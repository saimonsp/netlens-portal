import { CONSENTIMENTO_VERSAO } from "../config";
import { criarChamado as criarChamadoApp } from "./criar-chamado";
import {
  buscarChamadoPorProtocolo,
  buscarSubmissaoDoChamado,
} from "../infra/chamado-repository";
import { listarEventos } from "../infra/chamado-write-repository";
import { listarArtigos } from "../infra/kb-repository";
import { listarVisitasDoChamado } from "../infra/visita-repository";
import { confirmarResolucao } from "./confirmacao";
import {
  adicionarMensagemCliente,
  filtrarEventosDoCliente,
  resumoEvento,
} from "./timeline";
import { enviarSubmissao as enviarSubmissaoApp, type ChamadoDoLink, type PortasEnvio } from "./enviar-submissao";
import {
  buscarApiTokenPorHash,
  inserirApiToken,
  inserirPortalToken,
  listarApiTokens,
  revogarApiToken,
  buscarPortalTokenPorHash,
  excluirApiTokenRevogado,
  type ApiTokenRow,
} from "../infra/token-repository";
import { gerarToken, hashToken, isoDaquiPorHoras } from "../util";
import type { Identidade } from "./identidade";
import { CODIGO_CONTRATO_REGEX, lerTextoOpcional } from "./validacao";

/**
 * Integrações (Sprint 4): tokens de API por tenant (ERP/CRM chamando a
 * API do painel) e link do portal do cliente por contrato (token de
 * longa duração p/ acompanhar chamados e abrir problema novo).
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

export const ESCOPOS_API = ["chamados:ler", "chamados:criar"] as const;

export interface TokenApiResumo {
  id: number;
  nome: string;
  escopos: string[];
  ativo: boolean;
  ultimoUsoEm: string | null;
  criadoEm: string;
}

function resumoToken(t: ApiTokenRow): TokenApiResumo {
  let escopos: string[] = [];
  try {
    const parsed = JSON.parse(t.escopos) as unknown;
    if (Array.isArray(parsed)) escopos = parsed.filter((s): s is string => typeof s === "string");
  } catch {
    escopos = [];
  }
  return {
    id: t.id,
    nome: t.nome,
    escopos,
    ativo: t.ativo === 1,
    ultimoUsoEm: t.ultimo_uso_em,
    criadoEm: t.criado_em,
  };
}

function exigirAdmin(identidade: Identidade | null): Falha | null {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só administradores podem gerenciar tokens de API.");
  }
  return null;
}

export async function criarTokenApi(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; token: string; resumo: TokenApiResumo } | Falha> {
  const negado = exigirAdmin(identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 80);
  if (!nome) return falha(400, "Informe o nome do token (até 80 caracteres).");

  let escopos: string[] = [...ESCOPOS_API];
  if (corpo.escopos !== undefined) {
    if (!Array.isArray(corpo.escopos) || corpo.escopos.length === 0) {
      return falha(400, "Informe ao menos um escopo (chamados:ler e/ou chamados:criar).");
    }
    escopos = [];
    for (const e of corpo.escopos) {
      if (!(ESCOPOS_API as readonly string[]).includes(e as string)) {
        return falha(400, "Escopo inválido (use chamados:ler e/ou chamados:criar).");
      }
      if (!escopos.includes(e as string)) escopos.push(e as string);
    }
  }

  const token = `nl_${gerarToken()}`;
  const agora = new Date().toISOString();
  const id = await inserirApiToken(db, {
    tenantId: (identidade as Identidade).tenantId,
    nome,
    tokenHash: await hashToken(token),
    escoposJson: JSON.stringify(escopos),
    criadoPor: (identidade as Identidade).email,
    agora,
  });
  return {
    ok: true,
    token,
    resumo: { id, nome, escopos, ativo: true, ultimoUsoEm: null, criadoEm: agora },
  };
}

export async function listarTokensApi(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; tokens: TokenApiResumo[] } | Falha> {
  const negado = exigirAdmin(identidade);
  if (negado) return negado;
  const lista = await listarApiTokens(db, (identidade as Identidade).tenantId);
  return { ok: true, tokens: lista.map(resumoToken) };
}

export async function revogarTokenApi(
  db: D1Database,
  identidade: Identidade | null,
  tokenId: number,
): Promise<{ ok: true; id: number } | Falha> {
  const negado = exigirAdmin(identidade);
  if (negado) return negado;
  const lista = await listarApiTokens(db, (identidade as Identidade).tenantId);
  if (!lista.some((t) => t.id === tokenId)) return falha(404, "Token não encontrado.");
  await revogarApiToken(db, tokenId, (identidade as Identidade).tenantId);
  return { ok: true, id: tokenId };
}

export async function excluirTokenApi(
  db: D1Database,
  identidade: Identidade | null,
  tokenId: number,
): Promise<{ ok: true; id: number } | Falha> {
  const negado = exigirAdmin(identidade);
  if (negado) return negado;
  if (!Number.isInteger(tokenId) || tokenId <= 0) return falha(400, "Token inválido.");
  const lista = await listarApiTokens(db, (identidade as Identidade).tenantId);
  const token = lista.find((t) => t.id === tokenId);
  if (!token) return falha(404, "Token não encontrado.");
  if (token.ativo === 1) return falha(409, "Revogue o token antes de excluí-lo.");
  const excluiu = await excluirApiTokenRevogado(db, tokenId, (identidade as Identidade).tenantId);
  if (!excluiu) return falha(404, "Token não encontrado.");
  return { ok: true, id: tokenId };
}

const PORTAL_VALIDADE_DIAS = 30;

export interface PortalResolvido {
  tenantId: number;
  codigoContrato: string;
}

export async function gerarLinkPortal(
  db: D1Database,
  identidade: Identidade | null,
  codigoContrato: string,
): Promise<{ ok: true; token: string; expiraEm: string } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return falha(400, "Código do contrato inválido.");
  }
  const token = gerarToken();
  const agora = new Date().toISOString();
  const expiraEm = isoDaquiPorHoras(PORTAL_VALIDADE_DIAS * 24);
  await inserirPortalToken(db, {
    tenantId: identidade.tenantId,
    codigoContrato,
    tokenHash: await hashToken(token),
    expiraEm,
    criadoPor: identidade.email,
    agora,
  });
  return { ok: true, token, expiraEm };
}

export async function resolverPortalToken(
  db: D1Database,
  tokenRaw: string,
): Promise<PortalResolvido | null> {
  if (!tokenRaw || tokenRaw.length > 200) return null;
  const hash = await hashToken(tokenRaw);
  const row = await buscarPortalTokenPorHash(db, hash);
  if (!row || new Date(row.expira_em).getTime() <= Date.now()) return null;
  return { tenantId: row.tenant_id, codigoContrato: row.codigo_contrato };
}

const SINTOMAS_PORTAL = ["sem_internet", "lenta", "caindo", "um_aparelho"] as const;
const DESDE_PORTAL = ["hoje", "ontem", "ha_dois_tres_dias", "ha_mais_tempo", "nao_sei"] as const;
const HORARIOS_PORTAL = ["manha", "tarde", "noite", "madrugada", "qualquer"] as const;
const SIM_NAO_PORTAL = ["sim", "nao", "nao_sei"] as const;

/**
 * Abre um problema novo pelo portal do cliente: cria o chamado e já
 * submete as respostas pelo mesmo motor do link de triagem.
 */
export async function criarProblemaNoPortal(
  db: D1Database,
  portal: PortalResolvido,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
  portas: PortasEnvio,
): Promise<
  { ok: true; protocolo: string; diagnosticoCodigo: string } | Falha
> {
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const pertence = (v: unknown, lista: readonly string[]): boolean =>
    typeof v === "string" && lista.includes(v);
  if (!pertence(corpo.sintoma, SINTOMAS_PORTAL)) return falha(400, "Sintoma inválido.");
  if (!pertence(corpo.desdeQuando, DESDE_PORTAL)) {
    return falha(400, "Informe desde quando o problema acontece.");
  }
  if (!pertence(corpo.horario, HORARIOS_PORTAL)) {
    return falha(400, "Informe em que horário o problema acontece.");
  }
  if (!pertence(corpo.afetaTodos, SIM_NAO_PORTAL)) {
    return falha(400, "Informe se afeta todos os aparelhos.");
  }
  if (!pertence(corpo.jaReiniciou, SIM_NAO_PORTAL)) {
    return falha(400, "Informe se já reiniciou os equipamentos.");
  }
  if (!pertence(corpo.luzVermelhaLos, SIM_NAO_PORTAL)) {
    return falha(400, "Informe se há luz vermelha (LOS) na ONU.");
  }
  const tecnologia = corpo.tecnologia === "radio" ? "radio" : "fibra";

  const criado = await criarChamadoApp(
    db,
    { codigoContrato: portal.codigoContrato, tecnologia },
    async () => null,
    portal.tenantId,
    null,
  );
  if (!criado.ok) return falha(criado.status, criado.erro);

  const form = new FormData();
  form.append(
    "dados",
    JSON.stringify({
      consentimentoAceito: true,
      consentimentoVersao: CONSENTIMENTO_VERSAO,
      sintoma: corpo.sintoma,
      desdeQuando: corpo.desdeQuando,
      horario: corpo.horario,
      afetaTodos: corpo.afetaTodos,
      jaReiniciou: corpo.jaReiniciou,
      luzVermelhaLos: corpo.luzVermelhaLos,
    }),
  );
  const chamado: ChamadoDoLink = {
    tenantId: portal.tenantId,
    id: criado.id,
    protocolo: criado.protocolo,
    tecnologia: criado.tecnologia,
    planoDownloadMbps: criado.planoDownloadMbps,
    status: "aguardando",
    codigoContrato: portal.codigoContrato,
  };
  const r = await enviarSubmissaoApp(portas, { chamado, form });
  if (!r.ok) return falha(r.status, r.erro);
  return { ok: true, protocolo: criado.protocolo, diagnosticoCodigo: r.diagnostico.codigo };
}

export async function listarChamadosDoPortalDb(
  db: D1Database,
  portal: PortalResolvido,
): Promise<
  {
    protocolo: string;
    status: string;
    tecnologia: string;
    criadoEm: string;
    atualizadoEm: string;
    sintoma: string | null;
    diagnosticoCodigo: string | null;
  }[]
> {
  const { results } = await db
    .prepare(
      `SELECT c.protocolo, c.status, c.tecnologia, c.criado_em, c.atualizado_em,
              s.sintoma, s.diagnostico_json
         FROM chamados c
         LEFT JOIN submissoes s ON s.chamado_id = c.id AND s.tenant_id = c.tenant_id
        WHERE c.tenant_id = ? AND c.codigo_contrato = ?
        ORDER BY c.criado_em DESC LIMIT 20`,
    )
    .bind(portal.tenantId, portal.codigoContrato)
    .all<{
      protocolo: string;
      status: string;
      tecnologia: string;
      criado_em: string;
      atualizado_em: string;
      sintoma: string | null;
      diagnostico_json: string | null;
    }>();
  return results.map((r) => {
    let diagnosticoCodigo: string | null = null;
    if (r.diagnostico_json) {
      try {
        const d = JSON.parse(r.diagnostico_json) as { codigo?: string };
        diagnosticoCodigo = typeof d.codigo === "string" ? d.codigo : null;
      } catch {
        diagnosticoCodigo = null;
      }
    }
    return {
      protocolo: r.protocolo,
      status: r.status,
      tecnologia: r.tecnologia,
      criadoEm: r.criado_em,
      atualizadoEm: r.atualizado_em,
      sintoma: r.sintoma,
      diagnosticoCodigo,
    };
  });
}

/** Artigos da KB do tenant para o portal do cliente (busca simples). */
export async function listarArtigosDoPortal(
  db: D1Database,
  portal: PortalResolvido,
  busca: string | null,
): Promise<{ id: number; titulo: string; conteudo: string; tags: string[] }[]> {
  const lista = await listarArtigos(db, portal.tenantId, busca?.trim().slice(0, 80) || null);
  return lista.map((a) => {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(a.tags) as unknown;
      if (Array.isArray(parsed)) tags = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      tags = [];
    }
    return { id: a.id, titulo: a.titulo, conteudo: a.conteudo, tags };
  });
}

// ---- Portal do cliente por chamado: detalhe, responder e confirmar ----

const PROTOCOLO_REGEX = /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/;

async function resolverChamadoDoPortal(
  db: D1Database,
  portal: PortalResolvido,
  protocoloBruto: string,
) {
  const protocolo = protocoloBruto.trim().toUpperCase();
  if (!PROTOCOLO_REGEX.test(protocolo)) return null;
  const chamado = await buscarChamadoPorProtocolo(db, protocolo, portal.tenantId);
  if (!chamado || chamado.codigoContrato !== portal.codigoContrato) return null;
  return chamado;
}

export async function obterDetalheDoPortal(
  db: D1Database,
  portal: PortalResolvido,
  protocolo: string,
) {
  const chamado = await resolverChamadoDoPortal(db, portal, protocolo);
  if (!chamado) return falha(404, "Chamado não encontrado neste contrato.");
  const [eventos, submissao, visitas] = await Promise.all([
    listarEventos(db, chamado.id, portal.tenantId),
    buscarSubmissaoDoChamado(db, chamado.id, portal.tenantId).catch(() => null),
    listarVisitasDoChamado(db, chamado.id, portal.tenantId).catch(() => []),
  ]);
  const agora = Date.now();
  let diagnosticoCodigo: string | null = null;
  if (submissao?.diagnostico_json) {
    try {
      const parsed = JSON.parse(submissao.diagnostico_json) as { codigo?: unknown };
      if (typeof parsed.codigo === "string") diagnosticoCodigo = parsed.codigo;
    } catch {
      diagnosticoCodigo = null;
    }
  }
  return {
    ok: true as const,
    detalhe: {
      protocolo: chamado.protocolo,
      status: chamado.status,
      sintoma: submissao?.sintoma ?? null,
      diagnosticoCodigo,
      tecnologia: chamado.tecnologia,
      criadoEm: chamado.criadoEm,
      atualizadoEm: chamado.atualizadoEm,
      prazoAtendimentoEm: chamado.prazoAtendimentoEm,
      confirmacao: {
        solicitada: chamado.confirmacaoSolicitadaEm !== null,
        expiraEm: chamado.confirmacaoExpiraEm,
        resolvido: chamado.confirmacaoResolvido,
      },
      visitas: visitas
        .filter((v) => v.status === "agendada" && new Date(v.janela_fim).getTime() >= agora)
        .map((v) => ({
          tecnico: v.tecnico,
          janelaInicio: v.janela_inicio,
          janelaFim: v.janela_fim,
        })),
      timeline: filtrarEventosDoCliente(eventos.map(resumoEvento)),
    },
  };
}

export async function responderNoPortal(
  db: D1Database,
  portal: PortalResolvido,
  protocolo: string,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
) {
  const chamado = await resolverChamadoDoPortal(db, portal, protocolo);
  if (!chamado) return falha(404, "Chamado não encontrado neste contrato.");
  return adicionarMensagemCliente(db, chamado, entrada);
}

export async function confirmarNoPortal(
  db: D1Database,
  portal: PortalResolvido,
  protocolo: string,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
) {
  const chamado = await resolverChamadoDoPortal(db, portal, protocolo);
  if (!chamado) return falha(404, "Chamado não encontrado neste contrato.");
  return confirmarResolucao(db, chamado, entrada);
}
