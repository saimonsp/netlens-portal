import type { Identidade } from "../application/identidade";
import type { Env } from "../env";
import { buscarApiTokenPorHash, tocarUsoApiToken } from "../infra/token-repository";
import { hashToken } from "../util";

/**
 * Autenticação por token de API (Bearer) para integrações ERP/CRM:
 * o token resolve o tenant e os escopos; a identidade sintetizada tem
 * papel de atendente e telemetria de uso registrada (best-effort).
 */
export async function identidadePorTokenApi(
  request: Request,
  env: Env,
): Promise<Identidade | null> {
  const cabecalho = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(cabecalho.trim());
  const bruto = m?.[1]?.trim() ?? "";
  if (!bruto || bruto.length > 300) return null;
  let row;
  try {
    row = await buscarApiTokenPorHash(env.DB, await hashToken(bruto));
  } catch {
    return null;
  }
  if (!row) return null;
  await tocarUsoApiToken(env.DB, row.id, new Date().toISOString()).catch(() => undefined);
  let escopos: string[] = [];
  try {
    const parsed = JSON.parse(row.escopos) as unknown;
    if (Array.isArray(parsed)) escopos = parsed.filter((s): s is string => typeof s === "string");
  } catch {
    escopos = [];
  }
  return {
    usuarioId: null,
    email: `integracao:${row.nome}`,
    nome: row.nome,
    papel: "atendente",
    tenantId: row.tenant_id,
    funcao: "",
    grupoId: null,
    viaApiToken: true,
    escoposApi: escopos,
  };
}
