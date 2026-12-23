/** Regras de automação por tenant + varreduras do Cron (escalonamento). */

export interface RegraRow {
  id: number;
  tenant_id: number;
  nome: string;
  evento: string;
  acao: string;
  grupo_id: number | null;
  ativo: number;
  criado_em: string;
}

export async function inserirRegra(
  db: D1Database,
  dados: { tenantId: number; nome: string; evento: string; acao: string; grupoId: number | null; agora: string },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO regras_automacao (tenant_id, nome, evento, acao, grupo_id, ativo, criado_em)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
    )
    .bind(dados.tenantId, dados.nome, dados.evento, dados.acao, dados.grupoId, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function atualizarRegra(
  db: D1Database,
  dados: {
    tenantId: number;
    id: number;
    nome: string;
    evento: string;
    acao: string;
    grupoId: number | null;
    ativo: boolean | null;
  },
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE regras_automacao SET nome = ?, evento = ?, acao = ?, grupo_id = ?, ativo = COALESCE(?, ativo) WHERE id = ? AND tenant_id = ?",
    )
    .bind(
      dados.nome,
      dados.evento,
      dados.acao,
      dados.grupoId,
      dados.ativo === null ? null : dados.ativo ? 1 : 0,
      dados.id,
      dados.tenantId,
    )
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function excluirRegra(
  db: D1Database,
  tenantId: number,
  id: number,
): Promise<boolean> {
  const r = await db
    .prepare("DELETE FROM regras_automacao WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function listarRegras(db: D1Database, tenantId: number): Promise<RegraRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM regras_automacao WHERE tenant_id = ? ORDER BY criado_em ASC")
    .bind(tenantId)
    .all<RegraRow>();
  return results;
}

export interface ChamadoVarredura {
  id: number;
  protocolo: string;
  prazoEm: string | null;
  criadoEm: string;
}

/** Chamados com prazo (cru) vencido ainda não escalonados, fora da pausa de confirmação. */
export async function listarSLAVencidos(
  db: D1Database,
  tenantId: number,
  agora: string,
): Promise<ChamadoVarredura[]> {
  const { results } = await db
    .prepare(
      `SELECT id, protocolo, prazo_atendimento_em AS prazoEm, criado_em AS criadoEm FROM chamados
        WHERE tenant_id = ? AND status IN ('aguardando', 'enviado')
          AND prazo_atendimento_em IS NOT NULL AND prazo_atendimento_em <= ?
          AND sla_escalado_em IS NULL
          AND NOT (sla_pausado_em IS NOT NULL AND confirmacao_em IS NULL AND confirmacao_solicitada_em IS NOT NULL)`,
    )
    .bind(tenantId, agora)
    .all<ChamadoVarredura>();
  return results;
}

export async function marcarEscalado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  agora: string,
  grupoId: number | null,
): Promise<void> {
  if (grupoId !== null) {
    await db
      .prepare("UPDATE chamados SET sla_escalado_em = ?, grupo_id = ? WHERE id = ? AND tenant_id = ?")
      .bind(agora, grupoId, chamadoId, tenantId)
      .run();
  } else {
    await db
      .prepare("UPDATE chamados SET sla_escalado_em = ? WHERE id = ? AND tenant_id = ?")
      .bind(agora, chamadoId, tenantId)
      .run();
  }
}

/** Chamados abertos há mais de 24h sem responsável e ainda não avisados. */
export async function listarSemResponsavel24h(
  db: D1Database,
  tenantId: number,
  corte: string,
): Promise<ChamadoVarredura[]> {
  const { results } = await db
    .prepare(
      `SELECT id, protocolo, prazo_atendimento_em AS prazoEm, criado_em AS criadoEm FROM chamados
        WHERE tenant_id = ? AND status IN ('aguardando', 'enviado')
          AND responsavel IS NULL AND criado_em <= ? AND sem_responsavel_avisado_em IS NULL`,
    )
    .bind(tenantId, corte)
    .all<ChamadoVarredura>();
  return results;
}

export async function marcarSemResponsavelAvisado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE chamados SET sem_responsavel_avisado_em = ? WHERE id = ? AND tenant_id = ?")
    .bind(agora, chamadoId, tenantId)
    .run();
}

export async function atribuirGrupoAoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  grupoId: number,
): Promise<void> {
  await db
    .prepare("UPDATE chamados SET grupo_id = ? WHERE id = ? AND tenant_id = ?")
    .bind(grupoId, chamadoId, tenantId)
    .run();
}
