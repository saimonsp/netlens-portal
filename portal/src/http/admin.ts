import type { Env } from "../env";
import { identidadeAtendente } from "./auth";
import {
  atualizarConfigTenant as atualizarConfigTenantApp,
  atualizarCobrancaDoTenant,
  criarTenant as criarTenantApp,
  criarUsuarioDoTenant as criarUsuarioDoTenantApp,
  definirAtivoUsuarioDoTenant,
  definirStatusAssinatura,
  estenderTrial,
  exportarDadosDoTenant as exportarDadosDoTenantApp,
  listarTenants as listarTenantsApp,
  listarUsuariosDoTenant as listarUsuariosDoTenantApp,
  resumoPlataforma,
} from "../application/tenants";
import { buscarTenantPorId, resolverTenantPadraoId } from "../infra/tenant-repository";
import {
  listarEntregasDoTenant,
  reenviarEntregaDoTenant,
} from "../application/webhooks";
import { listarTenantsAtivos } from "../infra/tenant-repository";
import { assinarTenantNoAsaas, historicoPagamentosDoTenant } from "../application/cobranca-asaas";
import {
  obterIntegracoesPlataforma,
  salvarIntegracoesPlataforma,
  testarConexaoAsaasPlataforma,
} from "../application/integracoes-plataforma";
import { resolverConfigAsaas, resolverTokenWebhookAsaas } from "../infra/asaas-client";
import {
  excluirPlanoDaPlataforma,
  listarPlanosDaPlataforma,
  salvarPlanoDaPlataforma,
} from "../application/planos";
import { servirAsset } from "./assets";
import { erro, htmlSeguro, json } from "../util";

async function corpoJsonOpcional(
  request: Request,
): Promise<{ corpoValido: boolean; corpo?: Record<string, unknown> }> {
  try {
    return { corpoValido: true, corpo: (await request.json()) as Record<string, unknown> };
  } catch {
    return { corpoValido: false };
  }
}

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
    return htmlSeguro(
      "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>Acesso negado — NetLens</title></head><body><h1>Acesso negado</h1><p>Esta área é só para o administrador da plataforma.</p><p><a href=\"/\">Voltar ao painel</a></p></body></html>",
      403,
    );
  }
  return servirAsset(env, new URL("/admin.html", request.url));
}

interface ServicoSaude {
  id: string;
  nome: string;
  estado: "ok" | "aviso" | "erro";
  detalhe: string;
}

/**
 * GET /api/admin/saude — saúde dos serviços da plataforma: backend
 * (Worker respondendo), banco (D1), armazenamento (R2), frontend (assets),
 * integrações (Asaas/e-mail/WhatsApp/Google) e Cron.
 */
