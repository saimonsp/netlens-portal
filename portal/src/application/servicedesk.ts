import { buscarChamadoPorId } from "../infra/chamado-repository";
import {
  atualizarCategoria,
  excluirCategoria,
  inserirCategoria,
  listarCategorias,
} from "../infra/categoria-repository";
import {
  atualizarArtigo,
  excluirArtigo,
  inserirArtigo,
  listarArtigos,
} from "../infra/kb-repository";
import {
  atualizarStatusVisita as atualizarStatusVisitaRepo,
  buscarVisita,
  contarResumoAgenda,
  inserirVisita,
  listarAgenda as listarAgendaRepo,
  listarPrecisaReagendar,
  listarVisitasDoChamado,
  listarVisitasPorFiltro,
  marcarVisitaReagendada,
  vincularReagendadaPara,
  type FiltroAgenda,
  type JanelasAgenda,
  type ResumoAgenda,
  type VisitaComChamado,
} from "../infra/visita-repository";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { lerTextoOpcional, normalizarTags } from "./validacao";

/**
 * Operação de service desk da Sprint 2: categorias configuráveis,
 * agenda de visitas técnicas e base de conhecimento mínima por tenant.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

// ---- Categorias ----

export async function listarCategoriasDoTenant(
  db: D1Database,
  identidade: Identidade | null,
): Promise<
  { ok: true; categorias: { id: number; categoria: string; subcategoria: string }[] } | Falha
> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarCategorias(db, identidade.tenantId);
  return {
    ok: true,
    categorias: lista.map((c) => ({
      id: c.id,
      categoria: c.categoria,
      subcategoria: c.subcategoria,
    })),
  };
}

export async function criarCategoria(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; categoria: string; subcategoria: string } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const categoria = lerTextoOpcional(corpo.categoria, 80);
  if (!categoria) return falha(400, "Informe a categoria (até 80 caracteres).");
  const subLida = lerTextoOpcional(corpo.subcategoria, 80);
  if (subLida === undefined) return falha(400, "Subcategoria inválida (até 80 caracteres).");
  const subcategoria = subLida ?? "";
  try {
    await inserirCategoria(db, {
      tenantId: identidade.tenantId,
      categoria,
      subcategoria,
      agora: agoraIso(),
    });
  } catch {
    return falha(409, "Esta categoria já está cadastrada.");
  }
  return { ok: true, categoria, subcategoria };
}

export async function atualizarCategoriaDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; categoria: string; subcategoria: string } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Categoria inválida.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const categoria = lerTextoOpcional(corpo.categoria, 80);
  if (!categoria) return falha(400, "Informe a categoria (até 80 caracteres).");
  const subLida = lerTextoOpcional(corpo.subcategoria, 80);
  if (subLida === undefined) return falha(400, "Subcategoria inválida (até 80 caracteres).");
  const subcategoria = subLida ?? "";
  const atualizou = await atualizarCategoria(db, {
    tenantId: identidade.tenantId,
    id,
    categoria,
    subcategoria,
  });
  if (!atualizou) return falha(404, "Categoria não encontrada.");
  return { ok: true, categoria, subcategoria };
}

export async function excluirCategoriaDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Categoria inválida.");
  const excluiu = await excluirCategoria(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Categoria não encontrada.");
  return { ok: true };
}

// ---- Visitas técnicas ----

export interface VisitaResumo {
  id: number;
  chamadoId: number;
  protocolo: string | null;
  codigoContrato: string | null;
  tecnico: string;
  janelaInicio: string;
  janelaFim: string;
  observacao: string | null;
  status: string;
  statusExibido: string;
  reagendadaParaId: number | null;
  reagendadaDeId: number | null;
  motivoReagendamento: string | null;
}

export function resumoVisita(v: VisitaComChamado): VisitaResumo {
  return {
    id: v.id,
    chamadoId: v.chamado_id,
    protocolo: v.protocolo,
    codigoContrato: v.codigo_contrato,
    tecnico: v.tecnico,
    janelaInicio: v.janela_inicio,
    janelaFim: v.janela_fim,
    observacao: v.observacao,
    status: v.status,
    statusExibido:
      v.reagendada_para_id !== null && v.reagendada_para_id !== undefined
        ? "reagendada"
        : v.status,
    reagendadaParaId: v.reagendada_para_id ?? null,
    reagendadaDeId: v.reagendada_de_id ?? null,
    motivoReagendamento: v.motivo_reagendamento ?? null,
  };
}

function dataValida(valor: unknown): string | null {
  if (typeof valor !== "string" || !valor.trim()) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function agendarVisita(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; visita: VisitaResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const inicio = dataValida(corpo.janelaInicio);
  const fim = dataValida(corpo.janelaFim);
  if (!inicio || !fim || new Date(fim).getTime() <= new Date(inicio).getTime()) {
    return falha(400, "Janela de visita inválida (início/fim e fim após o início).");
  }
  const tecnicoLido = lerTextoOpcional(corpo.tecnico, 120);
  if (tecnicoLido === undefined) return falha(400, "Técnico inválido (até 120 caracteres).");
  const obsLida = lerTextoOpcional(corpo.observacao, 500);
  if (obsLida === undefined) return falha(400, "Observação inválida (até 500 caracteres).");

  // Nova visita retomando uma cancelada (ex.: não produtiva): valida o
  // vínculo com a anterior para a cadeia reagendada_* ficar íntegra.
  let reagendadaDeId: number | null = null;
  if (corpo.reagendadaDeId !== undefined && corpo.reagendadaDeId !== null && corpo.reagendadaDeId !== "") {
    const nid = Number(corpo.reagendadaDeId);
    if (!Number.isInteger(nid) || nid < 1) return falha(400, "Visita anterior inválida.");
    const anterior = await buscarVisita(db, nid, identidade.tenantId);
    if (!anterior || anterior.chamado_id !== chamadoId) {
      return falha(400, "Visita anterior não pertence a este chamado.");
    }
    reagendadaDeId = nid;
  }

  const agora = agoraIso();
  const id = await inserirVisita(db, {
    tenantId: identidade.tenantId,
    chamadoId,
    tecnico: tecnicoLido ?? identidade.email,
    janelaInicio: inicio,
    janelaFim: fim,
    observacao: obsLida,
    criadoPor: identidade.email,
    agora,
    reagendadaDeId,
  });
  if (reagendadaDeId !== null) {
    await vincularReagendadaPara(db, reagendadaDeId, identidade.tenantId, id, agora);
  }
  return {
    ok: true,
    visita: {
      id,
      chamadoId,
      protocolo: chamado.protocolo,
      codigoContrato: chamado.codigoContrato,
      tecnico: tecnicoLido ?? identidade.email,
      janelaInicio: inicio,
      janelaFim: fim,
      observacao: obsLida,
      status: "agendada",
      statusExibido: "agendada",
      reagendadaParaId: null,
      reagendadaDeId,
      motivoReagendamento: null,
    },
  };
}

export async function listarVisitas(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
): Promise<{ ok: true; visitas: VisitaResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  const lista = await listarVisitasDoChamado(db, chamadoId, identidade.tenantId);
  return { ok: true, visitas: lista.map(resumoVisita) };
}

export const FILTROS_AGENDA: readonly FiltroAgenda[] = [
  "hoje",
  "atrasadas",
  "proximas",
  "realizadas",
  "nao_produtivas",
  "reagendadas",
  "todas",
];

function janelasAgenda(agora: Date): JanelasAgenda {
  const inicioHoje = new Date(agora);
  inicioHoje.setUTCHours(0, 0, 0, 0);
  return {
    agora: agora.toISOString(),
    inicioHoje: inicioHoje.toISOString(),
    fimHoje: new Date(inicioHoje.getTime() + 86_400_000).toISOString(),
    ate7d: new Date(agora.getTime() + 7 * 86_400_000).toISOString(),
    de30d: new Date(agora.getTime() - 30 * 86_400_000).toISOString(),
    de90d: new Date(agora.getTime() - 90 * 86_400_000).toISOString(),
  };
}

export type VisitaPrecisaReagendar = VisitaResumo & { motivoPrecisa: string };

export async function listarAgendaDoProvedor(
  db: D1Database,
  identidade: Identidade | null,
  params: { de?: string | null; ate?: string | null; filtro?: string | null },
): Promise<
  | { ok: true; visitas: VisitaResumo[]; resumo: ResumoAgenda; precisaReagendar: VisitaPrecisaReagendar[] }
  | Falha
> {
  if (!identidade) return falha(401, "Não autenticado.");
  const agora = new Date();
  const janelas = janelasAgenda(agora);
  const tenantId = identidade.tenantId;

  let lista: VisitaComChamado[];
  if (params.filtro) {
    if (!(FILTROS_AGENDA as readonly string[]).includes(params.filtro)) {
      return falha(400, "Filtro de agenda inválido.");
    }
    lista = await listarVisitasPorFiltro(db, tenantId, params.filtro as FiltroAgenda, janelas);
  } else {
    // Compatibilidade: período explícito ?de=&ate= (padrão: próximos 7 dias).
    const de = params.de ? dataValida(params.de) : agora.toISOString();
    const ate = params.ate ? dataValida(params.ate) : janelas.ate7d;
    if (!de || !ate || new Date(ate).getTime() < new Date(de).getTime()) {
      return falha(400, "Período da agenda inválido.");
    }
    lista = await listarAgendaRepo(db, tenantId, de, ate);
  }

  const [resumo, precisa] = await Promise.all([
    contarResumoAgenda(db, tenantId, janelas),
    listarPrecisaReagendar(db, tenantId, janelas),
  ]);
  return {
    ok: true,
    visitas: lista.map(resumoVisita),
    resumo,
    precisaReagendar: precisa.map((v) => ({
      ...resumoVisita(v),
      motivoPrecisa: v.motivo_precisa,
    })),
  };
}

/**
 * Reagenda uma visita agendada: cria a nova visita ligada à antiga
 * (reagendada_de_id + motivo) e marca a antiga como reagendada
 * (status cancelada + reagendada_para_id). A cadeia fica consultável.
 */
