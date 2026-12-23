import {
  agendarVisita as agendarVisitaApp,
  atualizarStatusVisita as atualizarStatusVisitaApp,
  buscarArtigos as buscarArtigosApp,
  criarArtigo as criarArtigoApp,
  atualizarArtigoDoTenant,
  atualizarCategoriaDoTenant,
  criarCategoria as criarCategoriaApp,
  excluirArtigoDoTenant,
  excluirCategoriaDoTenant,
  listarAgendaDoProvedor,
  listarCategoriasDoTenant,
  listarVisitas as listarVisitasApp,
  reagendarVisita as reagendarVisitaApp,
} from "../application/servicedesk";
import {
  anexarArquivo as anexarArquivoApp,
  excluirAnexoDoChamado,
  buscarAnexoPorId,
  criarGrupo as criarGrupoApp,
  criarProblema as criarProblemaApp,
  listarAnexos as listarAnexosApp,
  atualizarGrupoDoTenant,
  atualizarProblemaDoTenant,
  excluirGrupoDoTenant,
  excluirProblemaDoTenant,
  listarGruposDoTenant,
  listarProblemasDoTenant,
  resolverProblemaMestre,
  vincularProblema as vincularProblemaApp,
} from "../application/operacao";
import {
  criarRegraAutomacao,
  listarRegrasDoTenant,
  atualizarRegraDoTenant,
  excluirRegraDoTenant,
} from "../application/automacoes";
import {
  assinarProprioTenantNoAsaas,
  atualizarDadosDeCobranca,
  cancelarMinhaAssinatura,
  minhaAssinaturaDoTenant,
  obterPixDaCobranca,
} from "../application/cobranca-asaas";
import { resolverConfigAsaas } from "../infra/asaas-client";
import {
  criarTokenApi,
  gerarLinkPortal,
  listarTokensApi,
  revogarTokenApi,
  excluirTokenApi,
} from "../application/integracoes";
import { registrarTelemetriaExterna } from "../application/equipamentos";
import { resolverTenantDoColetor } from "./equipamentos";
import type { Env } from "../env";
import { emitirEventoTenant } from "../notificacao";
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

/**
 * Configurações do provedor (grupos, automações, tokens, categorias) são
 * só do administrador do tenant; a leitura operacional (categorias/KB na
 * triagem) segue liberada.
 */
function negarSeNaoAdmin(identidade: { papel: string } | null): Response | null {
  if (!identidade) return erro(401, "Não autenticado.");
  if (identidade.papel !== "admin") return erro(403, "Só administradores do provedor.");
  return null;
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
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await criarCategoriaApp(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ categoria: r.categoria, subcategoria: r.subcategoria }, 201);
}

/** POST /atendimento/api/categorias/:id/atualizar */
export async function atualizarCategoria(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarCategoriaDoTenant(env.DB, identidade, id, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ categoria: r.categoria, subcategoria: r.subcategoria });
}

/** POST /atendimento/api/categorias/:id/excluir */
export async function excluirCategoria(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await excluirCategoriaDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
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
  await emitirEventoTenant(env, {
    tenantId: identidade?.tenantId ?? 1,
    tipo: "visita_agendada",
    dados: {
      visitaId: r.visita.id,
      chamadoId: r.visita.chamadoId,
      protocolo: r.visita.protocolo,
      tecnico: r.visita.tecnico,
      janelaInicio: r.visita.janelaInicio,
      janelaFim: r.visita.janelaFim,
      reagendadaDeId: r.visita.reagendadaDeId,
    },
  }).catch(() => undefined);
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
    filtro: url.searchParams.get("filtro"),
  });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ visitas: r.visitas, resumo: r.resumo, precisaReagendar: r.precisaReagendar });
}

/** POST /atendimento/api/visitas/:id/reagendar */
export async function reagendarVisita(
  request: Request,
  env: Env,
  visitaId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await reagendarVisitaApp(env.DB, identidade, visitaId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  await emitirEventoTenant(env, {
    tenantId: identidade?.tenantId ?? 1,
    tipo: "visita_reagendada",
    dados: {
      visitaAnteriorId: r.visitaAnteriorId,
      visitaId: r.visita.id,
      chamadoId: r.visita.chamadoId,
      protocolo: r.visita.protocolo,
      tecnico: r.visita.tecnico,
      janelaInicio: r.visita.janelaInicio,
      janelaFim: r.visita.janelaFim,
      motivoReagendamento: r.visita.motivoReagendamento,
    },
  }).catch(() => undefined);
  return json({ visita: r.visita, visitaAnteriorId: r.visitaAnteriorId }, 201);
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
  await emitirEventoTenant(env, {
    tenantId: identidade?.tenantId ?? 1,
    tipo: acao === "concluir" ? "visita_concluida" : "visita_cancelada",
    dados: { visitaId: r.id, status: r.status },
  }).catch(() => undefined);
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

/** POST /atendimento/api/kb/:id/atualizar */
export async function atualizarArtigo(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarArtigoDoTenant(env.DB, identidade, id, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ artigo: r.artigo });
}

/** POST /atendimento/api/kb/:id/excluir */
export async function excluirArtigo(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirArtigoDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** POST /atendimento/api/problemas/:id/atualizar */
export async function atualizarProblema(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarProblemaDoTenant(env.DB, identidade, id, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ problema: r.problema });
}

/** POST /atendimento/api/problemas/:id/excluir */
export async function excluirProblema(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirProblemaDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** GET /atendimento/api/grupos */
export async function listarGrupos(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarGruposDoTenant(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ grupos: r.grupos });
}

/** POST /atendimento/api/grupos */
export async function criarGrupo(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await criarGrupoApp(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ grupo: r.grupo }, 201);
}

