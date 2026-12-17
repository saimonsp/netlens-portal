import { buscarTenantPorId } from "../infra/tenant-repository";
import {
  buscarEntregaWebhook,
  inserirEntregaWebhook,
  listarEntregasParaReenvio,
  listarUltimasEntregas,
  marcarEntregaWebhook,
  reenfileirarEntrega,
  type WebhookEntregaRow,
} from "../infra/webhook-repository";
import type { Env } from "../env";

/**
 * Webhooks de saída do ciclo de vida (ERP/CRM do provedor):
 * - cada evento é registrado em webhook_entregas (payload íntegro);
 * - o envio leva assinatura HMAC-SHA256 (`x-netlens-signature`)
 *   quando o tenant (ou o ambiente) tem segredo configurado;
 * - falha não perde o evento: o Cron reenvia com backoff até 5 vezes.
 */

const TIMEOUT_MS = 3000;
const MAX_TENTATIVAS = 5;
/** Backoff por tentativa (minutos): 5, 15, 30, 60. */
const BACKOFF_MIN = [5, 15, 30, 60];

export interface EventoWebhook {
  tenantId: number;
  tipo: string;
  dados: Record<string, unknown>;
}

export async function assinarPayload(segredo: string, payload: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bits = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(payload));
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function proximaTentativa(tentativas: number, agora: Date): string | null {
  if (tentativas >= MAX_TENTATIVAS) return null;
  const minutos = BACKOFF_MIN[Math.min(tentativas - 1, BACKOFF_MIN.length - 1)] ?? 60;
  return new Date(agora.getTime() + minutos * 60_000).toISOString();
}

/** Tenta uma entrega registrada e atualiza status/backoff conforme o resultado. */
export async function tentarEntrega(
  env: Env,
  entrega: WebhookEntregaRow,
  segredo: string | null,
  agora: Date = new Date(),
): Promise<boolean> {
  const cabecalhos: Record<string, string> = {
    "content-type": "application/json",
    "x-netlens-evento": entrega.tipo,
    "x-netlens-entrega": String(entrega.id),
  };
  if (segredo) {
    cabecalhos["x-netlens-signature"] = `sha256=${await assinarPayload(segredo, entrega.payload_json)}`;
  }
  let respostaStatus: number | null = null;
  let erro: string | null = null;
  try {
    const resp = await fetch(entrega.url, {
      method: "POST",
      headers: cabecalhos,
      body: entrega.payload_json,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    respostaStatus = resp.status;
    if (!resp.ok) erro = `HTTP ${resp.status}`;
  } catch (e) {
    erro = e instanceof Error ? e.message.slice(0, 200) : "falha de rede";
  }
  const tentativas = entrega.tentativas + 1;
  const ok = erro === null;
  await marcarEntregaWebhook(env.DB, entrega.id, {
    status: ok ? "entregue" : tentativas >= MAX_TENTATIVAS ? "falhou" : "pendente",
    tentativas,
    respostaStatus,
    erro,
    agora: agora.toISOString(),
    proximaTentativaEm: ok ? null : proximaTentativa(tentativas, agora),
  });
  return ok;
}

/**
 * Registra e tenta entregar um evento. URL do tenant tem precedência
 * sobre WEBHOOK_URL do ambiente; sem URL, nada acontece (false).
 */
export async function despacharEventoWebhook(
  env: Env,
  evento: EventoWebhook,
  agora: Date = new Date(),
): Promise<boolean> {
  const tenant = await buscarTenantPorId(env.DB, evento.tenantId).catch(() => null);
  const url = tenant?.webhook_url?.trim() || env.WEBHOOK_URL?.trim();
  if (!url) return false;
  const payload = JSON.stringify({
    tipo: evento.tipo,
    tenantId: evento.tenantId,
    ocorridoEm: agora.toISOString(),
    dados: evento.dados,
  });
  const id = await inserirEntregaWebhook(env.DB, {
    tenantId: evento.tenantId,
    tipo: evento.tipo,
    url,
    payloadJson: payload,
    agora: agora.toISOString(),
  });
  const entrega = await buscarEntregaWebhook(env.DB, id, evento.tenantId);
  if (!entrega) return false;
  const segredo = tenant?.webhook_secret?.trim() || env.WEBHOOK_SECRET?.trim() || null;
  return tentarEntrega(env, entrega, segredo, agora);
}

/** Reenvia (Cron) as entregas pendentes/falhas com backoff; devolve quantas tentou. */
export async function reprocessarEntregasWebhook(
  env: Env,
  agora: Date = new Date(),
): Promise<number> {
  const pendentes = await listarEntregasParaReenvio(env.DB, agora.toISOString(), 25);
  let tentadas = 0;
  for (const entrega of pendentes) {
    const tenant = await buscarTenantPorId(env.DB, entrega.tenant_id).catch(() => null);
    const segredo = tenant?.webhook_secret?.trim() || env.WEBHOOK_SECRET?.trim() || null;
    await tentarEntrega(env, entrega, segredo, agora).catch(() => undefined);
    tentadas++;
  }
  return tentadas;
}

export async function listarEntregasDoTenant(
  db: D1Database,
  tenantId: number,
): Promise<
  {
    id: number;
    tipo: string;
    status: string;
    tentativas: number;
    respostaStatus: number | null;
    erro: string | null;
    criadoEm: string;
    ultimaTentativaEm: string | null;
  }[]
> {
  const lista = await listarUltimasEntregas(db, tenantId, 10);
  return lista.map((e) => ({
    id: e.id,
    tipo: e.tipo,
    status: e.status,
    tentativas: e.tentativas,
    respostaStatus: e.resposta_status,
    erro: e.erro,
    criadoEm: e.criado_em,
    ultimaTentativaEm: e.ultima_tentativa_em,
  }));
}

export async function reenviarEntregaDoTenant(
  db: D1Database,
  tenantId: number,
  entregaId: number,
  agora: string,
): Promise<boolean> {
  return reenfileirarEntrega(db, entregaId, tenantId, agora);
}
