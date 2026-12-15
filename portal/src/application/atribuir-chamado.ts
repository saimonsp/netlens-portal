import {
  atualizarAtribuicao,
  buscarParaAtribuicao,
} from "../infra/chamado-write-repository";
import { PRIORIDADES, horasPorPrioridade, prazoSlaIso } from "../util";
import { buscarGrupo } from "../infra/operacao-repository";
import { prazoComHorarioComercial, type ConfigSla } from "./sla";
import { TIPOS_CHAMADO, lerTextoOpcional, normalizarTags } from "./validacao";

/** Caso de uso: atualizar responsável/prioridade (e o prazo de SLA da criação). */
export type ResultadoAtribuirChamado =
  | {
      ok: true;
      chamadoId: number;
      responsavel: string | null;
      prioridade: string;
      prazoAtendimentoEm: string;
      tipo: string;
      categoria: string | null;
      subcategoria: string | null;
      tags: string[];
      grupoId: number | null;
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
  slaConfig: ConfigSla | null = null,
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
  let tipo = atual.tipo || "incidente";
  const temTipo = "tipo" in corpoJson && corpoJson.tipo !== undefined && corpoJson.tipo !== "";
  if (temTipo) {
    if (!(TIPOS_CHAMADO as readonly string[]).includes(corpoJson.tipo as string)) {
      return falha(400, "Tipo de chamado inválido (incidente, requisicao ou informacao).");
    }
    tipo = corpoJson.tipo as string;
  }
  let categoria = atual.categoria;
  const temCategoria = "categoria" in corpoJson;
  if (temCategoria) {
    const lida = lerTextoOpcional(corpoJson.categoria, 80);
    if (lida === undefined) return falha(400, "Categoria inválida (até 80 caracteres).");
    categoria = lida;
  }
  let subcategoria = atual.subcategoria;
  const temSubcategoria = "subcategoria" in corpoJson;
  if (temSubcategoria) {
    const lida = lerTextoOpcional(corpoJson.subcategoria, 80);
    if (lida === undefined) return falha(400, "Subcategoria inválida (até 80 caracteres).");
    subcategoria = lida;
  }
  let tags = atual.tags;
  const temTags = "tags" in corpoJson;
  if (temTags) {
    const lidas = normalizarTags(corpoJson.tags);
    if (lidas === undefined) return falha(400, "Tags inválidas (máx. 10, até 30 caracteres cada).");
    tags = lidas;
  }

  let grupoId = atual.grupoId;
  const temGrupo = "grupoId" in corpoJson;
  if (temGrupo) {
    if (corpoJson.grupoId === null || corpoJson.grupoId === "") {
      grupoId = null;
    } else {
      const gid = Number(corpoJson.grupoId);
      if (!Number.isInteger(gid) || gid < 1) return falha(400, "Grupo inválido.");
      const grupo = await buscarGrupo(db, gid, tenantId);
      if (!grupo) return falha(404, "Grupo não encontrado.");
      grupoId = gid;
    }
  }

  if (!temResponsavel && !temPrioridade && !temTipo && !temCategoria && !temSubcategoria && !temTags && !temGrupo) {
    return falha(400, "Informe o responsável ou a prioridade.");
  }

  const prazoAtendimentoEm = slaConfig
    ? prazoComHorarioComercial(atual.criadoEm, horasPorPrioridade(prioridade), slaConfig)
    : prazoSlaIso(atual.criadoEm, prioridade);
  await atualizarAtribuicao(db, chamadoId, tenantId, {
    responsavel: responsavelLido,
    prioridade,
    prazoAtendimentoEm,
    tipo,
    categoria,
    subcategoria,
    tagsJson: JSON.stringify(tags),
    grupoId,
  });

  return {
    ok: true,
    chamadoId,
    responsavel: responsavelLido,
    prioridade,
    prazoAtendimentoEm,
    tipo,
    categoria,
    subcategoria,
    tags,
    grupoId,
  };
}
