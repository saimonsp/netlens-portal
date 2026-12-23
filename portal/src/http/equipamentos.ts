import {
  atualizarEquipamentoDoTenant,
  cadastrarEquipamentoProvedor as cadastrarEquipamentoApp,
  excluirEquipamentoDoTenant,
  concluirColeta as concluirColetaApp,
  listarColetas as listarColetasApp,
  listarEquipamentos as listarEquipamentosApp,
  listarPendentesParaColetor,
  solicitarColeta as solicitarColetaApp,
} from "../application/equipamentos";
import type { Env } from "../env";
import {
  buscarTenantPadrao,
  buscarTenantPorSegredoEquipamentos,
} from "../infra/tenant-repository";
import { erro, json } from "../util";
import { identidadeAtendente } from "./auth";

/** GET /atendimento/api/equipamentos — equipamentos do provedor (tenant da sessão). */
export async function listarEquipamentos(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarEquipamentosApp(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ equipamentos: r.equipamentos });
}

/** POST /atendimento/api/equipamentos — cadastra servidor/OLT/switch por identificação. */
export async function cadastrarEquipamento(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await cadastrarEquipamentoApp(env.DB, identidade, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ equipamento: r.equipamento }, 201);
}

/** POST /atendimento/api/equipamentos/:id/atualizar */
export async function atualizarEquipamento(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await atualizarEquipamentoDoTenant(env.DB, identidade, id, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ equipamento: r.equipamento });
}

/** POST /atendimento/api/equipamentos/:id/excluir */
export async function excluirEquipamento(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirEquipamentoDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** POST /atendimento/api/chamados/:id/coletas — solicita coleta remota identificando o equipamento do cliente. */
export async function solicitarColeta(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await solicitarColetaApp(env.DB, identidade, chamadoId, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.coleta.id, status: r.coleta.status, duplicado: r.duplicado, coleta: r.coleta }, r.duplicado ? 200 : 201);
}

/** GET /atendimento/api/chamados/:id/coletas */
export async function listarColetasDoChamado(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarColetasApp(env.DB, identidade, chamadoId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ coletas: r.coletas });
}

/**
 * Tenant do coletor pelo segredo (mesma regra do snapshot): segredo
 * próprio do tenant resolve o tenant; segredo global vale para o padrão.
 */
export async function resolverTenantDoColetor(
  request: Request,
  env: Env,
): Promise<{ tenantId: number } | { resposta: Response }> {
  const segredoRecebido = request.headers.get("x-netlens-secret") ?? "";
  const tenantDoSegredo = segredoRecebido
    ? await buscarTenantPorSegredoEquipamentos(env.DB, segredoRecebido).catch(() => null)
    : null;
  if (tenantDoSegredo) return { tenantId: tenantDoSegredo.id };
  const segredoGlobal = env.EQUIPAMENTOS_SECRET;
  if (!segredoGlobal) {
    return { resposta: erro(503, "Integração de equipamentos não configurada.") };
  }
  if (segredoRecebido !== segredoGlobal) {
    return { resposta: erro(401, "Não autorizado.") };
  }
  const padrao = await buscarTenantPadrao(env.DB).catch(() => null);
  return { tenantId: padrao?.id ?? 1 };
}

/** GET /api/coletor/coletas/pendentes — fila para o coletor na rede do provedor. */
export async function coletorPendentes(request: Request, env: Env): Promise<Response> {
  const resolvido = await resolverTenantDoColetor(request, env);
  if ("resposta" in resolvido) return resolvido.resposta;
  const r = await listarPendentesParaColetor(env.DB, resolvido.tenantId);
  return json({ coletas: r.coletas });
}

/** POST /api/coletor/coletas/:id/resultado — conclusão da coleta remota. */
export async function coletorConcluir(
  request: Request,
  env: Env,
  coletaId: number,
): Promise<Response> {
  const resolvido = await resolverTenantDoColetor(request, env);
  if ("resposta" in resolvido) return resolvido.resposta;
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await concluirColetaApp(env.DB, resolvido.tenantId, coletaId, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, status: r.status });
}
