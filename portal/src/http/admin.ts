import type { Env } from "../env";
import { identidadeAtendente } from "./auth";
import {
  atualizarConfigTenant as atualizarConfigTenantApp,
  criarTenant as criarTenantApp,
  exportarDadosDoTenant as exportarDadosDoTenantApp,
  listarTenants as listarTenantsApp,
} from "../application/tenants";
import { resolverTenantPadraoId } from "../infra/tenant-repository";
import { listarTenantsAtivos } from "../infra/tenant-repository";
import { servirAsset } from "./assets";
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

async function identidadePlataforma(request: Request, env: Env) {
  const identidade = await identidadeAtendente(request, env);
  if (!identidade) return null;
  if (identidade.papel !== "admin") return null;
  const padraoId = await resolverTenantPadraoId(env.DB).catch(() => 1);
  return identidade.tenantId === padraoId ? identidade : null;
}

/** GET /admin — página exclusiva do portal de administração de provedores. */
export async function paginaAdmin(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  if (!identidade) {
    return Response.redirect(new URL("/login", request.url).toString(), 302);
  }
  const plataforma = await identidadePlataforma(request, env);
  if (!plataforma) {
    return new Response(
      "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>Acesso negado — NetLens</title></head><body><h1>Acesso negado</h1><p>Esta área é só para o administrador da plataforma.</p><p><a href=\"/\">Voltar ao painel</a></p></body></html>",
      { status: 403, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  return servirAsset(env, new URL("/admin.html", request.url));
}

/** GET /api/admin/saude — saúde detalhada (DB + tenants ativos) p/ operação. */
export async function saudeDetalhada(request: Request, env: Env): Promise<Response> {
  const plataforma = await identidadePlataforma(request, env);
  if (!plataforma) {
    const identidade = await identidadeAtendente(request, env);
    return identidade ? erro(403, "Só o administrador da plataforma.") : erro(401, "Não autenticado.");
  }
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    const tenants = await listarTenantsAtivos(env.DB);
    return json({
      ok: true,
      db: "ok",
      tenantsAtivos: tenants.length,
      geradoEm: new Date().toISOString(),
    });
  } catch {
    return json({ ok: false, db: "erro", geradoEm: new Date().toISOString() }, 500);
  }
}

/** GET /api/admin/tenants/:id/exportar — exportação completa (LGPD), sem segredos. */
export async function exportarTenant(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await exportarDadosDoTenantApp(env.DB, identidade, tenantId);
  if (!r.ok) return erro(r.status, r.erro);
  const resp = json(r);
  resp.headers.set(
    "content-disposition",
    `attachment; filename="netlens-export-tenant-${tenantId}.json"`,
  );
  return resp;
}
