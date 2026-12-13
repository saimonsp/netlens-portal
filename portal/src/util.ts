export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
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