export async function saudeDetalhada(request: Request, env: Env): Promise<Response> {
  const plataforma = await identidadePlataforma(request, env);
  if (!plataforma) {
    const identidade = await identidadeAtendente(request, env);
    return identidade ? erro(403, "Só o administrador da plataforma.") : erro(401, "Não autenticado.");
  }

  const servicos: ServicoSaude[] = [
    { id: "worker", nome: "Backend (Worker)", estado: "ok", detalhe: "respondendo a esta requisição" },
  ];

  let tenantsAtivos = 0;
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    tenantsAtivos = (await listarTenantsAtivos(env.DB)).length;
    servicos.push({
      id: "banco",
      nome: "Banco de dados (D1)",
      estado: "ok",
      detalhe: `${tenantsAtivos} tenant(s) ativo(s)`,
    });
  } catch {
    servicos.push({ id: "banco", nome: "Banco de dados (D1)", estado: "erro", detalhe: "consulta falhou" });
  }

  try {
    await env.PHOTOS.head("__saude__");
    servicos.push({ id: "r2", nome: "Armazenamento (R2)", estado: "ok", detalhe: "binding acessível" });
  } catch {
    servicos.push({ id: "r2", nome: "Armazenamento (R2)", estado: "erro", detalhe: "binding inacessível" });
  }

  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/admin.html", request.url)));
    servicos.push({
      id: "assets",
      nome: "Frontend (assets)",
      estado: r.ok ? "ok" : "erro",
      detalhe: r.ok ? "admin.html servido" : `falha ao servir (HTTP ${r.status})`,
    });
  } catch {
    servicos.push({ id: "assets", nome: "Frontend (assets)", estado: "erro", detalhe: "erro ao acessar" });
  }

  const cfgAsaas = await resolverConfigAsaas(env);
  const tokenAsaas = await resolverTokenWebhookAsaas(env);
  servicos.push({
    id: "asaas",
    nome: "Integração Asaas",
    estado: cfgAsaas ? (tokenAsaas ? "ok" : "aviso") : "aviso",
    detalhe: cfgAsaas
      ? `${cfgAsaas.baseUrl.includes("sandbox") ? "sandbox" : "produção"}${tokenAsaas ? " · webhook ok" : " · sem token de webhook"}`
      : "não configurada (Admin → Integrações)",
  });

  const emailOk = !!(env.RESEND_API_KEY && env.ALERTA_EMAIL_FROM);
  servicos.push({
    id: "email",
    nome: "E-mail (Resend)",
    estado: emailOk ? "ok" : "aviso",
    detalhe: emailOk ? "configurado" : "opcional, não configurado",
  });

  const whatsOk = !!(env.WHATSAPP_API_TOKEN && env.WHATSAPP_PHONE_ID);
  servicos.push({
    id: "whatsapp",
    nome: "WhatsApp Cloud API",
    estado: whatsOk ? "ok" : "aviso",
    detalhe: whatsOk ? "configurado" : "opcional, não configurado",
  });

  const googleOk = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  servicos.push({
    id: "google",
    nome: "Login com Google",
    estado: googleOk ? "ok" : "aviso",
    detalhe: googleOk ? "configurado" : "opcional, não configurado",
  });

  try {
    const ultima = await env.DB.prepare("SELECT MAX(dia) AS dia FROM metricas_diarias").first<{
      dia: string | null;
    }>();
    const diasSemCron = ultima?.dia
      ? Math.floor((Date.now() - new Date(`${ultima.dia}T00:00:00Z`).getTime()) / 86_400_000)
      : null;
    servicos.push({
      id: "cron",
      nome: "Cron diário",
      estado: diasSemCron === null || diasSemCron <= 2 ? "ok" : "aviso",
      detalhe: ultima?.dia
        ? `última métrica em ${ultima.dia}${diasSemCron !== null ? ` (${diasSemCron} dia(s))` : ""}`
        : "sem métricas registradas ainda",
    });
  } catch {
    servicos.push({ id: "cron", nome: "Cron diário", estado: "aviso", detalhe: "não verificado" });
  }

  const ok = !servicos.some((s) => s.estado === "erro");
  return json(
    {
      ok,
      db: ok ? "ok" : "erro",
      tenantsAtivos,
      servicos,
      geradoEm: new Date().toISOString(),
    },
    ok ? 200 : 500,
  );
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

/** GET /api/admin/dashboard — KPIs da plataforma (provedores, assinatura, uso). */
export async function dashboardPlataforma(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await resumoPlataforma(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json(r);
}

/** POST /api/admin/tenants/:id/cobranca — plano/status/expiração da assinatura. */
export async function atualizarCobranca(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarCobrancaDoTenant(env.DB, identidade, tenantId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenant: r.tenant });
}

/** GET /api/admin/integracoes — saúde e configuração das integrações da plataforma. */
export async function obterIntegracoes(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await obterIntegracoesPlataforma(env, identidade, new URL(request.url).origin);
  if (!r.ok) return erro(r.status, r.erro);
  return json(r.integracoes);
}

/** POST /api/admin/integracoes — salva API key/token/URL do Asaas no D1. */
export async function salvarIntegracoes(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await salvarIntegracoesPlataforma(
    env,
    identidade,
    new URL(request.url).origin,
    entrada,
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json(r.integracoes);
}

/** POST /api/admin/integracoes/asaas/testar — valida credenciais contra o Asaas. */
export async function testarIntegracaoAsaas(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await testarConexaoAsaasPlataforma(env, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true, ambiente: r.ambiente });
}

/**
 * POST /api/admin/tenants/:id/assinatura — cria a assinatura no Asaas
 * (valor/vencimento/forma/e-mail) e devolve o link da primeira cobrança.
 */
