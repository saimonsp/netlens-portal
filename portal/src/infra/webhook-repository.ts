/**
 * Entregas dos webhooks de saída ao ERP do provedor: cada evento é
 * registrado no D1 (payload íntegro), enviado com assinatura HMAC e
 * reenviado pelo Cron com backoff enquanto falhar.
 */

export interface WebhookEntregaRow {
  id: number;
  tenant_id: number;
  tipo: string;
  url: string;
  payload_json: string;
  status: string;
  tentativas: number;
  ultima_tentativa_em: string | null;
  proxima_tentativa_em: string | null;
  resposta_status: number | null;
  erro: string | null;
  criado_em: string;
}

export async function inserirEntregaWebhook(
  db: D1Database,
  dados: {
    tenantId: number;
    tipo: string;
    url: string;
    payloadJson: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO webhook_entregas
         (tenant_id, tipo, url, payload_json, status, tentativas, proxima_tentativa_em, criado_em)
       VALUES (?, ?, ?, ?, 'pendente', 0, ?, ?)`,
    )
    .bind(dados.tenantId, dados.tipo, dados.url, dados.payloadJson, dados.agora, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function marcarEntregaWebhook(
  db: D1Database,
  id: number,
  dados: {
    status: "pendente" | "entregue" | "falhou";
    tentativas: number;
    respostaStatus: number | null;
    erro: string | null;
    agora: string;
    proximaTentativaEm: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE webhook_entregas
          SET status = ?, tentativas = ?, ultima_tentativa_em = ?, proxima_tentativa_em = ?,
              resposta_status = ?, erro = ?
        WHERE id = ?`,
    )
    .bind(
      dados.status,
      dados.tentativas,
      dados.agora,
      dados.proximaTentativaEm,
      dados.respostaStatus,
      dados.erro,
      id,
    )
    .run();
}

/** Entregas que ficaram pendentes/falharam e já podem ser tentadas de novo. */
export async function listarEntregasParaReenvio(
  db: D1Database,
  agora: string,
  limite: number,
): Promise<WebhookEntregaRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM webhook_entregas
        WHERE status IN ('pendente', 'falhou')
          AND tentativas < 5
          AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em <= ?)
        ORDER BY criado_em ASC LIMIT ?`,
    )
    .bind(agora, limite)
    .all<WebhookEntregaRow>();
  return results;
}

export async function buscarEntregaWebhook(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<WebhookEntregaRow | null> {
  return db
    .prepare("SELECT * FROM webhook_entregas WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<WebhookEntregaRow>();
}

export async function listarUltimasEntregas(
  db: D1Database,
  tenantId: number,
  limite: number,
): Promise<WebhookEntregaRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM webhook_entregas WHERE tenant_id = ? ORDER BY criado_em DESC LIMIT ?",
    )
    .bind(tenantId, limite)
    .all<WebhookEntregaRow>();
  return results;
}

/** Reenvio manual: volta para a fila (mantém o histórico de tentativas). */
export async function reenfileirarEntrega(
  db: D1Database,
  id: number,
  tenantId: number,
  agora: string,
): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE webhook_entregas
          SET status = 'pendente', proxima_tentativa_em = ?, tentativas = MIN(tentativas, 4), erro = NULL
        WHERE id = ? AND tenant_id = ? AND status <> 'entregue'`,
    )
    .bind(agora, id, tenantId)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}
