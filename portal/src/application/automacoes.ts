import {
  atualizarRegra,
  excluirRegra,
  inserirRegra,
  listarRegras,
  listarSLAVencidos,
  listarSemResponsavel24h,
  atribuirGrupoAoChamado,
  marcarEscalado,
  marcarSemResponsavelAvisado,
  type RegraRow,
} from "../infra/automacao-repository";
import { buscarGrupo } from "../infra/operacao-repository";
import { listarTenantsAtivos } from "../infra/tenant-repository";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { lerTextoOpcional } from "./validacao";

/**
 * Automações/escalonamento por tenant (Sprint 4): regras cadastradas
 * pelo atendente; o Cron executa as varreduras e avisa pelos canais já
 * configurados (webhook/e-mail do tenant). Sem regra ativa para o
 * evento, nada é disparado para aquele tenant.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

export interface RegraResumo {
  id: number;
  nome: string;
  evento: string;
  acao: string;
  grupoId: number | null;
  ativo: boolean;
}

export function resumoRegra(r: RegraRow): RegraResumo {
  return {
    id: r.id,
    nome: r.nome,
    evento: r.evento,
    acao: r.acao,
    grupoId: r.grupo_id,
    ativo: r.ativo === 1,
  };
}

const EVENTOS = ["sla_vencido", "sem_responsavel_24h"] as const;
const ACOES = ["notificar", "atribuir_grupo"] as const;

export async function criarRegraAutomacao(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; regra: RegraResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 120);
  if (!nome) return falha(400, "Informe o nome da regra (até 120 caracteres).");
  if (!(EVENTOS as readonly string[]).includes(corpo.evento as string)) {
    return falha(400, "Evento inválido (sla_vencido ou sem_responsavel_24h).");
  }
  const acao = corpo.acao === undefined || corpo.acao === "" ? "notificar" : corpo.acao;
  if (!(ACOES as readonly string[]).includes(acao as string)) {
    return falha(400, "Ação inválida (notificar ou atribuir_grupo).");
  }
  let grupoId: number | null = null;
  if (acao === "atribuir_grupo") {
    const gid = Number(corpo.grupoId);
    if (!Number.isInteger(gid) || gid < 1) {
      return falha(400, "Informe o grupo de destino do escalonamento.");
    }
    const grupo = await buscarGrupo(db, gid, identidade.tenantId);
    if (!grupo) return falha(404, "Grupo não encontrado.");
    grupoId = gid;
  }
  const agora = agoraIso();
  const id = await inserirRegra(db, {
    tenantId: identidade.tenantId,
    nome,
    evento: corpo.evento as string,
    acao: acao as string,
    grupoId,
    agora,
  });
  return {
    ok: true,
    regra: { id, nome, evento: corpo.evento as string, acao: acao as string, grupoId, ativo: true },
  };
}

export async function atualizarRegraDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; id: number } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Regra inválida.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 120);
  if (!nome) return falha(400, "Informe o nome da regra (até 120 caracteres).");
  if (!(EVENTOS as readonly string[]).includes(corpo.evento as string)) {
    return falha(400, "Evento inválido (sla_vencido ou sem_responsavel_24h).");
  }
  const acao = corpo.acao === undefined || corpo.acao === "" ? "notificar" : corpo.acao;
  if (!(ACOES as readonly string[]).includes(acao as string)) {
    return falha(400, "Ação inválida (notificar ou atribuir_grupo).");
  }
  let grupoId: number | null = null;
  if (acao === "atribuir_grupo") {
    const gid = Number(corpo.grupoId);
    if (!Number.isInteger(gid) || gid < 1) {
      return falha(400, "Informe o grupo de destino do escalonamento.");
    }
    const grupo = await buscarGrupo(db, gid, identidade.tenantId);
    if (!grupo) return falha(404, "Grupo não encontrado.");
    grupoId = gid;
  }
  const ativo = corpo.ativo === undefined ? null : corpo.ativo === true;
  const atualizou = await atualizarRegra(db, {
    tenantId: identidade.tenantId,
    id,
    nome,
    evento: corpo.evento as string,
    acao: acao as string,
    grupoId,
    ativo,
  });
  if (!atualizou) return falha(404, "Regra não encontrada.");
  return { ok: true, id };
}

export async function excluirRegraDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Regra inválida.");
  const excluiu = await excluirRegra(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Regra não encontrada.");
  return { ok: true };
}

export async function listarRegrasDoTenant(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; regras: RegraResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarRegras(db, identidade.tenantId);
  return { ok: true, regras: lista.map(resumoRegra) };
}

export interface AlvoAutomacao {
  tenantId: number;
  tipo: string;
  protocolo: string;
  detalhe: string;
}

/**
 * Varreduras do Cron: escalona SLA vencido (1x por chamado) e avisa
 * chamado sem responsável há mais de 24h (1x). Devolve ações executadas.
 */
