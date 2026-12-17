import { processarWebhookAssinatura } from "../application/assinatura";
import type { Env } from "../env";
import { erro, json } from "../util";

/**
 * POST /api/assinaturas/webhook — porta do gateway de pagamento.
 * Segredo em ASSINATURA_WEBHOOK_SECRET (fail-closed 503 sem ele);
 * o corpo é validado em application/assinatura.ts. Além de
 * { tenantId, status, assinaturaExpiraEm?, gatewayAssinaturaId? },
 * aceita { gateway?, eventId?, ocorridoEm? } para idempotência e
 * descarte de evento fora de ordem (ver docs/comparativo-gateways.md).
 */
export async function webhookAssinatura(request: Request, env: Env): Promise<Response> {
  const segredo = env.ASSINATURA_WEBHOOK_SECRET?.trim();
  if (!segredo) return erro(503, "Webhook de assinaturas não configurado.");
  if (request.headers.get("x-assinatura-secret") !== segredo) {
    return erro(401, "Não autorizado.");
  }
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const r = await processarWebhookAssinatura(env.DB, corpo);
  if (!r.ok) return erro(r.status, r.erro);
  return json({
    ok: true,
    tenantId: r.tenantId,
    status: r.status,
    ...(r.duplicado ? { duplicado: true } : {}),
    ...(r.ignorado ? { ignorado: true } : {}),
  });
}
