import type { Env } from "./env";
import { enviarEmailTexto } from "./notificacao";
import {
  agoraIso,
  erro,
  gerarToken,
  hashSenha,
  hashToken,
  isoDaquiPorHoras,
  json,
  verificarSenha,
} from "./util";

/**
 * Login próprio do painel (além do Cloudflare Access):
 * - sessão por cookie HttpOnly com token opaco (hash SHA-256 no D1);
 * - identidade: sessão válida > DEV_MODE local > header do Access com
 *   e-mail cadastrado e ativo em `usuarios` (fail-closed sem cadastro);
 * - páginas do painel sem sessão redirecionam para /login;
 * - só papel "admin" cadastra/administra usuários e abre o menu Configurações.
 */

export interface Identidade {
  usuarioId: number | null;
  email: string;
  nome: string;
  papel: "admin" | "atendente";
}

interface UsuarioRow {
  id: number;
  nome: string;
  email: string;
  senha_hash: string;
  papel: string;
  ativo: number;
  criado_em: string;
}

const COOKIE_SESSAO = "netlens_sessao";
const SESSAO_VALIDADE_HORAS = 24 * 7;
const PAPEIS = ["admin", "atendente"] as const;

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

async function criarSessao(env: Env, usuarioId: number): Promise<string> {
  const token = gerarToken();
  const hash = await hashToken(token);
  const agora = agoraIso();
  await env.DB.prepare(
    "INSERT INTO sessoes (token_hash, usuario_id, criado_em, expira_em, ultimo_acesso_em) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(hash, usuarioId, agora, isoDaquiPorHoras(SESSAO_VALIDADE_HORAS), agora)
    .run();
  return token;
}

async function destruirSessao(env: Env, request: Request): Promise<void> {
  const token = tokenDoCookie(request);
  if (!token) return;
  try {
    await env.DB.prepare("DELETE FROM sessoes WHERE token_hash = ?")
      .bind(await hashToken(token))
      .run();
  } catch {
    // logout best-effort: o cookie é limpo de qualquer forma
  }
}

/** Identidade de quem chama: sessão > DEV_MODE (local) > Access cadastrado. */
export async function identidadeAtendente(
  request: Request,
  env: Env,
): Promise<Identidade | null> {
  const token = tokenDoCookie(request);
  if (token) {
    try {
      const hash = await hashToken(token);
      const row = await env.DB.prepare(
        `SELECT u.id, u.nome, u.email, u.papel
           FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
          WHERE s.token_hash = ? AND s.expira_em > ? AND u.ativo = 1`,
      )
        .bind(hash, agoraIso())
        .first<{ id: number; nome: string; email: string; papel: string }>();
      if (row) {
        await env.DB.prepare("UPDATE sessoes SET ultimo_acesso_em = ? WHERE token_hash = ?")
          .bind(agoraIso(), hash)
          .run()
          .catch(() => undefined);
        return {
          usuarioId: row.id,
          email: row.email,
          nome: row.nome,
          papel: row.papel === "admin" ? "admin" : "atendente",
        };
      }
    } catch {
      // sem banco/sessão inválida: cai para os próximos fatores
    }
  }

  if (env.DEV_MODE === "1") {
    return { usuarioId: null, email: "dev@localhost", nome: "Dev local", papel: "admin" };
  }

  const emailAccess = request.headers
    .get("CF-Access-Authenticated-User-Email")
    ?.trim()
    .toLowerCase();
  if (emailAccess) {
    try {
      const row = await env.DB.prepare(
        "SELECT id, nome, email, papel FROM usuarios WHERE email = ? AND ativo = 1",
      )
        .bind(emailAccess)
        .first<{ id: number; nome: string; email: string; papel: string }>();
      if (row) {
        return {
          usuarioId: row.id,
          email: row.email,
          nome: row.nome,
          papel: row.papel === "admin" ? "admin" : "atendente",
        };
      }
    } catch {
      return null;
    }
  }
  return null;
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

function normalizarEmail(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const email = valor.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120 ? email : null;
}

function lerNome(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const nome = valor.trim();
  return nome.length >= 1 && nome.length <= 80 ? nome : null;
}

function resumoUsuario(u: UsuarioRow): Record<string, unknown> {
  return {
    id: u.id,
    nome: u.nome,
    email: u.email,
    papel: u.papel,
    ativo: u.ativo === 1,
    criadoEm: u.criado_em,
  };
}

async function contarUsuarios(env: Env): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios")
    .first<{ n: number }>()
    .catch(() => null);
  return row?.n ?? 0;
}

/** GET /api/auth/estado — a tela de login decide o modo (entrar x primeiro admin). */
export async function estadoAuth(env: Env): Promise<Response> {
  return json({
    temUsuarios: (await contarUsuarios(env)) > 0,
    googleConfigurado: Boolean(env.GOOGLE_CLIENT_ID?.trim()),
  });
}

/** POST /api/auth/primeiro-admin — só enquanto não há nenhum usuário. */
export async function primeiroAdmin(request: Request, env: Env): Promise<Response> {
  if ((await contarUsuarios(env)) > 0) {
    return erro(409, "Já existe um usuário cadastrado. Faça login.");
  }
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const nome = lerNome(corpo.nome);
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  if (!nome) return erro(400, "Informe o nome (até 80 caracteres).");
  if (!email) return erro(400, "Informe um e-mail válido.");
  if (senha.length < 8) return erro(400, "A senha precisa de ao menos 8 caracteres.");

  const hash = await hashSenha(senha);
  const agora = agoraIso();
  const inserido = await env.DB.prepare(
    "INSERT INTO usuarios (nome, email, senha_hash, papel, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, 'admin', 1, ?, ?)",
  )
    .bind(nome, email, hash, agora, agora)
    .run();
  const usuarioId = Number(inserido.meta.last_row_id);
  const token = await criarSessao(env, usuarioId);
  return respostaComCookie(
    request,
    { usuario: { id: usuarioId, nome, email, papel: "admin" } },
    cookieSessao(request, token),
  );
}

const LIMITE_FALHAS_LOGIN = 5;
const JANELA_FALHAS_MIN = 15;

/** Falhas recentes de login para o e-mail (janela deslizante simples). */
async function tentativasRecentes(env: Env, email: string): Promise<number> {
  if (!email) return 0;
  const row = await env.DB.prepare(
    "SELECT tentativas, atualizado_em FROM tentativas_login WHERE email = ?",
  )
    .bind(email)
    .first<{ tentativas: number; atualizado_em: string }>()
    .catch(() => null);
  if (!row) return 0;
  const idadeMin = (Date.now() - new Date(row.atualizado_em).getTime()) / 60000;
  return idadeMin <= JANELA_FALHAS_MIN ? row.tentativas : 0;
}

async function registrarFalhaLogin(env: Env, email: string): Promise<void> {
  if (!email) return;
  const atual = await tentativasRecentes(env, email);
  await env.DB.prepare(
    `INSERT INTO tentativas_login (email, tentativas, atualizado_em) VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET tentativas = excluded.tentativas, atualizado_em = excluded.atualizado_em`,
  )
    .bind(email, atual + 1, agoraIso())
    .run()
    .catch(() => undefined);
}

async function limparFalhasLogin(env: Env, email: string): Promise<void> {
  if (!email) return;
  await env.DB.prepare("DELETE FROM tentativas_login WHERE email = ?")
    .bind(email)
    .run()
    .catch(() => undefined);
}

/** POST /api/auth/login */
export async function entrar(request: Request, env: Env): Promise<Response> {
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  const chaveTentativas =
    typeof corpo.email === "string" ? corpo.email.trim().toLowerCase().slice(0, 120) : "";
  if ((await tentativasRecentes(env, chaveTentativas)) >= LIMITE_FALHAS_LOGIN) {
    return erro(429, "Muitas tentativas de login. Aguarde 15 minutos e tente de novo.");
  }
  if (!email || !senha) {
    await registrarFalhaLogin(env, chaveTentativas);
    return erro(401, "E-mail ou senha inválidos.");
  }

  const row = await env.DB.prepare("SELECT * FROM usuarios WHERE email = ?")
    .bind(email)
    .first<UsuarioRow>();
  if (!row || row.ativo !== 1 || !(await verificarSenha(senha, row.senha_hash))) {
    await registrarFalhaLogin(env, chaveTentativas);
    return erro(401, "E-mail ou senha inválidos.");
  }
  await limparFalhasLogin(env, chaveTentativas);
  const token = await criarSessao(env, row.id);
  return respostaComCookie(
    request,
    {
      usuario: {
        id: row.id,
        nome: row.nome,
        email: row.email,
        papel: row.papel === "admin" ? "admin" : "atendente",
      },
    },
    cookieSessao(request, token),
  );
}

/** POST /api/auth/logout */
export async function sair(request: Request, env: Env): Promise<Response> {
  await destruirSessao(env, request);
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
    // corpo inválido cai no genérico abaixo
  }
  const email = normalizarEmail(corpo.email);
  if (email) {
    const row = await env.DB.prepare("SELECT id FROM usuarios WHERE email = ? AND ativo = 1")
      .bind(email)
      .first<{ id: number }>()
      .catch(() => null);
    if (row) {
      const token = gerarToken();
      await env.DB.prepare(
        "INSERT INTO tokens_recuperacao (token_hash, usuario_id, criado_em, expira_em) VALUES (?, ?, ?, ?)",
      )
        .bind(await hashToken(token), row.id, agoraIso(), isoDaquiPorHoras(1))
        .run();
      const link = `${new URL(request.url).origin}/login?redefinir=${encodeURIComponent(token)}`;
      await enviarEmailTexto(
        env,
        "NetLens — redefinir sua senha",
        `Recebemos um pedido para redefinir a senha do painel NetLens.\n\nAbra o link (válido por 1 hora):\n${link}\n\nSe não foi você, ignore este e-mail.`,
      );
    }
  }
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
  const token = typeof corpo.token === "string" ? corpo.token : "";
  const novaSenha = typeof corpo.novaSenha === "string" ? corpo.novaSenha : "";
  if (novaSenha.length < 8) return erro(400, "A nova senha precisa de ao menos 8 caracteres.");
  if (!token || token.length > 200) return erro(400, "Link inválido ou expirado.");

  const hash = await hashToken(token);
  const row = await env.DB.prepare("SELECT * FROM tokens_recuperacao WHERE token_hash = ?")
    .bind(hash)
    .first<{ usuario_id: number; expira_em: string; usado_em: string | null }>();
  if (!row || row.usado_em !== null || new Date(row.expira_em).getTime() <= Date.now()) {
    return erro(400, "Link inválido ou expirado.");
  }
  const agora = agoraIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE usuarios SET senha_hash = ?, atualizado_em = ? WHERE id = ?")
      .bind(await hashSenha(novaSenha), agora, row.usuario_id),
    env.DB.prepare("UPDATE tokens_recuperacao SET usado_em = ? WHERE token_hash = ?")
      .bind(agora, hash),
    env.DB.prepare("DELETE FROM sessoes WHERE usuario_id = ?").bind(row.usuario_id),
  ]);
  return json({ ok: true });
}

