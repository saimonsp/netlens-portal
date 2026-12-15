import {
  atualizarAssinaturaCompleta,
  atualizarStatusAssinatura,
  buscarTenantPorId,
  listarTenantsAtivos,
  type TenantRow,
} from "../infra/tenant-repository";

/**
 * Assinatura/bloqueio por tenant (Fase E1), agnóstico de gateway: o
 * provedor de pagamento fala por webhook (processarWebhookAssinatura) e
 * o Cron aplica os bloqueios (aplicarBloqueios). Gateway concreto
 * (Stripe/Asaas/etc.) é decisão pendente — enquanto não houver, o
 * webhook com segredo é a porta local/de homologação.
 */

export type StatusAssinatura = "trial" | "ativa" | "past_due" | "bloqueada" | "cancelada";

export const STATUS_VALIDOS: readonly StatusAssinatura[] = [
  "trial",
  "ativa",
  "past_due",
  "bloqueada",
  "cancelada",
];

/** Dias de graça após o vencimento antes de bloquear (decisão MVP local). */
export const GRACE_DIAS = 3;

export interface TenantAssinatura {
  id: number;
  assinaturaStatus: string;
  trialTerminaEm: string | null;
  assinaturaExpiraEm: string | null;
}

export function doTenantRow(t: TenantRow): TenantAssinatura {
  return {
    id: t.id,
    assinaturaStatus: t.assinatura_status,
    trialTerminaEm: t.trial_termina_em,
    assinaturaExpiraEm: t.assinatura_expira_em,
  };
}

function passou(iso: string | null, agora: Date): boolean {
  return !!iso && new Date(iso).getTime() <= agora.getTime();
}

/** Status efetivo agora: trial vencido -> bloqueada; ativa vencida -> past_due e, após a graça, bloqueada. */
export function avaliarAssinatura(
  tenant: TenantAssinatura,
  agora: Date,
): { status: StatusAssinatura; bloqueado: boolean } {
  switch (tenant.assinaturaStatus) {
    case "bloqueada":
      return { status: "bloqueada", bloqueado: true };
    case "cancelada":
      return { status: "cancelada", bloqueado: true };
    case "trial":
      return passou(tenant.trialTerminaEm, agora)
        ? { status: "bloqueada", bloqueado: true }
        : { status: "trial", bloqueado: false };
    case "ativa":
    case "past_due": {
      if (!passou(tenant.assinaturaExpiraEm, agora)) {
        return { status: "ativa", bloqueado: false };
      }
      const limite = new Date(
        new Date(tenant.assinaturaExpiraEm as string).getTime() + GRACE_DIAS * 86_400_000,
      );
      return limite.getTime() <= agora.getTime()
        ? { status: "bloqueada", bloqueado: true }
        : { status: "past_due", bloqueado: false };
    }
    default:
      return { status: "trial", bloqueado: false };
  }
}

/** Percorre os tenants ativos aplicando os status vencidos. Devolve quantos mudaram. */
export async function aplicarBloqueios(db: D1Database, agora: Date): Promise<number> {
  const tenants = await listarTenantsAtivos(db);
  let aplicados = 0;
  for (const tenant of tenants) {
    const avaliado = avaliarAssinatura(doTenantRow(tenant), agora);
    if (avaliado.status !== tenant.assinatura_status) {
      await atualizarStatusAssinatura(db, tenant.id, avaliado.status);
      aplicados++;
    }
  }
  return aplicados;
}

type Falha = { ok: false; status: number; erro: string };

/**
 * Webhook do gateway (segredo conferido no handler). Payload esperado:
 * { tenantId, status, assinaturaExpiraEm?, gatewayAssinaturaId? }.
 * Campos omitidos mantêm o valor atual (COALESCE no SQL).
 */
export async function processarWebhookAssinatura(
  db: D1Database,
  corpo: unknown,
): Promise<{ ok: true; tenantId: number; status: StatusAssinatura } | Falha> {
  const dados = (corpo ?? {}) as Record<string, unknown>;
  const tenantId = Number(dados.tenantId);
  if (!Number.isInteger(tenantId) || tenantId < 1) {
    return { ok: false, status: 400, erro: "tenantId inválido." };
  }
  const status = String(dados.status ?? "");
  if (!(STATUS_VALIDOS as readonly string[]).includes(status)) {
    return { ok: false, status: 400, erro: "status inválido." };
  }
  const expiraBruta = dados.assinaturaExpiraEm;
  let assinaturaExpiraEm: string | null = null;
  if (expiraBruta !== undefined && expiraBruta !== null && expiraBruta !== "") {
    if (typeof expiraBruta !== "string" || Number.isNaN(new Date(expiraBruta).getTime())) {
      return { ok: false, status: 400, erro: "assinaturaExpiraEm inválida." };
    }
    assinaturaExpiraEm = expiraBruta;
  }
  const gatewayId =
    typeof dados.gatewayAssinaturaId === "string" && dados.gatewayAssinaturaId.trim()
      ? dados.gatewayAssinaturaId.trim().slice(0, 120)
      : null;

  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return { ok: false, status: 404, erro: "Tenant não encontrado." };

  await atualizarAssinaturaCompleta(db, tenantId, {
    status: status as StatusAssinatura,
    assinaturaExpiraEm,
    gatewayAssinaturaId: gatewayId,
    agora: new Date().toISOString(),
  });
  return { ok: true, tenantId, status: status as StatusAssinatura };
}
