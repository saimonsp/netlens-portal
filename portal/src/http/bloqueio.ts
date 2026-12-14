import { avaliarAssinatura, doTenantRow } from "../application/assinatura";
import type { Identidade } from "../application/identidade";
import type { Env } from "../env";
import { buscarTenantPorId } from "../infra/tenant-repository";
import { identidadeAtendente } from "./auth";

/**
 * Guarda de assinatura bloqueada (Fase E1): tenant bloqueado não acessa
 * o painel nem as APIs do atendente/campo (403 JSON); páginas viram a
 * tela de bloqueio. Login, /saude, assets e o fluxo público do cliente
 * por token seguem fora do bloqueio de propósito.
 */

export async function bloquearSeAssinaturaVencida(
  db: D1Database,
  identidade: Identidade | null,
  agora: Date = new Date(),
): Promise<boolean> {
  if (!identidade) return false;
  const tenant = await buscarTenantPorId(db, identidade.tenantId).catch(() => null);
  if (!tenant) return false;
  return avaliarAssinatura(doTenantRow(tenant), agora).bloqueado;
}

export async function tenantBloqueado(request: Request, env: Env): Promise<boolean> {
  const identidade = await identidadeAtendente(request, env).catch(() => null);
  return bloquearSeAssinaturaVencida(env.DB, identidade);
}
