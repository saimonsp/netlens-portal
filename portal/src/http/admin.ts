import type { Env } from "../env";
import { identidadeAtendente } from "./auth";
import {
  atualizarConfigTenant as atualizarConfigTenantApp,
  criarTenant as criarTenantApp,
  listarTenants as listarTenantsApp,
} from "../application/tenants";
import { erro, json } from "../util";

/** GET /api/admin/tenants (só admin do tenant padrão) */
export async function listarTenants(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarTenantsApp(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenants: r.tenants });
}

/** POST /api/admin/tenants (só admin do tenant padrão) */
export async function criarTenant(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await criarTenantApp(env.DB, identidade, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenant: r.tenant, primeiroAdmin: r.primeiroAdmin }, 201);
}

/** POST /api/admin/tenants/:id/config — atualiza a configuração do provedor. */
export async function atualizarConfigTenant(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await atualizarConfigTenantApp(env.DB, identidade, tenantId, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenant: r.tenant });
}
