import {
  atualizarTokenDoChamado,
  buscarParaNovoLink,
} from "../infra/chamado-write-repository";
import { agoraIso, gerarToken, hashToken, isoDaquiPorHoras } from "../util";
import { TOKEN_VALIDADE_HORAS } from "./validacao";

/**
 * Caso de uso: gerar um link novo (48h) para chamado ainda não enviado —
 * substitui o token atual, invalidando o link anterior/expirado.
 */
export type ResultadoGerarNovoLink =
  | { ok: true; chamadoId: number; protocolo: string; token: string; tokenExpiraEm: string }
  | { ok: false; status: 404 | 409; erro: string };

export async function gerarNovoLink(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<ResultadoGerarNovoLink> {
  const atual = await buscarParaNovoLink(db, chamadoId, tenantId);
  if (!atual) return { ok: false, status: 404, erro: "Chamado não encontrado." };
  if (atual.status !== "aguardando") {
    return {
      ok: false,
      status: 409,
      erro: "Este chamado já foi enviado e não aceita novo link.",
    };
  }
  const token = gerarToken();
  const expiraEm = isoDaquiPorHoras(TOKEN_VALIDADE_HORAS);
  const tokenHash = await hashToken(token);
  await atualizarTokenDoChamado(db, chamadoId, tenantId, {
    tokenHash,
    tokenExpiraEm: expiraEm,
    atualizadoEm: agoraIso(),
  });
  return {
    ok: true,
    chamadoId,
    protocolo: atual.protocolo,
    token,
    tokenExpiraEm: expiraEm,
  };
}
