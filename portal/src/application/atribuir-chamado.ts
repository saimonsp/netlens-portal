import {
  atualizarAtribuicao,
  buscarParaAtribuicao,
} from "../infra/chamado-write-repository";
import { PRIORIDADES, prazoSlaIso } from "../util";
import { lerTextoOpcional } from "./validacao";

/** Caso de uso: atualizar responsável/prioridade (e o prazo de SLA da criação). */
export type ResultadoAtribuirChamado =
  | {
      ok: true;
      chamadoId: number;
      responsavel: string | null;
      prioridade: string;
      prazoAtendimentoEm: string;
    }
  | { ok: false; status: 400 | 404; erro: string };

function falha(status: 400 | 404, erro: string): ResultadoAtribuirChamado {
  return { ok: false, status, erro };
}

/**
 * `corpoValido=false` quando o handler não conseguiu ler o JSON: o
 * chamado continua sendo buscado antes (ordem histórica) e só então o
 * erro de corpo é devolvido.
 */
export async function atribuirChamado(
  db: D1Database,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
  tenantId: number,
): Promise<ResultadoAtribuirChamado> {
  const atual = await buscarParaAtribuicao(db, chamadoId, tenantId);
  if (!atual) return falha(404, "Chamado não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpoJson = entrada.corpo as Record<string, unknown>;

  const temResponsavel = "responsavel" in corpoJson;
  const responsavelLido = temResponsavel
    ? lerTextoOpcional(corpoJson.responsavel)
    : atual.responsavel;
  if (responsavelLido === undefined) {
    return falha(400, "Responsável inválido (até 80 caracteres).");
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
      return falha(400, "Prioridade deve ser baixa, normal, alta ou urgente.");
    }
    prioridade = prioridadeBruta;
  }
  if (!temResponsavel && !temPrioridade) {
    return falha(400, "Informe o responsável ou a prioridade.");
  }

  const prazoAtendimentoEm = prazoSlaIso(atual.criadoEm, prioridade);
  await atualizarAtribuicao(db, chamadoId, tenantId, {
    responsavel: responsavelLido,
    prioridade,
    prazoAtendimentoEm,
  });

  return { ok: true, chamadoId, responsavel: responsavelLido, prioridade, prazoAtendimentoEm };
}
