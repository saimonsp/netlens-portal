import {
  agendarVisita as agendarVisitaApp,
  atualizarStatusVisita as atualizarStatusVisitaApp,
  buscarArtigos as buscarArtigosApp,
  criarArtigo as criarArtigoApp,
  criarCategoria as criarCategoriaApp,
  listarAgendaDoProvedor,
  listarCategoriasDoTenant,
  listarVisitas as listarVisitasApp,
} from "../application/servicedesk";
import type { Env } from "../env";
import { erro, json } from "../util";
import { identidadeAtendente } from "./auth";

async function corpoJsonOpcional(
  request: Request,
): Promise<{ corpoValido: boolean; corpo?: Record<string, unknown> }> {
  try {
    return { corpoValido: true, corpo: (await request.json()) as Record<string, unknown> };
  } catch {
    return { corpoValido: false };
  }
}

/** GET /atendimento/api/categorias */
export async function listarCategorias(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarCategoriasDoTenant(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ categorias: r.categorias });
}

/** POST /atendimento/api/categorias */
export async function criarCategoria(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await criarCategoriaApp(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ categoria: r.categoria, subcategoria: r.subcategoria }, 201);
}

/** POST /atendimento/api/chamados/:id/visitas */
export async function agendarVisita(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await agendarVisitaApp(env.DB, identidade, chamadoId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ visita: r.visita }, 201);
}

/** GET /atendimento/api/chamados/:id/visitas */
export async function listarVisitasDoChamado(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarVisitasApp(env.DB, identidade, chamadoId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ visitas: r.visitas });
}

/** GET /atendimento/api/agenda?de=&ate= */
export async function listarAgenda(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const url = new URL(request.url);
  const r = await listarAgendaDoProvedor(env.DB, identidade, {
    de: url.searchParams.get("de"),
    ate: url.searchParams.get("ate"),
  });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ visitas: r.visitas });
}

/** POST /atendimento/api/visitas/:id/concluir|cancelar */
export async function atualizarVisita(
  request: Request,
  env: Env,
  visitaId: number,
  acao: "concluir" | "cancelar",
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await atualizarStatusVisitaApp(
    env.DB,
    identidade,
    visitaId,
    acao === "concluir" ? "concluida" : "cancelada",
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, status: r.status });
}

/** GET /atendimento/api/kb?busca= */
export async function listarArtigos(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const url = new URL(request.url);
  const r = await buscarArtigosApp(env.DB, identidade, url.searchParams.get("busca"));
  if (!r.ok) return erro(r.status, r.erro);
  return json({ artigos: r.artigos });
}

/** POST /atendimento/api/kb */
export async function criarArtigo(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await criarArtigoApp(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ artigo: r.artigo }, 201);
}
