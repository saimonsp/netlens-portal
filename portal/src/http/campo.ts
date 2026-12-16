import {
  buscarContratosCampo,
  contextoDoContrato,
  decidirRegistroDeCampo,
  listarPendentesDeCampo,
  obterFotoCampo,
  receberFotoCampo,
  registrarCampo as registrarCampoApp,
} from "../application/campo";
import type { Env } from "../env";
import { erro, json } from "../util";
import { emitirEventoTenant } from "../notificacao";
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
  await emitirEventoTenant(env, {
    tenantId: identidade?.tenantId ?? 1,
    tipo: "registro_campo_decidido",
    dados: { registroId: r.id, status: r.status, decisao },
  }).catch(() => undefined);
  return json({ id: r.id, status: r.status });
}

/** GET /atendimento/api/campo/contexto?contrato= — chamados, visitas e última coleta do contrato. */
export async function contextoContrato(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const url = new URL(request.url);
  const r = await contextoDoContrato(env.DB, identidade, url.searchParams.get("contrato") ?? "");
  if (!r.ok) return erro(r.status, r.erro);
  return json({ contexto: r.contexto });
}

/** GET /atendimento/api/campo/contratos?busca= — autocomplete de contratos conhecidos. */
export async function listarContratosCampo(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const url = new URL(request.url);
  const r = await buscarContratosCampo(env.DB, identidade, url.searchParams.get("busca") ?? "");
  if (!r.ok) return erro(r.status, r.erro);
  return json({ contratos: r.contratos });
}

/** POST /api/campo/fotos — foto do equipamento de um registro já sincronizado. */
export async function receberFoto(request: Request, env: Env): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return erro(400, "Envie a foto como formulário (clientUuid + arquivo).");
  }
  const clientUuid = String(form.get("clientUuid") ?? "");
  const arquivo = form.get("foto") as unknown as File | null;
  if (!arquivo || typeof arquivo.arrayBuffer !== "function") {
    return erro(400, "Arquivo de foto ausente.");
  }
  const bytes = await arquivo.arrayBuffer().catch(() => new ArrayBuffer(0));
  const r = await receberFotoCampo(env.DB, env.PHOTOS, identidade, { clientUuid, bytes });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true, chave: r.chave }, 201);
}

/** GET /atendimento/api/campo/:id/foto — imagem para conferência na aprovação. */
export async function fotoDoRegistro(
  request: Request,
  env: Env,
  registroId: number,
): Promise<Response> {
  const identidade = await identidadeAtendente(request, env);
  const r = await obterFotoCampo(env.DB, env.PHOTOS, identidade, registroId);
  if (!r.ok) return erro(r.status, r.erro);
  return new Response(r.bytes, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, max-age=60",
      "x-content-type-options": "nosniff",
    },
  });
}