/** POST /api/auth/trocar-senha {senhaAtual, novaSenha} — usuário logado. */
export async function trocarMinhaSenha(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  if (!identidade) return erro(401, "Não autenticado.");
  if (identidade.usuarioId === null) {
    return erro(400, "A conta local de desenvolvimento não tem senha.");
  }
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const senhaAtual = typeof corpo.senhaAtual === "string" ? corpo.senhaAtual : "";
  const novaSenha = typeof corpo.novaSenha === "string" ? corpo.novaSenha : "";
  if (novaSenha.length < 8) return erro(400, "A nova senha precisa de ao menos 8 caracteres.");

  const row = await env.DB.prepare("SELECT * FROM usuarios WHERE id = ?")
    .bind(identidade.usuarioId)
    .first<UsuarioRow>();
  if (!row || !(await verificarSenha(senhaAtual, row.senha_hash))) {
    return erro(401, "Senha atual incorreta.");
  }
  await env.DB.prepare("UPDATE usuarios SET senha_hash = ?, atualizado_em = ? WHERE id = ?")
    .bind(await hashSenha(novaSenha), agoraIso(), identidade.usuarioId)
    .run();

  // Mantém a sessão atual; derruba as demais.
  const tokenAtual = tokenDoCookie(request);
  if (tokenAtual) {
    await env.DB.prepare(
      "DELETE FROM sessoes WHERE usuario_id = ? AND token_hash != ?",
    )
      .bind(identidade.usuarioId, await hashToken(tokenAtual))
      .run()
      .catch(() => undefined);
  }
  return json({ ok: true });
}

