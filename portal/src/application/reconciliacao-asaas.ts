import {
  consultarAssinaturaAsaas,
  listarCobrancasDaAssinatura,
  type AsaasConfig,
} from "../infra/asaas-client";
import { listarTenantsParaReconciliar } from "../infra/tenant-repository";
import { processarWebhookAssinatura } from "./assinatura";
import { proximoVencimento } from "./assinatura-asaas";

/**
 * Reconciliação diária (Cron): consulta o Asaas para tenants em
 * past_due/bloqueada com assinatura no gateway e corrige o estado local
 * quando o webhook se perdeu ou chegou fora de ordem. Sem API key
 * (cfg null) não faz nada. Uma falha por tenant não interrompe os outros.
 */
export async function reconciliarAssinaturasAsaas(
  db: D1Database,
  cfg: AsaasConfig | null,
  agora: Date,
): Promise<number> {
  if (!cfg) return 0;
  const tenants = await listarTenantsParaReconciliar(db);
  let atualizados = 0;

  for (const tenant of tenants) {
    const gatewayId = tenant.gateway_assinatura_id;
    if (!gatewayId) continue;
    try {
      const assinatura = await consultarAssinaturaAsaas(cfg, gatewayId);
      if (assinatura.status !== "ACTIVE") {
        const r = await processarWebhookAssinatura(db, {
          tenantId: tenant.id,
          status: "cancelada",
          gateway: "asaas",
          eventId: `recon:${assinatura.id}:${assinatura.status}`,
          ocorridoEm: agora.toISOString(),
        });
        if (r.ok && !r.duplicado && !r.ignorado) atualizados++;
        continue;
      }

      const cobrancas = await listarCobrancasDaAssinatura(cfg, assinatura.id);
      const ultimaPaga = cobrancas
        .filter((c) => c.status === "RECEIVED" || c.status === "CONFIRMED")
        .sort(
          (a, b) =>
            new Date(b.paymentDate ?? b.dueDate).getTime() -
            new Date(a.paymentDate ?? a.dueDate).getTime(),
        )[0];
      if (!ultimaPaga) continue;

      const r = await processarWebhookAssinatura(db, {
        tenantId: tenant.id,
        status: "ativa",
        assinaturaExpiraEm: proximoVencimento(ultimaPaga.dueDate),
        gatewayAssinaturaId: assinatura.id,
        gateway: "asaas",
        eventId: `recon:${ultimaPaga.id}`,
        ocorridoEm: new Date(ultimaPaga.paymentDate ?? ultimaPaga.dueDate).toISOString(),
      });
      if (r.ok && !r.duplicado && !r.ignorado) atualizados++;
    } catch (e) {
      console.error(`reconciliacao asaas tenant ${tenant.id}: erro`, e);
    }
  }
  return atualizados;
}
