/**
 * Constantes e validação compartilhada dos casos de uso de chamados
 * (Fase C3). Sem HTTP: quem chama decide status/mensagem a partir do
 * resultado tipado.
 */

export const TOKEN_VALIDADE_HORAS = 48;
export const CODIGO_CONTRATO_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export const PAPEIS = ["admin", "atendente"] as const;

export function normalizarEmail(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const email = valor.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120 ? email : null;
}

export function lerNome(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const nome = valor.trim();
  return nome.length >= 1 && nome.length <= 80 ? nome : null;
}

/** Texto curto opcional: null se ausente/vazio; undefined se inválido. */
export function lerTextoOpcional(
  valor: unknown,
  maximo = 80,
): string | null | undefined {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string") return undefined;
  const limpo = valor.trim();
  if (limpo.length < 1 || limpo.length > maximo || /[\u0000-\u001F\u007F]/.test(limpo)) {
    return undefined;
  }
  return limpo;
}
