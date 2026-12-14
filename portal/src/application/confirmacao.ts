import {
  buscarChamadoPorId,
  type ChamadoResumo,
} from "../infra/chamado-repository";
import {
  finalizarPorPrazoExpirado,
  inserirEvento,
  listarConfirmacoesAVencer,
  listarConfirmacoesExpiradas,
  registrarConfirmacaoDoCliente,
  solicitarConfirmacaoDoChamado,
} from "../infra/chamado-write-repository";
import { agoraIso, gerarToken, hashToken, isoDaquiPorHoras } from "../util";
import { lerTextoOpcional } from "./validacao";

/**
 * Confirmação de resolução pelo cliente (Fase F4): o atendente solicita
 * (link novo de acompanhamento), o cliente responde resolvido ou não,
 * e a finalização do atendimento só acontece depois disso — ou com
 * justificativa registrada do atendente (ver fechar-chamado.ts).
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

const VALIDADE_CONFIRMACAO_HORAS = 24 * 7;

/** Prazo para o cliente responder à confirmação antes do encerramento automático. */
export const PRAZO_CONFIRMACAO_HORAS = 48;

export async function solicitarConfirmacao(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<
  | {
      ok: true;
      chamadoId: number;
      protocolo: string;
      token: string;
      tokenExpiraEm: string;
      confirmacaoExpiraEm: string;
    }
  | Falha
> {
  const atual = await buscarChamadoPorId(db, chamadoId, tenantId);
  if (!atual) return falha(404, "Chamado não encontrado.");
  if (atual.status !== "enviado") {
    return falha(409, "Só é possível pedir confirmação após o cliente enviar as respostas.");
  }
  const token = gerarToken();
  const tokenExpiraEm = isoDaquiPorHoras(VALIDADE_CONFIRMACAO_HORAS);
  const agora = agoraIso();
  const confirmacaoExpiraEm = new Date(
    new Date(agora).getTime() + PRAZO_CONFIRMACAO_HORAS * 3600_000,
  ).toISOString();
  await solicitarConfirmacaoDoChamado(db, chamadoId, tenantId, {
    tokenHash: await hashToken(token),
    tokenExpiraEm,
    agora,
    confirmacaoExpiraEm,
  });
  await inserirEvento(db, {
    tenantId,
    chamadoId,
    tipo: "sistema",
    autor: "atendimento",
    texto: `Confirmação de resolução solicitada ao cliente (prazo até ${confirmacaoExpiraEm}).`,
    agora,
  }).catch(() => undefined);
  return {
    ok: true,
    chamadoId,
    protocolo: atual.protocolo,
    token,
    tokenExpiraEm,
    confirmacaoExpiraEm,
  };
}

export async function confirmarResolucao(
  db: D1Database,
  chamado: ChamadoResumo | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; resolvido: boolean } | Falha> {
  if (!chamado) return falha(404, "Link inválido ou expirado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  if (typeof corpo.resolvido !== "boolean") {
    return falha(400, "Informe se o problema foi resolvido (true/false).");
  }
  const comentario = lerTextoOpcional(corpo.comentario, 500);
  if (comentario === undefined) return falha(400, "Comentário inválido (até 500 caracteres).");
  let nota: number | null = null;
  if (corpo.notaSatisfacao !== undefined && corpo.notaSatisfacao !== null && corpo.notaSatisfacao !== "") {
    const n = Number(corpo.notaSatisfacao);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      return falha(400, "Nota de satisfação inválida (1 a 5).");
    }
    nota = n;
  }

  if (chamado.status === "fechado") {
    return falha(409, "Este chamado já foi encerrado.");
  }
  if (chamado.status !== "enviado") {
    return falha(409, "Envie primeiro as suas respostas para depois confirmar a resolução.");
  }
  if (!chamado.confirmacaoSolicitadaEm) {
    return falha(409, "O atendimento ainda não solicitou a sua confirmação.");
  }
  if (chamado.confirmacaoResolvido !== null) {
    return falha(409, "Sua resposta já foi registrada. Obrigado!");
  }

  const agora = agoraIso();
  await registrarConfirmacaoDoCliente(db, chamado.id, chamado.tenantId, {
    resolvido: corpo.resolvido,
    comentario,
    nota,
    agora,
  });
  await inserirEvento(db, {
    tenantId: chamado.tenantId,
    chamadoId: chamado.id,
    tipo: "mensagem_cliente",
    autor: "cliente",
    texto: corpo.resolvido
      ? `Cliente confirmou que o problema foi resolvido.${comentario ? ` Comentário: ${comentario}` : ""}`
      : `Cliente informou que o problema NÃO foi resolvido.${comentario ? ` Comentário: ${comentario}` : ""}`,
    agora,
  }).catch(() => undefined);
  return { ok: true, resolvido: corpo.resolvido };
}

/**
 * Encerra automaticamente os chamados cuja confirmação venceu sem
 * resposta do cliente. NÃO registra confirmação do cliente: o motivo
 * fica em finalizacao_motivo para o operador ver o que aconteceu.
 */
export async function finalizarConfirmacoesExpiradas(
  db: D1Database,
  agora: Date,
): Promise<number> {
  const expiradas = await listarConfirmacoesExpiradas(db, agora.toISOString());
  for (const c of expiradas) {
    await finalizarPorPrazoExpirado(db, c.id, c.tenantId, {
      agora: agora.toISOString(),
      motivo: `Encerrado automaticamente: cliente não respondeu à confirmação no prazo de ${PRAZO_CONFIRMACAO_HORAS}h.`,
    });
  }
  return expiradas.length;
}

/** Pendentes vencendo nas próximas 24h e ainda sem lembrete (para o Cron avisar o provedor). */
export async function listarConfirmacoesParaLembrete(
  db: D1Database,
  agora: Date,
): Promise<{ id: number; tenantId: number; protocolo: string; expiraEm: string }[]> {
  const ate = new Date(agora.getTime() + 24 * 3600_000).toISOString();
  return listarConfirmacoesAVencer(db, agora.toISOString(), ate);
}
