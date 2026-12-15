import {
  confirmarNoPortal,
  criarProblemaNoPortal,
  listarArtigosDoPortal,
  listarChamadosDoPortalDb,
  obterDetalheDoPortal,
  responderNoPortal,
  resolverPortalToken,
} from "../application/integracoes";
import type { Env } from "../env";
import { buscarTenantPorId } from "../infra/tenant-repository";
import { erro, json } from "../util";
import { lerLimites } from "./submissao";
import { notificarNovoChamado } from "../notificacao";

/** GET /api/portal/<token> — lista os chamados do contrato do portal. */
export async function obterPortal(request: Request, env: Env, token: string): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  const chamados = await listarChamadosDoPortalDb(env.DB, portal);
  return json({ codigoContrato: portal.codigoContrato, chamados });
}

/** POST /api/portal/<token>/chamados — abre um problema novo pelo portal do cliente. */
export async function criarChamadoPortal(
  request: Request,
  env: Env,
  token: string,
  ctx?: ExecutionContext,
): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const tenant = await buscarTenantPorId(env.DB, portal.tenantId).catch(() => null);
  const r = await criarProblemaNoPortal(
    env.DB,
    portal,
    { corpoValido, corpo },
    {
      db: env.DB,
      photos: env.PHOTOS,
      limites: lerLimites(env),
      whatsappNumber: tenant?.whatsapp_number?.trim() ? tenant.whatsapp_number : env.WHATSAPP_NUMBER,
      notificar: (aviso) => notificarNovoChamado(env, ctx, aviso),
    },
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json({ protocolo: r.protocolo, diagnosticoCodigo: r.diagnosticoCodigo }, 201);
}

/** GET /api/portal/<token>/kb?busca= — artigos da KB do tenant no portal do cliente. */
export async function listarKbPortal(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  const url = new URL(request.url);
  const artigos = await listarArtigosDoPortal(env.DB, portal, url.searchParams.get("busca"));
  return json({ artigos });
}

/** GET /api/portal/<token>/chamados/<protocolo> — detalhe + timeline pública. */
export async function detalhePortal(
  request: Request,
  env: Env,
  token: string,
  protocolo: string,
): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  const r = await obterDetalheDoPortal(env.DB, portal, protocolo);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ detalhe: r.detalhe });
}

/** POST /api/portal/<token>/chamados/<protocolo>/mensagens — cliente responde. */
export async function responderPortal(
  request: Request,
  env: Env,
  token: string,
  protocolo: string,
): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await responderNoPortal(env.DB, portal, protocolo, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ evento: r.evento }, 201);
}

/** POST /api/portal/<token>/chamados/<protocolo>/confirmar — cliente confirma a resolução. */
export async function confirmarPortal(
  request: Request,
  env: Env,
  token: string,
  protocolo: string,
): Promise<Response> {
  const portal = await resolverPortalToken(env.DB, token).catch(() => null);
  if (!portal) return erro(404, "Link do portal inválido ou expirado.");
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await confirmarNoPortal(env.DB, portal, protocolo, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ resolvido: r.resolvido });
}