export async function executarAutomacoes(
  db: D1Database,
  agora: Date,
  avisar: (alvo: AlvoAutomacao) => Promise<void>,
): Promise<number> {
  const tenants = await listarTenantsAtivos(db).catch(() => []);
  const agoraIso = agora.toISOString();
  let acoes = 0;
  for (const tenant of tenants) {
    const regras = (await listarRegras(db, tenant.id).catch(() => [])).filter(
      (r) => r.ativo === 1,
    );
    // Com regras do mesmo evento, a de escalonamento (atribuir_grupo) tem precedência sobre só avisar.
    const regraVencido =
      regras.find((r) => r.evento === "sla_vencido" && r.acao === "atribuir_grupo") ??
      regras.find((r) => r.evento === "sla_vencido");
    if (regraVencido) {
      const vencidos = await listarSLAVencidos(db, tenant.id, agoraIso).catch(() => []);
      for (const c of vencidos) {
        const grupoId = regraVencido.acao === "atribuir_grupo" ? regraVencido.grupo_id : null;
        await marcarEscalado(db, c.id, tenant.id, agoraIso, grupoId);
        await avisar({
          tenantId: tenant.id,
          tipo: "sla_vencido",
          protocolo: c.protocolo,
          detalhe: grupoId
            ? `SLA vencido — escalado para o grupo ${grupoId}.`
            : "SLA vencido sem escalonamento configurado.",
        }).catch(() => undefined);
        acoes++;
      }
    }
    const regraSemResp =
      regras.find((r) => r.evento === "sem_responsavel_24h" && r.acao === "atribuir_grupo") ??
      regras.find((r) => r.evento === "sem_responsavel_24h");
    if (regraSemResp) {
      const corte = new Date(agora.getTime() - 24 * 3600_000).toISOString();
      const semResp = await listarSemResponsavel24h(db, tenant.id, corte).catch(() => []);
      for (const c of semResp) {
        if (regraSemResp.acao === "atribuir_grupo" && regraSemResp.grupo_id !== null) {
          await atribuirGrupoAoChamado(db, c.id, tenant.id, regraSemResp.grupo_id);
        }
        await marcarSemResponsavelAvisado(db, c.id, tenant.id, agoraIso);
        await avisar({
          tenantId: tenant.id,
          tipo: "sem_responsavel_24h",
          protocolo: c.protocolo,
          detalhe: "Chamado aberto há mais de 24h sem responsável.",
        }).catch(() => undefined);
        acoes++;
      }
    }
  }
  return acoes;
}

/** Regras padrão semeadas na criação de tenant (espelham o comportamento-base). */
export async function semearRegrasPadrao(db: D1Database, tenantId: number): Promise<void> {
  const agora = agoraIso();
  for (const [nome, evento] of [
    ["SLA vencido: avisar", "sla_vencido"],
    ["Sem responsável há 24h: avisar", "sem_responsavel_24h"],
  ] as const) {
    await inserirRegra(db, {
      tenantId,
      nome,
      evento,
      acao: "notificar",
      grupoId: null,
      agora,
    }).catch(() => undefined);
  }
}