/** POST /atendimento/api/grupos/:id/atualizar */
export async function atualizarGrupo(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarGrupoDoTenant(env.DB, identidade, id, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ grupo: r.grupo });
}

/** POST /atendimento/api/grupos/:id/excluir */
export async function excluirGrupo(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await excluirGrupoDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

export async function listarProblemas(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarProblemasDoTenant(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ problemas: r.problemas });
}

/** POST /atendimento/api/problemas */
export async function criarProblema(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await criarProblemaApp(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ problema: r.problema }, 201);
}

/** POST /atendimento/api/chamados/:id/problema — vincula/desvincula o problema-mestre. */
export async function vincularProblema(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const entrada = await corpoJsonOpcional(request);
  const r = await vincularProblemaApp(env.DB, identidade, chamadoId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ chamadoId: r.chamadoId, problemaId: r.problemaId });
}

/** POST /atendimento/api/problemas/:id/resolver */
export async function resolverProblema(
  request: Request,
  env: Env,
  problemaId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await resolverProblemaMestre(env.DB, identidade, problemaId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, status: r.status });
}

/** POST /atendimento/api/chamados/:id/anexos (multipart, campo "arquivo"). */
export async function anexarArquivo(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return erro(400, "Envio inválido (multipart).");
  }
  const bruto = form.get("arquivo");
  if (!bruto || typeof bruto === "string") return erro(400, "Informe o arquivo (campo arquivo).");
  const arquivo = bruto as unknown as File;
  if (typeof arquivo.size !== "number" || typeof arquivo.arrayBuffer !== "function") {
    return erro(400, "Arquivo inválido.");
  }
  const r = await anexarArquivoApp(
    env.DB,
    identidade,
    chamadoId,
    { nome: arquivo.name || "arquivo", bytes: await arquivo.arrayBuffer() },
    env.PHOTOS,
  );
  if (!r.ok) return erro(r.status, r.erro);
  return json({ anexo: r.anexo }, 201);
}