export interface VisitaPrecisandoItem {
  protocolo: string | null;
  codigoContrato: string | null;
  tecnico: string;
  janelaFim: string;
  motivoPrecisa: string;
}

/** Visitas que precisam de (re)agendamento — uso do Cron (alerta diário). */
export async function visitasPrecisandoReagendar(
  db: D1Database,
  tenantId: number,
  agora: Date = new Date(),
): Promise<VisitaPrecisandoItem[]> {
  const lista = await listarPrecisaReagendar(db, tenantId, janelasAgenda(agora));
  return lista.map((v) => ({
    protocolo: v.protocolo,
    codigoContrato: v.codigo_contrato,
    tecnico: v.tecnico,
    janelaFim: v.janela_fim,
    motivoPrecisa: v.motivo_precisa,
  }));
}

export async function reagendarVisita(
  db: D1Database,
  identidade: Identidade | null,
  visitaId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; visita: VisitaResumo; visitaAnteriorId: number } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const atual = await buscarVisita(db, visitaId, identidade.tenantId);
  if (!atual) return falha(404, "Visita não encontrada.");
  if (atual.status !== "agendada") {
    return falha(409, "Só dá para reagendar uma visita ainda agendada.");
  }
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const inicio = dataValida(corpo.janelaInicio);
  const fim = dataValida(corpo.janelaFim);
  if (!inicio || !fim || new Date(fim).getTime() <= new Date(inicio).getTime()) {
    return falha(400, "Janela da nova visita inválida (início/fim e fim após o início).");
  }
  const tecnicoLido = lerTextoOpcional(corpo.tecnico, 120);
  if (tecnicoLido === undefined) return falha(400, "Técnico inválido (até 120 caracteres).");
  const obsLida = lerTextoOpcional(corpo.observacao, 500);
  if (obsLida === undefined) return falha(400, "Observação inválida (até 500 caracteres).");
  const motivoLido = lerTextoOpcional(corpo.motivoReagendamento, 500);
  if (motivoLido === undefined) {
    return falha(400, "Motivo do reagendamento inválido (até 500 caracteres).");
  }

  const agora = agoraIso();
  const tecnico = tecnicoLido ?? atual.tecnico;
  const novoId = await inserirVisita(db, {
    tenantId: identidade.tenantId,
    chamadoId: atual.chamado_id,
    tecnico,
    janelaInicio: inicio,
    janelaFim: fim,
    observacao: obsLida ?? atual.observacao,
    criadoPor: identidade.email,
    agora,
    reagendadaDeId: visitaId,
    motivoReagendamento: motivoLido,
  });
  await marcarVisitaReagendada(db, visitaId, identidade.tenantId, novoId, agora);

  const chamado = await buscarChamadoPorId(db, atual.chamado_id, identidade.tenantId);
  return {
    ok: true,
    visitaAnteriorId: visitaId,
    visita: {
      id: novoId,
      chamadoId: atual.chamado_id,
      protocolo: chamado?.protocolo ?? null,
      codigoContrato: chamado?.codigoContrato ?? null,
      tecnico,
      janelaInicio: inicio,
      janelaFim: fim,
      observacao: obsLida ?? atual.observacao,
      status: "agendada",
      statusExibido: "agendada",
      reagendadaParaId: null,
      reagendadaDeId: visitaId,
      motivoReagendamento: motivoLido,
    },
  };
}

