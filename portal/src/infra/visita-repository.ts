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
}

export interface VisitaComChamado extends VisitaRow {
  protocolo: string | null;
  codigo_contrato: string | null;
  chamado_status: string | null;
}

const COLUNAS =
  "v.id, v.tenant_id, v.chamado_id, v.tecnico, v.janela_inicio, v.janela_fim, v.observacao, v.status, v.criado_por, v.criado_em, v.atualizado_em, c.protocolo, c.codigo_contrato, c.status AS chamado_status";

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
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO visitas_tecnicas
         (tenant_id, chamado_id, tecnico, janela_inicio, janela_fim, observacao, status, criado_por, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, 'agendada', ?, ?, ?)`,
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
