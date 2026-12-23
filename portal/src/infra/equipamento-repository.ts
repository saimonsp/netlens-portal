/**
 * Repositório D1 de equipamentos do provedor e coletas técnicas (Fase G).
 * Equipamentos ativos do provedor são cadastrados por identificação;
 * coletas são solicitadas por chamado identificando o equipamento do
 * cliente e executadas pelo coletor na rede do provedor.
 */

export interface EquipamentoProvedorRow {
  id: number;
  tenant_id: number;
  identificacao: string;
  nome: string;
  tipo: string;
  endereco: string | null;
  local: string | null;
  observacao: string | null;
  ativo: number;
  criado_em: string;
  atualizado_em: string;
}

export async function inserirEquipamentoProvedor(
  db: D1Database,
  dados: {
    tenantId: number;
    identificacao: string;
    nome: string;
    tipo: string;
    endereco: string | null;
    local: string | null;
    observacao: string | null;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO equipamentos_provedor
         (tenant_id, identificacao, nome, tipo, endereco, local, observacao, ativo, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.identificacao,
      dados.nome,
      dados.tipo,
      dados.endereco,
      dados.local,
      dados.observacao,
      dados.agora,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function atualizarEquipamentoProvedor(
  db: D1Database,
  dados: {
    tenantId: number;
    id: number;
    identificacao: string;
    nome: string;
    tipo: string;
    endereco: string | null;
    local: string | null;
    observacao: string | null;
    agora: string;
  },
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE equipamentos_provedor SET identificacao = ?, nome = ?, tipo = ?, endereco = ?, local = ?, observacao = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(
      dados.identificacao,
      dados.nome,
      dados.tipo,
      dados.endereco,
      dados.local,
      dados.observacao,
      dados.agora,
      dados.id,
      dados.tenantId,
    )
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function excluirEquipamentoProvedor(
  db: D1Database,
  tenantId: number,
  id: number,
): Promise<boolean> {
  const r = await db
    .prepare("DELETE FROM equipamentos_provedor WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export async function contarColetasDoEquipamento(
  db: D1Database,
  tenantId: number,
  id: number,
): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM coletas_tecnicas WHERE equipamento_provedor_id = ? AND tenant_id = ?",
    )
    .bind(id, tenantId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function listarEquipamentosProvedor(
  db: D1Database,
  tenantId: number,
): Promise<EquipamentoProvedorRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM equipamentos_provedor WHERE tenant_id = ? AND ativo = 1 ORDER BY nome",
    )
    .bind(tenantId)
    .all<EquipamentoProvedorRow>();
  return results;
}

export async function buscarEquipamentoProvedor(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<EquipamentoProvedorRow | null> {
  return db
    .prepare("SELECT * FROM equipamentos_provedor WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<EquipamentoProvedorRow>();
}

export interface ColetaRow {
  id: number;
  tenant_id: number;
  chamado_id: number | null;
  identificacao_cliente: string;
  equipamento_provedor_id: number | null;
  equipamento_provedor_identificacao: string | null;
  status: string;
  solicitado_por: string;
  criada_em: string;
  concluida_em: string | null;
  erro: string | null;
  resultado_json: string | null;
}

export async function inserirColetaTecnica(
  db: D1Database,
  dados: {
    tenantId: number;
    chamadoId: number | null;
    identificacaoCliente: string;
    equipamentoProvedorId: number | null;
    equipamentoProvedorIdentificacao: string | null;
    solicitadoPor: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO coletas_tecnicas
         (tenant_id, chamado_id, identificacao_cliente, equipamento_provedor_id,
          equipamento_provedor_identificacao, status, solicitado_por, criada_em)
       VALUES (?, ?, ?, ?, ?, 'pendente', ?, ?)`,
    )
    .bind(
      dados.tenantId,
      dados.chamadoId,
      dados.identificacaoCliente,
      dados.equipamentoProvedorId,
      dados.equipamentoProvedorIdentificacao,
      dados.solicitadoPor,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

/** Coleta pendente idêntica já existente (mesmo chamado/identificação/provedor). */
export async function buscarColetaPendenteMesma(
  db: D1Database,
  tenantId: number,
  chamadoId: number,
  identificacaoCliente: string,
  equipamentoProvedorId: number | null,
): Promise<ColetaRow | null> {
  if (equipamentoProvedorId === null) {
    return db
      .prepare(
        `SELECT * FROM coletas_tecnicas
          WHERE tenant_id = ? AND chamado_id = ? AND identificacao_cliente = ?
            AND equipamento_provedor_id IS NULL AND status = 'pendente'`,
      )
      .bind(tenantId, chamadoId, identificacaoCliente)
      .first<ColetaRow>();
  }
  return db
    .prepare(
      `SELECT * FROM coletas_tecnicas
        WHERE tenant_id = ? AND chamado_id = ? AND identificacao_cliente = ?
          AND equipamento_provedor_id = ? AND status = 'pendente'`,
    )
    .bind(tenantId, chamadoId, identificacaoCliente, equipamentoProvedorId)
    .first<ColetaRow>();
}

export async function listarColetasDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<ColetaRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM coletas_tecnicas WHERE chamado_id = ? AND tenant_id = ? ORDER BY criada_em DESC",
    )
    .bind(chamadoId, tenantId)
    .all<ColetaRow>();
  return results;
}

export async function buscarColetaTecnica(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<ColetaRow | null> {
  return db
    .prepare("SELECT * FROM coletas_tecnicas WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<ColetaRow>();
}

export interface ColetaPendenteColetor extends ColetaRow {
  provedor_endereco: string | null;
  provedor_tipo: string | null;
  provedor_nome: string | null;
}

/** Fila do coletor na rede do provedor (pendentes do tenant, com endereço do equipamento alvo). */
export async function listarColetasPendentes(
  db: D1Database,
  tenantId: number,
): Promise<ColetaPendenteColetor[]> {
  const { results } = await db
    .prepare(
      `SELECT c.*, p.endereco AS provedor_endereco, p.tipo AS provedor_tipo, p.nome AS provedor_nome
         FROM coletas_tecnicas c
         LEFT JOIN equipamentos_provedor p ON p.id = c.equipamento_provedor_id
        WHERE c.tenant_id = ? AND c.status = 'pendente'
        ORDER BY c.criada_em ASC`,
    )
    .bind(tenantId)
    .all<ColetaPendenteColetor>();
  return results;
}

export async function concluirColetaTecnica(
  db: D1Database,
  id: number,
  tenantId: number,
  dados: {
    status: "coletado" | "erro";
    resultadoJson: string | null;
    erro: string | null;
    agora: string;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE coletas_tecnicas
          SET status = ?, resultado_json = ?, erro = ?, concluida_em = ?
        WHERE id = ? AND tenant_id = ? AND status = 'pendente'`,
    )
    .bind(dados.status, dados.resultadoJson, dados.erro, dados.agora, id, tenantId)
    .run();
}
