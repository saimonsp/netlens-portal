/**
 * Repositório D1 dos registros de campo (Fase E2): coleta offline do
 * técnico sincronizada depois, com aprovação do atendente.
 */

export interface RegistroCampoRow {
  id: number;
  tenant_id: number;
  client_uuid: string;
  codigo_contrato: string;
  tipo: string;
  leitura: string | null;
  observacao: string | null;
  status: string;
  criado_em: string;
  decidido_em: string | null;
  decidido_por: string | null;
}

export async function inserirRegistroCampo(
  db: D1Database,
  dados: {
    tenantId: number;
    clientUuid: string;
    codigoContrato: string;
    tipo: string;
    leitura: string | null;
    observacao: string | null;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO registros_campo
         (tenant_id, client_uuid, codigo_contrato, tipo, leitura, observacao, status, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?)`,
    )
    .bind(
      dados.tenantId,
      dados.clientUuid,
      dados.codigoContrato,
      dados.tipo,
      dados.leitura,
      dados.observacao,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function buscarRegistroPorClientUuid(
  db: D1Database,
  tenantId: number,
  clientUuid: string,
): Promise<RegistroCampoRow | null> {
  return db
    .prepare("SELECT * FROM registros_campo WHERE tenant_id = ? AND client_uuid = ?")
    .bind(tenantId, clientUuid)
    .first<RegistroCampoRow>();
}

export async function buscarRegistroCampo(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<RegistroCampoRow | null> {
  return db
    .prepare("SELECT * FROM registros_campo WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<RegistroCampoRow>();
}

export async function listarRegistrosPorStatus(
  db: D1Database,
  tenantId: number,
  status: string,
): Promise<RegistroCampoRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM registros_campo WHERE tenant_id = ? AND status = ? ORDER BY criado_em ASC",
    )
    .bind(tenantId, status)
    .all<RegistroCampoRow>();
  return results;
}

export async function decidirRegistroCampo(
  db: D1Database,
  id: number,
  tenantId: number,
  status: "aprovado" | "rejeitado",
  decididoPor: string,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE registros_campo
          SET status = ?, decidido_por = ?, decidido_em = ?
        WHERE id = ? AND tenant_id = ? AND status = 'pendente'`,
    )
    .bind(status, decididoPor, agora, id, tenantId)
    .run();
}
