/**
 * Login com Google (OAuth2/OIDC) — partes puras (Fase C4c): montar a URL
 * de autorização, decodificar o payload do id_token, validar as claims e
 * verificar a assinatura RS256 via JWKS. A troca de código e os cookies/
 * redirects são do handler HTTP; a regra de cadastro/ativação mora em
 * application/sessao.ts (entrarComGoogle).
 */

export const GOOGLE_AUTH_PADRAO = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_PADRAO = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_PADRAO = "https://www.googleapis.com/oauth2/v3/certs";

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

export async function verificarAssinaturaJwt(idToken: string, jwksUrl: string): Promise<boolean> {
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
