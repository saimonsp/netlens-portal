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
  chamado_id: number | null;
  visita_id: number | null;
  resultado: string | null;
  motivo_nao_produtiva: string | null;
  servico_executado: string | null;
  sinal_antes_dbm: number | null;
  sinal_depois_dbm: number | null;
  los_aceso: string | null;
  modelo_equipamento: string | null;
  serial_equipamento: string | null;
  serial_retirado: string | null;
  cliente_presente: number | null;
  download_local_mbps: number | null;
  upload_local_mbps: number | null;
  proxima_acao: string | null;
  iniciado_em: string | null;
  concluido_em: string | null;
  foto_r2_key: string | null;
  protocolo: string | null;
}

export interface InserirRegistroCampoDados {
  tenantId: number;
  clientUuid: string;
  codigoContrato: string;
  tipo: string;
  leitura: string | null;
  observacao: string | null;
  chamadoId: number | null;
  visitaId: number | null;
  resultado: string | null;
  motivoNaoProdutiva: string | null;
  servicoExecutado: string | null;
  sinalAntesDbm: number | null;
  sinalDepoisDbm: number | null;
  losAceso: string | null;
  modeloEquipamento: string | null;
  serialEquipamento: string | null;
  serialRetirado: string | null;
  clientePresente: boolean | null;
  downloadLocalMbps: number | null;
  uploadLocalMbps: number | null;
  proximaAcao: string | null;
  iniciadoEm: string | null;
  concluidoEm: string | null;
  agora: string;
}

export async function inserirRegistroCampo(
  db: D1Database,
  dados: InserirRegistroCampoDados,
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO registros_campo
         (tenant_id, client_uuid, codigo_contrato, tipo, leitura, observacao, status, criado_em,
          chamado_id, visita_id, resultado, motivo_nao_produtiva, servico_executado,
          sinal_antes_dbm, sinal_depois_dbm, los_aceso, modelo_equipamento, serial_equipamento,
          serial_retirado, cliente_presente, download_local_mbps, upload_local_mbps,
          proxima_acao, iniciado_em, concluido_em)
       VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.clientUuid,
      dados.codigoContrato,
      dados.tipo,
      dados.leitura,
      dados.observacao,
      dados.agora,
      dados.chamadoId,
      dados.visitaId,
      dados.resultado,
      dados.motivoNaoProdutiva,
      dados.servicoExecutado,
      dados.sinalAntesDbm,
      dados.sinalDepoisDbm,
      dados.losAceso,
      dados.modeloEquipamento,
      dados.serialEquipamento,
      dados.serialRetirado,
      dados.clientePresente === null ? null : dados.clientePresente ? 1 : 0,
      dados.downloadLocalMbps,
      dados.uploadLocalMbps,
      dados.proximaAcao,
      dados.iniciadoEm,
      dados.concluidoEm,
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
    .prepare(
      `SELECT r.*, c.protocolo AS protocolo FROM registros_campo r
         LEFT JOIN chamados c ON c.id = r.chamado_id AND c.tenant_id = r.tenant_id
        WHERE r.id = ? AND r.tenant_id = ?`,
    )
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
      `SELECT r.*, c.protocolo AS protocolo FROM registros_campo r
         LEFT JOIN chamados c ON c.id = r.chamado_id AND c.tenant_id = r.tenant_id
        WHERE r.tenant_id = ? AND r.status = ? ORDER BY r.criado_em ASC`,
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

// ---- Contexto do contrato para a tela de campo (Fase 1) ----

export interface ChamadoDoContrato {
  id: number;
  protocolo: string;
  status: string;
  prioridade: string;
  tecnologia: string;
  tipo: string;
  criado_em: string;
  prazo_atendimento_em: string | null;
}

export async function listarChamadosDoContrato(
  db: D1Database,
  tenantId: number,
  codigoContrato: string,
): Promise<ChamadoDoContrato[]> {
  const { results } = await db
    .prepare(
      `SELECT id, protocolo, status, prioridade, tecnologia, tipo, criado_em, prazo_atendimento_em
         FROM chamados
        WHERE tenant_id = ? AND codigo_contrato = ?
        ORDER BY criado_em DESC LIMIT 20`,
    )
    .bind(tenantId, codigoContrato)
    .all<ChamadoDoContrato>();
  return results;
}

export interface VisitaDoContrato {
  id: number;
  chamado_id: number;
  protocolo: string | null;
  tecnico: string;
  janela_inicio: string;
  janela_fim: string;
  status: string;
}

export async function listarVisitasDoContrato(
  db: D1Database,
  tenantId: number,
  codigoContrato: string,
): Promise<VisitaDoContrato[]> {
  const { results } = await db
    .prepare(
      `SELECT v.id, v.chamado_id, c.protocolo AS protocolo, v.tecnico,
              v.janela_inicio, v.janela_fim, v.status
         FROM visitas_tecnicas v
         JOIN chamados c ON c.id = v.chamado_id AND c.tenant_id = v.tenant_id
        WHERE v.tenant_id = ? AND c.codigo_contrato = ?
        ORDER BY v.janela_inicio DESC LIMIT 20`,
    )
    .bind(tenantId, codigoContrato)
    .all<VisitaDoContrato>();
  return results;
}

export interface UltimaColetaDoContrato {
  status: string;
  resultado_json: string | null;
  equipamento_provedor_identificacao: string | null;
  criado_em: string;
}

export async function buscarUltimaColetaDoContrato(
  db: D1Database,
  tenantId: number,
  codigoContrato: string,
): Promise<UltimaColetaDoContrato | null> {
  const row = await db
    .prepare(
      `SELECT status, resultado_json, equipamento_provedor_identificacao, criada_em AS criado_em
         FROM coletas_tecnicas
        WHERE tenant_id = ? AND identificacao_cliente = ?
        ORDER BY criada_em DESC LIMIT 1`,
    )
    .bind(tenantId, codigoContrato)
    .first<UltimaColetaDoContrato>();
  return row ?? null;
}

export async function buscarContratos(
  db: D1Database,
  tenantId: number,
  busca: string,
): Promise<{ codigo: string; totalChamados: number; ultimoEm: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT codigo_contrato AS codigo, COUNT(*) AS totalChamados, MAX(criado_em) AS ultimoEm
         FROM chamados
        WHERE tenant_id = ? AND codigo_contrato LIKE ?
        GROUP BY codigo_contrato
        ORDER BY ultimoEm DESC LIMIT 20`,
    )
    .bind(tenantId, `%${busca}%`)
    .all<{ codigo: string; totalChamados: number; ultimoEm: string }>();
  return results;
}

/** Liga a foto (R2) ao registro sincronizado pelo client_uuid. */
export async function anexarFotoRegistro(
  db: D1Database,
  tenantId: number,
  clientUuid: string,
  chave: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE registros_campo SET foto_r2_key = ? WHERE tenant_id = ? AND client_uuid = ?",
    )
    .bind(chave, tenantId, clientUuid)
    .run();
}