// ---- Login com Google (OAuth2/OIDC) ---------------------------------------
// Fluxo: /api/auth/google -> Google -> /api/auth/google/callback troca o
// código, verifica a assinatura e as claims do id_token (RS256/JWKS) e cria
// a mesma sessão do login por senha. E-mail não cadastrado só entra com
// GOOGLE_PERMITIR_CADASTRO=1 (auto-cadastro como atendente); caso contrário
// o administrador precisa cadastrar o e-mail antes (mesma regra do Access).

const COOKIE_STATE = "netlens_oauth_state";
const GOOGLE_AUTH_PADRAO = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_PADRAO = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_PADRAO = "https://www.googleapis.com/oauth2/v3/certs";

export function montarUrlAutorizacaoGoogle(params: {
  authUrl: string;
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(params.authUrl);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

function decodificarBase64Url(texto: string): Uint8Array {
  const normalizado = texto.replace(/-/g, "+").replace(/_/g, "/");
  const comPadding = normalizado.padEnd(Math.ceil(normalizado.length / 4) * 4, "=");
  const bin = atob(comPadding);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function decodificarPayloadJwt(idToken: string): Record<string, unknown> | null {
  const partes = idToken.split(".");
  if (partes.length !== 3) return null;
  try {
    return JSON.parse(
      new TextDecoder().decode(decodificarBase64Url(partes[1])),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function validarClaimsGoogle(
  claims: Record<string, unknown>,
  clientId: string,
  agoraSegundos: number,
): boolean {
  return (
    claims.iss === "https://accounts.google.com" &&
    claims.aud === clientId &&
    typeof claims.exp === "number" &&
    claims.exp > agoraSegundos &&
    typeof claims.email === "string" &&
    claims.email_verified === true
  );
}

async function verificarAssinaturaJwt(idToken: string, jwksUrl: string): Promise<boolean> {
  try {
    const [cabecaB64, payloadB64, assinaturaB64] = idToken.split(".");
    if (!assinaturaB64) return false;
    const cabeca = JSON.parse(
      new TextDecoder().decode(decodificarBase64Url(cabecaB64)),
    ) as { kid?: string; alg?: string };
    if (cabeca.alg !== "RS256" || !cabeca.kid) return false;
    const jwksResp = await fetch(jwksUrl);
    if (!jwksResp.ok) return false;
    const jwks = (await jwksResp.json()) as { keys?: JsonWebKey[] };
    const jwk = jwks.keys?.find((k) => (k as { kid?: string }).kid === cabeca.kid);
    if (!jwk) return false;
    const chave = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      chave,
      decodificarBase64Url(assinaturaB64) as unknown as BufferSource,
      new TextEncoder().encode(`${cabecaB64}.${payloadB64}`),
    );
  } catch {
    return false;
  }
}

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
  let usuario = await env.DB.prepare("SELECT * FROM usuarios WHERE email = ?")
    .bind(email)
    .first<UsuarioRow>();
  if (!usuario) {
    if (env.GOOGLE_PERMITIR_CADASTRO !== "1") {
      return voltar("google_nao_cadastrado");
    }
    const nome = (nomeClaims || email.split("@")[0]).slice(0, 80);
    const agora = agoraIso();
    const inserido = await env.DB.prepare(
      "INSERT INTO usuarios (nome, email, senha_hash, papel, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, 'atendente', 1, ?, ?)",
    )
      .bind(nome, email, await hashSenha(gerarToken()), agora, agora)
      .run();
    usuario = {
      id: Number(inserido.meta.last_row_id),
      nome,
      email,
      senha_hash: "",
      papel: "atendente",
      ativo: 1,
      criado_em: agora,
    };
  }
  if (usuario.ativo !== 1) return voltar("conta_desativada");

  const token = await criarSessao(env, usuario.id);
  const headers = new Headers({ location: `${url.origin}/` });
  headers.append("set-cookie", cookieSessao(request, token));
  headers.append("set-cookie", cookieStateLimpo());
  return new Response(null, { status: 302, headers });
}

async function exigirAdmin(request: Request, env: Env): Promise<Response | null> {
  const identidade = await identidadeAtendente(request, env);
  if (!identidade) return erro(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return erro(403, "Só administradores podem gerenciar usuários.");
  }
  return null;
}

/** GET /atendimento/api/usuarios (só admin) */
export async function listarUsuarios(request: Request, env: Env): Promise<Response> {
  const negado = await exigirAdmin(request, env);
  if (negado) return negado;
  const { results } = await env.DB.prepare(
    "SELECT id, nome, email, senha_hash, papel, ativo, criado_em FROM usuarios ORDER BY nome",
  ).all<UsuarioRow>();
  return json({ usuarios: results.map(resumoUsuario) });
}

/** POST /atendimento/api/usuarios (só admin) */
export async function criarUsuario(request: Request, env: Env): Promise<Response> {
  const negado = await exigirAdmin(request, env);
  if (negado) return negado;
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }
  const nome = lerNome(corpo.nome);
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  const papel = corpo.papel === undefined || corpo.papel === "" ? "atendente" : corpo.papel;
  if (!nome) return erro(400, "Informe o nome (até 80 caracteres).");
  if (!email) return erro(400, "Informe um e-mail válido.");
  if (senha.length < 8) return erro(400, "A senha precisa de ao menos 8 caracteres.");
  if (!(PAPEIS as readonly string[]).includes(papel as string)) {
    return erro(400, "Papel deve ser admin ou atendente.");
  }
  const agora = agoraIso();
  try {
    const inserido = await env.DB.prepare(
      "INSERT INTO usuarios (nome, email, senha_hash, papel, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, 1, ?, ?)",
    )
      .bind(nome, email, await hashSenha(senha), papel, agora, agora)
      .run();
    return json(
      {
        usuario: {
          id: Number(inserido.meta.last_row_id),
          nome,
          email,
          papel,
          ativo: true,
          criadoEm: agora,
        },
      },
      201,
    );
  } catch {
    return erro(409, "Já existe um usuário com este e-mail.");
  }
}

/** POST /atendimento/api/usuarios/:id/atualizar (só admin) */
export async function atualizarUsuario(
  request: Request,
  env: Env,
  usuarioId: number,
): Promise<Response> {
  const negado = await exigirAdmin(request, env);
  if (negado) return negado;
  const atual = await env.DB.prepare("SELECT * FROM usuarios WHERE id = ?")
    .bind(usuarioId)
    .first<UsuarioRow>();
  if (!atual) return erro(404, "Usuário não encontrado.");

  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return erro(400, "Corpo inválido: esperado JSON.");
  }

  const campos: string[] = [];
  const valores: unknown[] = [];
  if ("nome" in corpo) {
    const nome = lerNome(corpo.nome);
    if (!nome) return erro(400, "Nome inválido (até 80 caracteres).");
    campos.push("nome = ?");
    valores.push(nome);
  }
  if ("email" in corpo) {
    const email = normalizarEmail(corpo.email);
    if (!email) return erro(400, "E-mail inválido.");
    campos.push("email = ?");
    valores.push(email);
  }
  if ("papel" in corpo) {
    if (!(PAPEIS as readonly string[]).includes(corpo.papel as string)) {
      return erro(400, "Papel deve ser admin ou atendente.");
    }
    campos.push("papel = ?");
    valores.push(corpo.papel);
  }
  if ("ativo" in corpo) {
    if (typeof corpo.ativo !== "boolean") return erro(400, "ativo deve ser true ou false.");
    campos.push("ativo = ?");
    valores.push(corpo.ativo ? 1 : 0);
  }
  if ("senha" in corpo && corpo.senha !== undefined && corpo.senha !== "") {
    if (typeof corpo.senha !== "string" || corpo.senha.length < 8) {
      return erro(400, "A senha precisa de ao menos 8 caracteres.");
    }
    campos.push("senha_hash = ?");
    valores.push(await hashSenha(corpo.senha));
  }
  if (!campos.length) return erro(400, "Nada para atualizar.");

  campos.push("atualizado_em = ?");
  valores.push(agoraIso(), usuarioId);
  try {
    await env.DB.prepare(`UPDATE usuarios SET ${campos.join(", ")} WHERE id = ?`)
      .bind(...valores)
      .run();
  } catch {
    return erro(409, "Já existe um usuário com este e-mail.");
  }
  if (corpo.ativo === false) {
    await env.DB.prepare("DELETE FROM sessoes WHERE usuario_id = ?")
      .bind(usuarioId)
      .run()
      .catch(() => undefined);
  }

  const atualizado = await env.DB.prepare("SELECT * FROM usuarios WHERE id = ?")
    .bind(usuarioId)
    .first<UsuarioRow>();
  return json({ usuario: resumoUsuario(atualizado!) });
}
