/**
 * Constantes e validação compartilhada dos casos de uso de chamados
 * (Fase C3). Sem HTTP: quem chama decide status/mensagem a partir do
 * resultado tipado.
 */

export const TOKEN_VALIDADE_HORAS = 48;
export const CODIGO_CONTRATO_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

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
