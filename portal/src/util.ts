export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "cache-control": "no-store",
    },
  });
}

/**
 * Resposta HTML com cabeçalhos de segurança padrão: anti-clickjacking,
 * referrer oculto e CSP restritiva (scripts/estilos locais; nada externo).
 */
export function htmlSeguro(corpo: string, status = 200): Response {
  return new Response(corpo, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
        "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

export function erro(status: number, mensagem: string): Response {
  return json({ erro: mensagem }, status);
}

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Token do link do cliente: 32 bytes aleatórios (256 bits de entropia). */
export function gerarToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** No banco guardamos só o SHA-256 do token, nunca o token em si. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const ALFABETO_PROTOCOLO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Protocolo legível e imprevisível, ex.: NL-K8T2M4QX. */
export function gerarProtocolo(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let codigo = "";
  for (const b of bytes) codigo += ALFABETO_PROTOCOLO[b % ALFABETO_PROTOCOLO.length];
  return `NL-${codigo}`;
}

export function agoraIso(): string {
  return new Date().toISOString();
}

export function isoDaquiPorHoras(horas: number): string {
  return new Date(Date.now() + horas * 3_600_000).toISOString();
}

export const PRIORIDADES = ["baixa", "normal", "alta", "urgente"] as const;
export type Prioridade = (typeof PRIORIDADES)[number];

/** Janela de SLA (horas desde a criação) por prioridade. */
export function horasPorPrioridade(prioridade: string): number {
  switch (prioridade) {
    case "urgente":
      return 4;
    case "alta":
      return 8;
    case "baixa":
      return 48;
    default:
      return 24;
  }
}

/** Prazo de atendimento (SLA) calculado a partir da criação do chamado. */
export function prazoSlaIso(criadoEmIso: string, prioridade: string): string {
  return new Date(
    new Date(criadoEmIso).getTime() + horasPorPrioridade(prioridade) * 3_600_000,
  ).toISOString();
}

function bytesParaBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ParaBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const PBKDF2_ITERACOES = 100_000;

/**
 * Hash de senha PBKDF2-HMAC-SHA256 (WebCrypto), formato
 * `pbkdf2$<iteracoes>$<sal b64>$<hash b64>` — nunca a senha em texto.
 */
export async function hashSenha(senha: string): Promise<string> {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(senha),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: sal, iterations: PBKDF2_ITERACOES, hash: "SHA-256" },
    material,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERACOES}$${bytesParaBase64(sal)}$${bytesParaBase64(new Uint8Array(bits))}`;
}

/** Confere a senha contra o hash guardado (comparação em tempo constante). */
export async function verificarSenha(senha: string, armazenado: string): Promise<boolean> {
  try {
    const partes = armazenado.split("$");
    if (partes.length !== 4 || partes[0] !== "pbkdf2") return false;
    const iteracoes = Number.parseInt(partes[1], 10);
    if (!Number.isInteger(iteracoes) || iteracoes < 1 || iteracoes > 1_000_000) return false;
    const sal = base64ParaBytes(partes[2]);
    const esperado = base64ParaBytes(partes[3]);
    if (esperado.length === 0) return false;
    const material = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(senha),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: sal, iterations: iteracoes, hash: "SHA-256" },
      material,
      esperado.length * 8,
    );
    const derivado = new Uint8Array(bits);
    let dif = 0;
    for (let i = 0; i < esperado.length; i++) dif |= derivado[i] ^ esperado[i];
    return dif === 0;
  } catch {
    return false;
  }
}
