import { mapearEventoAsaas } from "../application/assinatura-asaas";
import { processarWebhookAssinatura } from "../application/assinatura";
import { resolverTokenWebhookAsaas } from "../infra/asaas-client";
import { buscarTenantPorGatewayAssinaturaId } from "../infra/tenant-repository";
import type { Env } from "../env";
import { erro, json } from "../util";

/**
 * POST /api/assinaturas/webhook/asaas — webhook do gateway Asaas.
 * Autenticação pelo header `asaas-access-token` (ASAAS_WEBHOOK_TOKEN,
 * fail-closed 503 sem ele). O evento é traduzido em
 * application/assinatura-asaas.ts e aplicado com idempotência/ordem em
 * application/assinatura.ts. Sempre 200 para evento irrelevante, para o
 * Asaas não reenviar indefinidamente.
 */
export async function webhookAsaas(request: Request, env: Env): Promise<Response> {
  const token = await resolverTokenWebhookAsaas(env);
  if (!token) return erro(503, "Webhook do Asaas não configurado.");
  if (request.headers.get("asaas-access-token") !== token) {
    return erro(401, "Não autorizado.");
  }
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }

  const mapa = mapearEventoAsaas(corpo);
  if (mapa.tipo === "erro") return erro(400, mapa.erro);
  if (mapa.tipo === "ignorar") {
    return json({ ok: true, ignorado: true, motivo: mapa.motivo });
  }

  const { evento } = mapa;
  let tenantId = evento.tenantId;
  if (!tenantId && evento.gatewayAssinaturaId) {
    const tenant = await buscarTenantPorGatewayAssinaturaId(
      env.DB,
      evento.gatewayAssinaturaId,
    );
    tenantId = tenant?.id ?? null;
  }
  if (!tenantId) {
    return json({ ok: true, ignorado: true, motivo: "tenant não identificado." });
  }

  const r = await processarWebhookAssinatura(env.DB, {
    tenantId,
    status: evento.status,
    assinaturaExpiraEm: evento.assinaturaExpiraEm,
    gatewayAssinaturaId: evento.gatewayAssinaturaId,
    gateway: "asaas",
    eventId: evento.eventId,
    ocorridoEm: evento.ocorridoEm,
  });
  if (!r.ok) return erro(r.status, r.erro);
  return json({
    ok: true,
    tenantId: r.tenantId,
    status: r.status,
    ...(r.duplicado ? { duplicado: true } : {}),
    ...(r.ignorado ? { ignorado: true } : {}),
  });
}
