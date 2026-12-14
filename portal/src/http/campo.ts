import {
  decidirRegistroDeCampo,
  listarPendentesDeCampo,
  registrarCampo as registrarCampoApp,
} from "../application/campo";
import type { Env } from "../env";
import { erro, json } from "../util";
import { identidadeAtendente } from "./auth";

/** POST /api/campo/registros — sincronização do registro coletado offline. */
export async function registrarCampo(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await registrarCampoApp(env.DB, identidade, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json(
    { id: r.registro.id, status: r.registro.status, duplicado: r.duplicado },
    r.duplicado ? 200 : 201,
  );
}

/** GET /atendimento/api/campo/pendentes — fila de aprovação do atendente. */
export async function listarPendentes(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await listarPendentesDeCampo(env.DB, identidade);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ registros: r.registros });
}

/** POST /atendimento/api/campo/:id/aprovar|rejeitar */
export async function decidirCampo(
  request: Request,
  env: Env,
  id: number,
  decisao: "aprovar" | "rejeitar",
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await decidirRegistroDeCampo(env.DB, identidade, id, decisao);
  if (!r.ok) return erro(r.status, r.erro);
  return json({ id: r.id, status: r.status });
}
