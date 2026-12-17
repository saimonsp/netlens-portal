import {
  atualizarAssinaturaCompleta,
  atualizarStatusAssinatura,
  buscarTenantPorId,
  listarTenantsAtivos,
  registrarEventoGateway,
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
  /** Instante do último evento de gateway aplicado (proteção contra evento velho). */
  gatewayEventoEm?: string | null;
}

export function doTenantRow(t: TenantRow): TenantAssinatura {
  return {
    id: t.id,
    assinaturaStatus: t.assinatura_status,
    trialTerminaEm: t.trial_termina_em,
    assinaturaExpiraEm: t.assinatura_expira_em,
    gatewayEventoEm: t.gateway_evento_em,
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

export interface ResultadoWebhookAssinatura {
  ok: true;
  tenantId: number;
  status: StatusAssinatura;
  /** Evento já processado antes (idempotência por id do gateway). */
  duplicado?: boolean;
  /** Evento mais antigo que o último aplicado ao tenant (entrega fora de ordem). */
  ignorado?: boolean;
}

/**
 * Webhook do gateway (segredo conferido no handler). Payload esperado:
 * { tenantId, status, assinaturaExpiraEm?, gatewayAssinaturaId?,
 *   gateway?, eventId?, ocorridoEm? }.
 *
 * Campos omitidos mantêm o valor atual (COALESCE no SQL). Com `eventId`,
 * o evento é registrado antes de processar: reentrega vira `duplicado`.
 * Com `ocorridoEm`, um evento mais velho que o último aplicado é
 * descartado (`ignorado`) — gateways não garantem ordem de entrega.
 */
export async function processarWebhookAssinatura(
  db: D1Database,
  corpo: unknown,
): Promise<ResultadoWebhookAssinatura | Falha> {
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
  const gateway =
    typeof dados.gateway === "string" && dados.gateway.trim()
      ? dados.gateway.trim().toLowerCase().slice(0, 40)
      : "interno";
  const eventId =
    typeof dados.eventId === "string" && dados.eventId.trim()
      ? dados.eventId.trim().slice(0, 120)
      : null;
  let ocorridoEm: string | null = null;
  if (dados.ocorridoEm !== undefined && dados.ocorridoEm !== null && dados.ocorridoEm !== "") {
    if (
      typeof dados.ocorridoEm !== "string" ||
      Number.isNaN(new Date(dados.ocorridoEm).getTime())
    ) {
      return { ok: false, status: 400, erro: "ocorridoEm inválido." };
    }
    ocorridoEm = new Date(dados.ocorridoEm).toISOString();
  }

  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return { ok: false, status: 404, erro: "Tenant não encontrado." };

  const agora = new Date().toISOString();
  if (eventId) {
    const novo = await registrarEventoGateway(db, {
      gateway,
      eventId,
      tenantId,
      recebidoEm: agora,
    });
    if (!novo) {
      return {
        ok: true,
        tenantId,
        status: tenant.assinatura_status as StatusAssinatura,
        duplicado: true,
      };
    }
  }
  if (
    ocorridoEm &&
    tenant.gateway_evento_em &&
    new Date(tenant.gateway_evento_em).getTime() > new Date(ocorridoEm).getTime()
  ) {
    return {
      ok: true,
      tenantId,
      status: tenant.assinatura_status as StatusAssinatura,
      ignorado: true,
    };
  }

  await atualizarAssinaturaCompleta(db, tenantId, {
    status: status as StatusAssinatura,
    assinaturaExpiraEm,
    gatewayAssinaturaId: gatewayId,
    gatewayEventoEm: ocorridoEm,
    agora,
  });
  return { ok: true, tenantId, status: status as StatusAssinatura };
}
