import type { Env } from "../env";
import { enviarEmailTexto } from "../notificacao";
import { erro, gerarToken, json } from "../util";
import { resolverIdentidade, type Identidade } from "../application/identidade";
import { identidadePorTokenApi } from "./api-token";
import { resolverTenantPadraoId } from "../infra/tenant-repository";
import {
  criarSessao as criarSessaoApp,
  destruirSessao as destruirSessaoApp,
  entrar as entrarApp,
  entrarComGoogle as entrarComGoogleApp,
  estadoAuth as estadoAuthApp,
  primeiroAdmin as primeiroAdminApp,
  recuperarSenha as recuperarSenhaApp,
  redefinirSenha as redefinirSenhaApp,
  trocarMinhaSenha as trocarMinhaSenhaApp,
} from "../application/sessao";
import {
  atualizarUsuario as atualizarUsuarioApp,
  criarUsuario as criarUsuarioApp,
  listarUsuarios as listarUsuariosApp,
} from "../application/usuarios";
import {
  GOOGLE_AUTH_PADRAO,
  GOOGLE_JWKS_PADRAO,
  GOOGLE_TOKEN_PADRAO,
  decodificarPayloadJwt,
  montarUrlAutorizacaoGoogle,
  validarClaimsGoogle,
  verificarAssinaturaJwt,
} from "../application/google";

export { decodificarPayloadJwt, montarUrlAutorizacaoGoogle, validarClaimsGoogle };

export type { Identidade };

/**
 * Login próprio do painel (além do Cloudflare Access):
 * - sessão por cookie HttpOnly com token opaco (hash SHA-256 no D1);
 * - identidade: sessão válida > DEV_MODE local > header do Access com
 *   e-mail cadastrado e ativo em `usuarios` (fail-closed sem cadastro);
 * - páginas do painel sem sessão redirecionam para /login;
 * - só papel "admin" cadastra/administra usuários e abre o menu Configurações.
 */

const COOKIE_SESSAO = "netlens_sessao";
const SESSAO_VALIDADE_HORAS = 24 * 7;

function lerCookie(request: Request, nomeCookie: string): string | null {
  const cabecalho = request.headers.get("cookie") ?? "";
  for (const trecho of cabecalho.split(";")) {
    const [nome, ...resto] = trecho.trim().split("=");
    if (nome === nomeCookie) {
      const valor = decodeURIComponent(resto.join("="));
      return valor.length > 0 && valor.length <= 500 ? valor : null;
    }
  }
  return null;
}

function tokenDoCookie(request: Request): string | null {
  return lerCookie(request, COOKIE_SESSAO);
}

function respostaComCookie(request: Request, dados: unknown, cookie: string): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "set-cookie": cookie,
  });
  return new Response(JSON.stringify(dados), { status: 200, headers });
}

function cookieSessao(request: Request, token: string): string {
  const seguro = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_SESSAO}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${SESSAO_VALIDADE_HORAS * 3600}; SameSite=Lax${seguro}`;
}

function cookieLimpo(): string {
  return `${COOKIE_SESSAO}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

/** Identidade de quem chama: sessão > DEV_MODE (local) > Access cadastrado. */
export async function identidadeAtendente(
  request: Request,
  env: Env,
): Promise<Identidade | null> {
  const porSessao = await resolverIdentidade(env.DB, {
    tokenSessao: tokenDoCookie(request),
    devMode: env.DEV_MODE === "1",
    emailAccess: request.headers.get("CF-Access-Authenticated-User-Email"),
  });
  if (porSessao) return porSessao;
  return identidadePorTokenApi(request, env);
}

/** Bloqueia a API do atendente sem identidade (mantém o contrato 401). */
export async function exigirAtendente(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const identidade = await identidadeAtendente(request, env);
  if (identidade) return null;
  return erro(
    401,
    "Não autenticado. Faça login em /login ou proteja /atendimento/* com o Cloudflare Access para e-mails cadastrados.",
  );
}

/** GET /api/auth/estado — a tela de login decide o modo (entrar x primeiro admin). */
export async function estadoAuth(env: Env): Promise<Response> {
  return json(await estadoAuthApp(env.DB, Boolean(env.GOOGLE_CLIENT_ID?.trim())));
}

/** POST /api/auth/primeiro-admin — só enquanto não há nenhum usuário. */
export async function primeiroAdmin(request: Request, env: Env): Promise<Response> {
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await primeiroAdminApp(
    env.DB,
    { corpoValido, corpo },
    await resolverTenantPadraoId(env.DB),
  );
  if (!r.ok) return erro(r.status, r.erro);
  return respostaComCookie(request, { usuario: r.usuario }, cookieSessao(request, r.token));
}

/** POST /api/auth/login */
export async function entrar(request: Request, env: Env): Promise<Response> {
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const r = await entrarApp(env.DB, corpo);
  if (!r.ok) return erro(r.status, r.erro);
  return respostaComCookie(request, { usuario: r.usuario }, cookieSessao(request, r.token));
}

/** POST /api/auth/logout */
export async function sair(request: Request, env: Env): Promise<Response> {
  await destruirSessaoApp(env.DB, tokenDoCookie(request));
  return respostaComCookie(request, { ok: true }, cookieLimpo());
}

/** GET /api/auth/eu */
export async function meuUsuario(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  if (!identidade) return erro(401, "Não autenticado.");
  return json({
    usuario: {
      id: identidade.usuarioId,
      nome: identidade.nome,
      email: identidade.email,
      papel: identidade.papel,
    },
  });
}

