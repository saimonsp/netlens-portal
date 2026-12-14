import { buscarChamadoPorId, type ChamadoResumo } from "../infra/chamado-repository";
import {
  inserirEvento,
  listarEventos,
  reabrirChamado as reabrirChamadoRepo,
  type EventoRow,
} from "../infra/chamado-write-repository";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { lerTextoOpcional } from "./validacao";

/**
 * Linha do tempo do chamado (Sprint 1 do gap service desk): mensagens do
 * cliente, respostas do atendente, notas internas (só painel) e eventos
 * de sistema. Reabertura motivada de chamados fechados.
 */

export interface EventoResumo {
  id: number;
  tipo: string;
  autor: string;
  texto: string;
  criadoEm: string;
  interno: boolean;
}

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

export function resumoEvento(e: EventoRow): EventoResumo {
  return {
    id: e.id,
    tipo: e.tipo,
    autor: e.autor,
    texto: e.texto,
    criadoEm: e.criado_em,
    interno: e.tipo === "nota_interna",
  };
}

export async function listarTimeline(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
): Promise<{ ok: true; eventos: EventoResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  const eventos = await listarEventos(db, chamadoId, identidade.tenantId);
  return { ok: true, eventos: eventos.map(resumoEvento) };
}

/** Visão do cliente: tudo exceto notas internas. */
export function filtrarEventosDoCliente(eventos: EventoResumo[]): EventoResumo[] {
  return eventos.filter((e) => e.tipo !== "nota_interna");
}

async function adicionarTexto(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
  tipo: "mensagem_atendente" | "nota_interna",
): Promise<{ ok: true; evento: EventoResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const texto = lerTextoOpcional(corpo.texto, 2000);
  if (!texto) {
    return falha(400, tipo === "nota_interna" ? "Informe a nota interna." : "Informe a mensagem.");
  }
  const agora = agoraIso();
  const id = await inserirEvento(db, {
    tenantId: identidade.tenantId,
    chamadoId,
    tipo,
    autor: identidade.email,
    texto,
    agora,
  });
  return {
    ok: true,
    evento: { id, tipo, autor: identidade.email, texto, criadoEm: agora, interno: tipo === "nota_interna" },
  };
}

export async function adicionarMensagemAtendente(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
) {
  return adicionarTexto(db, identidade, chamadoId, entrada, "mensagem_atendente");
}

export async function adicionarNotaInterna(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
) {
  return adicionarTexto(db, identidade, chamadoId, entrada, "nota_interna");
}

/** Mensagem do cliente pelo link (pós-envio; status público já validado no handler). */
export async function adicionarMensagemCliente(
  db: D1Database,
  chamado: ChamadoResumo | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; evento: EventoResumo } | Falha> {
  if (!chamado) return falha(404, "Link inválido ou expirado.");
  if (chamado.status === "aguardando") {
    return falha(409, "Envie primeiro as suas respostas para depois mandar mensagens.");
  }
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const texto = lerTextoOpcional(corpo.texto, 2000);
  if (!texto) return falha(400, "Informe a mensagem.");
  const agora = agoraIso();
  const id = await inserirEvento(db, {
    tenantId: chamado.tenantId,
    chamadoId: chamado.id,
    tipo: "mensagem_cliente",
    autor: "cliente",
    texto,
    agora,
  });
  return {
    ok: true,
    evento: { id, tipo: "mensagem_cliente", autor: "cliente", texto, criadoEm: agora, interno: false },
  };
}

export async function reabrirChamado(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; id: number; status: "enviado" } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  if (chamado.status !== "fechado") {
    return falha(409, "Só chamados fechados podem ser reabertos.");
  }
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const motivo = lerTextoOpcional(corpo.motivo, 500);
  if (!motivo || motivo.length < 10) {
    return falha(400, "Informe o motivo da reabertura (mín. 10 caracteres).");
  }
  const agora = agoraIso();
  await reabrirChamadoRepo(db, chamadoId, identidade.tenantId, agora);
  await inserirEvento(db, {
    tenantId: identidade.tenantId,
    chamadoId,
    tipo: "sistema",
    autor: identidade.email,
    texto: `Chamado reaberto: ${motivo}`,
    agora,
  });
  return { ok: true, id: chamadoId, status: "enviado" };
}