export async function atualizarStatusVisita(
  db: D1Database,
  identidade: Identidade | null,
  visitaId: number,
  novoStatus: "concluida" | "cancelada",
): Promise<{ ok: true; id: number; status: string } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const atual = await buscarVisita(db, visitaId, identidade.tenantId);
  if (!atual) return falha(404, "Visita não encontrada.");
  if (atual.status !== "agendada") {
    return falha(409, "Esta visita já foi encerrada.");
  }
  await atualizarStatusVisitaRepo(db, visitaId, identidade.tenantId, novoStatus, agoraIso());
  return { ok: true, id: visitaId, status: novoStatus };
}

// ---- Base de conhecimento ----

export interface ArtigoResumo {
  id: number;
  titulo: string;
  conteudo: string;
  tags: string[];
  chamadoId: number | null;
  criadoPor: string;
  criadoEm: string;
}

function tagsDe(jsonAt?: string | null): string[] {
  try {
    const parsed = JSON.parse(jsonAt ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export async function criarArtigo(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; artigo: ArtigoResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const titulo = lerTextoOpcional(corpo.titulo, 160);
  if (!titulo) return falha(400, "Informe o título do artigo (até 160 caracteres).");
  const conteudoBruto = typeof corpo.conteudo === "string" ? corpo.conteudo.trim() : "";
  if (!conteudoBruto || conteudoBruto.length > 10000) {
    return falha(400, "Informe o conteúdo do artigo (até 10.000 caracteres).");
  }
  const tags = normalizarTags(corpo.tags);
  if (tags === undefined) return falha(400, "Tags inválidas (máx. 10, até 30 caracteres cada).");

  let chamadoId: number | null = null;
  if (corpo.chamadoId !== undefined && corpo.chamadoId !== null && corpo.chamadoId !== "") {
    const n = Number(corpo.chamadoId);
    if (!Number.isInteger(n) || n < 1) return falha(400, "Chamado para vínculo inválido.");
    const chamado = await buscarChamadoPorId(db, n, identidade.tenantId);
    if (!chamado) return falha(404, "Chamado para vínculo não encontrado.");
    chamadoId = n;
  }

  const agora = agoraIso();
  const id = await inserirArtigo(db, {
    tenantId: identidade.tenantId,
    titulo,
    conteudo: conteudoBruto,
    tagsJson: JSON.stringify(tags),
    chamadoId,
    criadoPor: identidade.email,
    agora,
  });
  return {
    ok: true,
    artigo: {
      id,
      titulo,
      conteudo: conteudoBruto,
      tags,
      chamadoId,
      criadoPor: identidade.email,
      criadoEm: agora,
    },
  };
}

export async function atualizarArtigoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; artigo: { id: number; titulo: string; tags: string[] } } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Artigo inválido.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const titulo = lerTextoOpcional(corpo.titulo, 160);
  if (!titulo) return falha(400, "Informe o título do artigo (até 160 caracteres).");
  const conteudo = typeof corpo.conteudo === "string" ? corpo.conteudo.trim() : "";
  if (!conteudo || conteudo.length > 10000) {
    return falha(400, "Informe o conteúdo do artigo (até 10.000 caracteres).");
  }
  const tags = normalizarTags(corpo.tags);
  if (tags === undefined) return falha(400, "Tags inválidas (máx. 10, até 30 caracteres cada).");
  const atualizou = await atualizarArtigo(db, {
    tenantId: identidade.tenantId,
    id,
    titulo,
    conteudo,
    tagsJson: JSON.stringify(tags),
    agora: agoraIso(),
  });
  if (!atualizou) return falha(404, "Artigo não encontrado.");
  return { ok: true, artigo: { id, titulo, tags } };
}

export async function excluirArtigoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Artigo inválido.");
  const excluiu = await excluirArtigo(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Artigo não encontrado.");
  return { ok: true };
}

export function resumoArtigo(a: {
  id: number;
  titulo: string;
  conteudo: string;
  tags: string;
  chamado_id: number | null;
  criado_por: string;
  criado_em: string;
}): ArtigoResumo {
  return {
    id: a.id,
    titulo: a.titulo,
    conteudo: a.conteudo,
    tags: tagsDe(a.tags),
    chamadoId: a.chamado_id,
    criadoPor: a.criado_por,
    criadoEm: a.criado_em,
  };
}

export async function buscarArtigos(
  db: D1Database,
  identidade: Identidade | null,
  busca: string | null,
): Promise<{ ok: true; artigos: ArtigoResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarArtigos(db, identidade.tenantId, busca?.trim().slice(0, 80) || null);
  return { ok: true, artigos: lista.map(resumoArtigo) };
}