/** POST /atendimento/api/anexos/:id/excluir */
export async function excluirAnexo(
  request: Request,
  env: Env,
  anexoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirAnexoDoChamado(env.DB, identidade, anexoId, env.PHOTOS);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** GET /atendimento/api/chamados/:id/anexos/:anexoId — abre/baixa o anexo no painel. */
export async function baixarAnexo(
  request: Request,
  env: Env,
  chamadoId: number,
  anexoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await buscarAnexoPorId(env.DB, identidade, anexoId);
  if (!r.ok) return erro(r.status, r.erro);
  if (r.anexo.chamado_id !== chamadoId) return erro(404, "Anexo não encontrado.");
  const objeto = await env.PHOTOS.get(r.anexo.r2_key);
  if (!objeto) return erro(404, "Arquivo não encontrado no armazenamento.");
  const headers = new Headers();
  objeto.writeHttpMetadata(headers);
  headers.set("content-type", r.anexo.content_type);
  headers.set("cache-control", "private, no-store");
  headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(r.anexo.nome)}`);
  return new Response(objeto.body, { headers });
}

/** GET /atendimento/api/chamados/:id/anexos */
export async function listarAnexosDoChamado(
  request: Request,
  env: Env,
  chamadoId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarAnexosApp(env.DB, identidade, chamadoId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ anexos: r.anexos });
}

/**
 * Guarda por função operacional (Sprint 3): visualizador é somente
 * leitura; financeiro não altera chamados; técnico de campo só atua em
 * visitas/coletas/mensagens. Retorna Response de erro ou null (libera).
 */
export async function guardarFuncao(request: Request, env: Env): Promise<Response | null> {
  const identidade = await identidadeAtendente(request, env).catch(() => null);
  if (!identidade) return null;
  // Papel admin é acesso total: a função operacional (visualizador/
  // financeiro/técnico) só restringe atendentes.
  if (identidade.papel === "admin") return null;
  const funcao = identidade.funcao || "";
  const metodo = request.method.toUpperCase();
  const caminho = new URL(request.url).pathname;
  if (funcao === "visualizador" && metodo !== "GET") {
    return erro(403, "Perfil somente leitura: visualizador não altera chamados.");
  }
  if (funcao === "financeiro" && metodo !== "GET") {
    return erro(403, "Perfil financeiro: acesso somente leitura ao painel de chamados.");
  }
  if (funcao === "tecnico" && metodo !== "GET") {
    const permitido =
      /^\/atendimento\/api\/visitas\/\d+\/(concluir|cancelar|reagendar)$/.test(caminho) ||
      /^\/atendimento\/api\/chamados\/\d+\/visitas$/.test(caminho) ||
      /^\/atendimento\/api\/chamados\/\d+\/(coletas|mensagens|notas)$/.test(caminho);
    if (!permitido) {
      return erro(403, "Perfil técnico de campo: ação não permitida para este perfil.");
    }
  }
  return null;
}

/** GET /atendimento/api/regras-automacao */
export async function listarRegras(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await listarRegrasDoTenant(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ regras: r.regras });
}

/** POST /atendimento/api/regras-automacao */
export async function criarRegra(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await criarRegraAutomacao(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ regra: r.regra }, 201);
}

/** POST /atendimento/api/regras-automacao/:id/atualizar */
export async function atualizarRegra(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarRegraDoTenant(env.DB, identidade, id, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id });
}

/** POST /atendimento/api/regras-automacao/:id/excluir */
export async function excluirRegra(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await excluirRegraDoTenant(env.DB, identidade, id);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** GET /atendimento/api/api-tokens (admin) */
export async function listarTokens(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await listarTokensApi(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ tokens: r.tokens });
}

/** POST /atendimento/api/api-tokens (admin) — o token cru aparece uma única vez. */
export async function criarToken(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const entrada = await corpoJsonOpcional(request);
  const r = await criarTokenApi(env.DB, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ token: r.token, resumo: r.resumo }, 201);
}

/** POST /atendimento/api/api-tokens/:id/revogar (admin) */
export async function revogarToken(
  request: Request,
  env: Env,
  tokenId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const r = await revogarTokenApi(env.DB, identidade, tokenId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, ativo: false });
}

/** POST /atendimento/api/api-tokens/:id/excluir */
export async function excluirToken(
  request: Request,
  env: Env,
  tokenId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await excluirTokenApi(env.DB, identidade, tokenId);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** POST /atendimento/api/contratos/:codigo/portal-link — link do portal do cliente (30 dias). */
export async function gerarPortalLink(
  request: Request,
  env: Env,
  codigoContrato: string,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await gerarLinkPortal(env.DB, identidade, decodeURIComponent(codigoContrato));
  if (!r.ok) return erro(r.status, r.erro);
  const url = new URL(request.url);
  return json({ link: `${url.origin}/portal/${r.token}`, tokenExpiraEm: r.expiraEm }, 201);
}

/** POST /api/coletor/telemetria — sistema externo (ACS/ERP) empurra dados técnicos concluídos. */
export async function coletorTelemetria(request: Request, env: Env): Promise<Response> {
  const resolvido = await resolverTenantDoColetor(request, env);
  if ("resposta" in resolvido) return resolvido.resposta;
  const entrada = await corpoJsonOpcional(request);
  const r = await registrarTelemetriaExterna(env.DB, resolvido.tenantId, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, status: r.status }, 201);
}

/** GET /atendimento/api/minha-assinatura — estado do plano do próprio provedor. */
export async function minhaAssinatura(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  const url = new URL(request.url);
  const r = await minhaAssinaturaDoTenant(env.DB, cfg, identidade, {
    eventosLimite: url.searchParams.get("eventos")
      ? Number(url.searchParams.get("eventos"))
      : null,
  });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ assinatura: r.assinatura });
}

/** POST /atendimento/api/minha-assinatura/assinar — checkout self-service no Asaas. */
export async function assinarMinhaAssinatura(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  if (!cfg) return erro(503, "Cobrança online não configurada pela plataforma ainda.");
  const entrada = await corpoJsonOpcional(request);
  const r = await assinarProprioTenantNoAsaas(env.DB, cfg, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ gatewayAssinaturaId: r.gatewayAssinaturaId, linkPagamento: r.linkPagamento }, 201);
}

/** POST /atendimento/api/minha-assinatura/cancelar — cancelamento pelo provedor. */
export async function cancelarAssinaturaDoProvedor(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  const r = await cancelarMinhaAssinatura(env.DB, cfg, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** POST /atendimento/api/minha-assinatura/dados-cobranca — corrige e-mail/CPF/forma. */
export async function atualizarDadosCobranca(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  const entrada = await corpoJsonOpcional(request);
  const r = await atualizarDadosDeCobranca(env.DB, cfg, identidade, entrada);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** GET /atendimento/api/minha-assinatura/pix?cobrancaId= — 2ª via PIX. */
export async function pixDaMinhaCobranca(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const cfg = await resolverConfigAsaas(env);
  const url = new URL(request.url);
  const r = await obterPixDaCobranca(env.DB, cfg, identidade, url.searchParams.get("cobrancaId") ?? "");
  if (!r.ok) return erro(r.status, r.erro);
  return json({ payload: r.payload, encodedImage: r.encodedImage, expirationDate: r.expirationDate });
}
