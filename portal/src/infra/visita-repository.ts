/** Visitas técnicas agendadas (agenda do provedor por chamado). */

export interface VisitaRow {
  id: number;
  tenant_id: number;
  chamado_id: number;
  tecnico: string;
  janela_inicio: string;
  janela_fim: string;
  observacao: string | null;
  status: string;
  criado_por: string;
  criado_em: string;
  atualizado_em: string;
  reagendada_para_id: number | null;
  reagendada_de_id: number | null;
  motivo_reagendamento: string | null;
}

export interface VisitaComChamado extends VisitaRow {
  protocolo: string | null;
  codigo_contrato: string | null;
  chamado_status: string | null;
}

const COLUNAS =
  "v.id, v.tenant_id, v.chamado_id, v.tecnico, v.janela_inicio, v.janela_fim, v.observacao, v.status, v.criado_por, v.criado_em, v.atualizado_em, v.reagendada_para_id, v.reagendada_de_id, v.motivo_reagendamento, c.protocolo, c.codigo_contrato, c.status AS chamado_status";

export async function inserirVisita(
  db: D1Database,
  dados: {
    tenantId: number;
    chamadoId: number;
    tecnico: string;
    janelaInicio: string;
    janelaFim: string;
    observacao: string | null;
    criadoPor: string;
    agora: string;
    reagendadaDeId?: number | null;
    motivoReagendamento?: string | null;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO visitas_tecnicas
         (tenant_id, chamado_id, tecnico, janela_inicio, janela_fim, observacao, status, criado_por, criado_em, atualizado_em, reagendada_de_id, motivo_reagendamento)
       VALUES (?, ?, ?, ?, ?, ?, 'agendada', ?, ?, ?, ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.chamadoId,
      dados.tecnico,
      dados.janelaInicio,
      dados.janelaFim,
      dados.observacao,
      dados.criadoPor,
      dados.agora,
      dados.agora,
      dados.reagendadaDeId ?? null,
      dados.motivoReagendamento ?? null,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarVisitasDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<VisitaComChamado[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS} FROM visitas_tecnicas v
         LEFT JOIN chamados c ON c.id = v.chamado_id
        WHERE v.chamado_id = ? AND v.tenant_id = ?
        ORDER BY v.janela_inicio ASC`,
    )
    .bind(chamadoId, tenantId)
    .all<VisitaComChamado>();
  return results;
}

export async function listarAgenda(
  db: D1Database,
  tenantId: number,
  de: string,
  ate: string,
): Promise<VisitaComChamado[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS} FROM visitas_tecnicas v
         LEFT JOIN chamados c ON c.id = v.chamado_id
        WHERE v.tenant_id = ? AND v.janela_fim >= ? AND v.janela_inicio <= ?
        ORDER BY v.janela_inicio ASC`,
    )
    .bind(tenantId, de, ate)
    .all<VisitaComChamado>();
  return results;
}

export async function buscarVisita(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<VisitaRow | null> {
  return db
    .prepare("SELECT * FROM visitas_tecnicas WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<VisitaRow>();
}

export async function atualizarStatusVisita(
  db: D1Database,
  id: number,
  tenantId: number,
  status: "concluida" | "cancelada",
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE visitas_tecnicas SET status = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?")
    .bind(status, agora, id, tenantId)
    .run();
}

/** Marca a visita antiga como reagendada (cancelada + ponte p/ a nova). */
export async function marcarVisitaReagendada(
  db: D1Database,
  visitaIdAntiga: number,
  tenantId: number,
  novaVisitaId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE visitas_tecnicas
          SET status = 'cancelada', reagendada_para_id = ?, atualizado_em = ?
        WHERE id = ? AND tenant_id = ? AND status = 'agendada'`,
    )
    .bind(novaVisitaId, agora, visitaIdAntiga, tenantId)
    .run();
}

export type FiltroAgenda =
  | "hoje"
  | "atrasadas"
  | "proximas"
  | "realizadas"
  | "nao_produtivas"
  | "reagendadas"
  | "todas";

export interface JanelasAgenda {
  agora: string;
  inicioHoje: string;
  fimHoje: string;
  ate7d: string;
  de30d: string;
  de90d: string;
}

const FILTROS_SQL: Record<FiltroAgenda, { sql: string; binds: (j: JanelasAgenda) => string[] }> = {
  hoje: {
    sql: "v.janela_inicio < ? AND v.janela_fim >= ?",
    binds: (j) => [j.fimHoje, j.inicioHoje],
  },
  atrasadas: {
    sql: "v.status = 'agendada' AND v.janela_fim < ?",
    binds: (j) => [j.agora],
  },
  proximas: {
    sql: "v.status = 'agendada' AND v.janela_fim >= ? AND v.janela_inicio <= ?",
    binds: (j) => [j.agora, j.ate7d],
  },
  realizadas: {
    sql: "v.status = 'concluida' AND v.janela_fim >= ? AND v.janela_fim <= ?",
    binds: (j) => [j.de30d, j.agora],
  },
  nao_produtivas: {
    sql: `v.status = 'cancelada' AND v.reagendada_para_id IS NULL
     AND v.janela_fim >= ?
     AND EXISTS (SELECT 1 FROM registros_campo r
                  WHERE r.visita_id = v.id AND r.tenant_id = v.tenant_id
                    AND r.status = 'aprovado' AND r.resultado = 'nao_produtiva')`,
    binds: (j) => [j.de30d],
  },
  reagendadas: {
    sql: "(v.reagendada_para_id IS NOT NULL OR v.reagendada_de_id IS NOT NULL) AND v.janela_fim >= ?",
    binds: (j) => [j.de90d],
  },
  todas: {
    sql: "v.janela_fim >= ?",
    binds: (j) => [j.de90d],
  },
};

export async function listarVisitasPorFiltro(
  db: D1Database,
  tenantId: number,
  filtro: FiltroAgenda,
  janelas: JanelasAgenda,
): Promise<VisitaComChamado[]> {
  const def = FILTROS_SQL[filtro];
  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS} FROM visitas_tecnicas v
         LEFT JOIN chamados c ON c.id = v.chamado_id
        WHERE v.tenant_id = ? AND (${def.sql})
        ORDER BY v.janela_inicio ASC LIMIT 200`,
    )
    .bind(tenantId, ...def.binds(janelas))
    .all<VisitaComChamado>();
  return results;
}

export interface ResumoAgenda {
  hoje: number;
  atrasadas: number;
  proximas7d: number;
  realizadas30d: number;
  naoProdutivas30d: number;
  reagendadas90d: number;
  precisaReagendar: number;
}

export async function contarResumoAgenda(
  db: D1Database,
  tenantId: number,
  janelas: JanelasAgenda,
): Promise<ResumoAgenda> {
  const row = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN v.janela_inicio < ? AND v.janela_fim >= ? THEN 1 ELSE 0 END) AS hoje,
         SUM(CASE WHEN v.status = 'agendada' AND v.janela_fim < ? THEN 1 ELSE 0 END) AS atrasadas,
         SUM(CASE WHEN v.status = 'agendada' AND v.janela_fim >= ? AND v.janela_inicio <= ? THEN 1 ELSE 0 END) AS proximas7d,
         SUM(CASE WHEN v.status = 'concluida' AND v.janela_fim >= ? AND v.janela_fim <= ? THEN 1 ELSE 0 END) AS realizadas30d,
         SUM(CASE WHEN v.status = 'cancelada' AND v.reagendada_para_id IS NULL AND v.janela_fim >= ?
                   AND EXISTS (SELECT 1 FROM registros_campo r
                                WHERE r.visita_id = v.id AND r.tenant_id = v.tenant_id
                                  AND r.status = 'aprovado' AND r.resultado = 'nao_produtiva')
                  THEN 1 ELSE 0 END) AS naoProdutivas30d,
         SUM(CASE WHEN (v.reagendada_para_id IS NOT NULL OR v.reagendada_de_id IS NOT NULL)
                   AND v.janela_fim >= ? THEN 1 ELSE 0 END) AS reagendadas90d
       FROM visitas_tecnicas v
      WHERE v.tenant_id = ?`,
    )
    .bind(
      janelas.fimHoje,
      janelas.inicioHoje,
      janelas.agora,
      janelas.agora,
      janelas.ate7d,
      janelas.de30d,
      janelas.agora,
      janelas.de30d,
      janelas.de90d,
      tenantId,
    )
    .first<Record<string, number | null>>();
  const n = (v: number | null | undefined) => (typeof v === "number" ? v : 0);
  const atrasadas = n(row?.atrasadas);
  const naoProdutivas = n(row?.naoProdutivas30d);
  return {
    hoje: n(row?.hoje),
    atrasadas,
    proximas7d: n(row?.proximas7d),
    realizadas30d: n(row?.realizadas30d),
    naoProdutivas30d: naoProdutivas,
    reagendadas90d: n(row?.reagendadas90d),
    precisaReagendar: atrasadas + naoProdutivas,
  };
}

export interface VisitaPrecisaReagendar extends VisitaComChamado {
  motivo_precisa: string;
}

/**
 * Quem precisa de (re)agendamento: visita agendada vencida, ou visita
 * cancelada por visita não produtiva aprovada (sem reagendamento).
 */
export async function listarPrecisaReagendar(
  db: D1Database,
  tenantId: number,
  janelas: JanelasAgenda,
): Promise<VisitaPrecisaReagendar[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS}, CASE
             WHEN v.status = 'agendada' THEN 'vencida'
             ELSE 'nao_produtiva'
           END AS motivo_precisa
         FROM visitas_tecnicas v
         LEFT JOIN chamados c ON c.id = v.chamado_id
        WHERE v.tenant_id = ?
          AND v.janela_fim >= ?
          AND (
            (v.status = 'agendada' AND v.janela_fim < ?)
            OR (v.status = 'cancelada' AND v.reagendada_para_id IS NULL
                AND EXISTS (SELECT 1 FROM registros_campo r
                             WHERE r.visita_id = v.id AND r.tenant_id = v.tenant_id
                               AND r.status = 'aprovado' AND r.resultado = 'nao_produtiva'))
          )
        ORDER BY v.janela_fim ASC LIMIT 50`,
    )
    .bind(tenantId, janelas.de90d, janelas.agora)
    .all<VisitaPrecisaReagendar>();
  return results;
}

/**
 * Liga a visita antiga (já cancelada, ex.: não produtiva) à nova visita
 * criada para retomar o atendimento — a cadeia reagendada_* fica completa
 * sem mudar o status dela.
 */
export async function vincularReagendadaPara(
  db: D1Database,
  visitaIdAntiga: number,
  tenantId: number,
  novaVisitaId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE visitas_tecnicas
          SET reagendada_para_id = ?, atualizado_em = ?
        WHERE id = ? AND tenant_id = ?`,
    )
    .bind(novaVisitaId, agora, visitaIdAntiga, tenantId)
    .run();
}