export async function criarAssinaturaNoAsaas(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  if (!cfg) return erro(503, "Asaas não configurado (ASAAS_API_KEY).");
  const entrada = await corpoJsonOpcional(request);
  const r = await assinarTenantNoAsaas(env.DB, cfg, identidade, tenantId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json(
    { gatewayAssinaturaId: r.gatewayAssinaturaId, linkPagamento: r.linkPagamento },
    201,
  );
}

/**
 * GET /api/admin/tenants/:id/historico — histórico de pagamentos do
 * provedor (eventos do webhook + cobranças no Asaas), só daquele tenant.
 */
export async function historicoPagamentos(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await historicoPagamentosDoTenant(
    env.DB,
    await resolverConfigAsaas(env),
    identidade,
    tenantId,
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json(r.historico);
}

/** POST /api/admin/tenants/:id/bloquear|desbloquear — bloqueio manual de acesso. */
export async function definirBloqueio(
  request: Request,
  env: Env,
  tenantId: number,
  acao: "bloquear" | "desbloquear",
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await definirStatusAssinatura(
    env.DB,
    identidade,
    tenantId,
    acao === "bloquear" ? "bloqueada" : "ativa",
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenantId: r.tenantId, status: r.status });
}

/** POST /api/admin/tenants/:id/trial — (re)abre trial de N dias. */
export async function trialDoTenant(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await estenderTrial(env.DB, identidade, tenantId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tenantId: r.tenantId, trialTerminaEm: r.trialTerminaEm });
}

/** GET /api/admin/tenants/:id/usuarios */
export async function listarUsuariosDoTenant(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarUsuariosDoTenantApp(env.DB, identidade, tenantId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ usuarios: r.usuarios });
}

/** POST /api/admin/tenants/:id/usuarios — cria usuário no provedor. */
export async function criarUsuarioDoTenant(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await criarUsuarioDoTenantApp(env.DB, identidade, tenantId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ usuario: r.usuario }, 201);
}

/** POST /api/admin/tenants/:id/usuarios/:uid/ativar|desativar */
export async function definirAtivoUsuario(
  request: Request,
  env: Env,
  tenantId: number,
  usuarioId: number,
  acao: "ativar" | "desativar",
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await definirAtivoUsuarioDoTenant(
    env.DB,
    identidade,
    tenantId,
    usuarioId,
    acao === "ativar",
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, ativo: r.ativo });
}

/** GET /api/admin/tenants/:id/webhook-entregas — últimas entregas do webhook. */
export async function listarEntregasWebhook(
  request: Request,
  env: Env,
  tenantId: number,
): Promise<Response> {
  const plataforma = await identidadePlataforma(request, env);
  if (!plataforma) {
    const identidade = await identidadeAtendente(request, env);
    return identidade ? erro(403, "Só o administrador da plataforma.") : erro(401, "Não autenticado.");
  }
  const tenant = await buscarTenantPorId(env.DB, tenantId).catch(() => null);
  if (!tenant) return erro(404, "Tenant não encontrado.");
  return json({ entregas: await listarEntregasDoTenant(env.DB, tenantId) });
}

/** POST /api/admin/tenants/:id/webhook-entregas/:entregaId/reenviar */
export async function reenviarEntregaWebhook(
  request: Request,
  env: Env,
  tenantId: number,
  entregaId: number,
): Promise<Response> {
  const plataforma = await identidadePlataforma(request, env);
  if (!plataforma) {
    const identidade = await identidadeAtendente(request, env);
    return identidade ? erro(403, "Só o administrador da plataforma.") : erro(401, "Não autenticado.");
  }
  const ok = await reenviarEntregaDoTenant(env.DB, tenantId, entregaId, new Date().toISOString());
  if (!ok) return erro(404, "Entrega não encontrada ou já entregue.");
  return json({ ok: true });
}

/** GET /api/admin/planos — catálogo de planos (inclui inativos). */
export async function listarPlanos(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarPlanosDaPlataforma(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ planos: r.planos });
}

/** POST /api/admin/planos — cria (sem id) ou atualiza (com id) um plano. */
export async function salvarPlano(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await salvarPlanoDaPlataforma(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ plano: r.plano });
}

/** POST /api/admin/planos/:id/excluir */
export async function excluirPlano(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirPlanoDaPlataforma(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}
