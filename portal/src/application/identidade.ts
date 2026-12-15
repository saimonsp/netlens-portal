import {
  buscarIdentidadePorEmailAtivo,
  buscarIdentidadePorSessao,
  registrarAcessoSessao,
} from "../infra/usuario-repository";
import { resolverTenantPadraoId } from "../infra/tenant-repository";
import { agoraIso, hashToken } from "../util";

/**
 * Resolução da identidade de quem chama (Fase C4):
 * sessão válida > DEV_MODE (local) > header do Access com e-mail
 * cadastrado e ativo (fail-closed). O handler HTTP só extrai cookie e
 * header; estes entram como dados, sem Request.
 */

export interface Identidade {
  usuarioId: number | null;
  email: string;
  nome: string;
  papel: "admin" | "atendente";
  tenantId: number;
  funcao: string;
  grupoId: number | null;
  viaApiToken?: boolean;
  escoposApi?: string[];
}

export interface EntradaIdentidade {
  tokenSessao: string | null;
  devMode: boolean;
  emailAccess: string | null;
}

export async function resolverIdentidade(
  db: D1Database,
  entrada: EntradaIdentidade,
): Promise<Identidade | null> {
  if (entrada.tokenSessao) {
    try {
      const hash = await hashToken(entrada.tokenSessao);
      const row = await buscarIdentidadePorSessao(db, hash, agoraIso());
      if (row) {
        await registrarAcessoSessao(db, hash, agoraIso()).catch(() => undefined);
        return {
          usuarioId: row.id,
          email: row.email,
          nome: row.nome,
          papel: row.papel === "admin" ? "admin" : "atendente",
          tenantId: row.tenant_id ?? 1,
          funcao: row.funcao ?? "",
          grupoId: row.grupo_id ?? null,
        };
      }
    } catch {
      // sem banco/sessão inválida: cai para os próximos fatores
    }
  }

  if (entrada.devMode) {
    return {
      usuarioId: null,
      email: "dev@localhost",
      nome: "Dev local",
      papel: "admin",
      tenantId: await resolverTenantPadraoId(db),
      funcao: "",
      grupoId: null,
    };
  }

  const emailAccess = entrada.emailAccess?.trim().toLowerCase();
  if (emailAccess) {
    try {
      const row = await buscarIdentidadePorEmailAtivo(db, emailAccess);
      if (row) {
        return {
          usuarioId: row.id,
          email: row.email,
          nome: row.nome,
          papel: row.papel === "admin" ? "admin" : "atendente",
          tenantId: row.tenant_id ?? 1,
          funcao: row.funcao ?? "",
          grupoId: row.grupo_id ?? null,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}