/** POST /api/auth/recuperar — sempre responde ok (não revela se o e-mail existe). */
export async function recuperarSenha(request: Request, env: Env): Promise<Response> {
  let corpo: Record<string, unknown> = {};
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    // corpo inválido cai no genérico do caso de uso
  }
  await recuperarSenhaApp(env.DB, corpo, {
    origin: new URL(request.url).origin,
    enviarEmail: (assunto, texto) => enviarEmailTexto(env, assunto, texto),
  });
  return json({ ok: true });
}

/** POST /api/auth/redefinir-senha {token, novaSenha} */
export async function redefinirSenha(request: Request, env: Env): Promise<Response> {
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const r = await redefinirSenhaApp(env.DB, corpo);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

/** POST /api/auth/trocar-senha {senhaAtual, novaSenha} — usuário logado. */
export async function trocarMinhaSenha(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await trocarMinhaSenhaApp(env.DB, identidade, tokenDoCookie(request), {
    corpoValido,
    corpo,
  });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true });
}

// ---- Login com Google (OAuth2/OIDC) ---------------------------------------
// Fluxo: /api/auth/google -> Google -> /api/auth/google/callback troca o
// código, verifica a assinatura e as claims do id_token (RS256/JWKS) e cria
// a mesma sessão do login por senha. E-mail não cadastrado só entra com
// GOOGLE_PERMITIR_CADASTRO=1 (auto-cadastro como atendente); caso contrário
// o administrador precisa cadastrar o e-mail antes (mesma regra do Access).

const COOKIE_STATE = "netlens_oauth_state";
function redirectGoogle(request: Request): string {
  return `${new URL(request.url).origin}/api/auth/google/callback`;
}

function cookieState(request: Request, state: string): string {
  const seguro = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_STATE}=${encodeURIComponent(state)}; HttpOnly; Path=/api/auth; Max-Age=600; SameSite=Lax${seguro}`;
}

function cookieStateLimpo(): string {
  return `${COOKIE_STATE}=; HttpOnly; Path=/api/auth; Max-Age=0; SameSite=Lax`;
}

/** GET /api/auth/google — inicia o fluxo (302 para o Google). */
export async function iniciarGoogle(request: Request, env: Env): Promise<Response> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return erro(503, "Login com Google não configurado.");
  const state = gerarToken();
  const destino = montarUrlAutorizacaoGoogle({
    authUrl: env.GOOGLE_AUTH_URL?.trim() || GOOGLE_AUTH_PADRAO,
    clientId,
    redirectUri: redirectGoogle(request),
    state,
  });
  const headers = new Headers({ location: destino });
  headers.append("set-cookie", cookieState(request, state));
  return new Response(null, { status: 302, headers });
}

/** GET /api/auth/google/callback — troca o código, verifica e cria a sessão. */
export async function callbackGoogle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const voltar = (codigoErro: string): Response => {
    const headers = new Headers({
      location: `${url.origin}/login?erro=${encodeURIComponent(codigoErro)}`,
    });
    headers.append("set-cookie", cookieStateLimpo());
    return new Response(null, { status: 302, headers });
  };

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (
    url.searchParams.get("error") ||
    !code ||
    !state ||
    state !== lerCookie(request, COOKIE_STATE)
  ) {
    return voltar("google_cancelado");
  }
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return voltar("google_nao_configurado");

  let idToken: string | null = null;
  try {
    const tokenUrl = env.GOOGLE_TOKEN_URL?.trim() || GOOGLE_TOKEN_PADRAO;
    const resp = await fetch(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectGoogle(request),
        grant_type: "authorization_code",
      }).toString(),
    });
    if (!resp.ok) return voltar("google_falhou");
    const corpo = (await resp.json()) as { id_token?: string };
    idToken = corpo.id_token ?? null;
  } catch {
    return voltar("google_falhou");
  }
  if (!idToken) return voltar("google_falhou");

  const claims = decodificarPayloadJwt(idToken);
  if (!claims || !validarClaimsGoogle(claims, clientId, Math.floor(Date.now() / 1000))) {
    return voltar("google_token_invalido");
  }
  const jwksUrl = env.GOOGLE_JWKS_URL?.trim() || GOOGLE_JWKS_PADRAO;
  if (!(await verificarAssinaturaJwt(idToken, jwksUrl))) {
    return voltar("google_token_invalido");
  }

  const email = String(claims.email).trim().toLowerCase();
  const nomeClaims = typeof claims.name === "string" ? claims.name.trim() : "";
  const r = await entrarComGoogleApp(env.DB, {
    email,
    nomeClaims,
    permitirCadastro: env.GOOGLE_PERMITIR_CADASTRO === "1",
    tenantPadraoId: await resolverTenantPadraoId(env.DB),
  });
  if (!r.ok) return voltar(r.erroCodigo);

  const token = await criarSessaoApp(env.DB, r.usuarioId, r.tenantId);
  const headers = new Headers({ location: `${url.origin}/` });
  headers.append("set-cookie", cookieSessao(request, token));
  headers.append("set-cookie", cookieStateLimpo());
  return new Response(null, { status: 302, headers });
}

/** GET /atendimento/api/usuarios (só admin) */
export async function listarUsuarios(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarUsuariosApp(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ usuarios: r.usuarios });
}

/** POST /atendimento/api/usuarios (só admin) */
export async function criarUsuario(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await criarUsuarioApp(env.DB, identidade, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ usuario: r.usuario }, 201);
}

/** POST /atendimento/api/usuarios/:id/atualizar (só admin) */
export async function atualizarUsuario(
  request: Request,
  env: Env,
  usuarioId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await atualizarUsuarioApp(env.DB, identidade, usuarioId, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ usuario: r.usuario });
}
