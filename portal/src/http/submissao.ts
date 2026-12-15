import { buscarPorToken, buscarStatusPorToken } from "./atendimento";
import {
  LIMITES_PADRAO,
  type LimitesDiagnostico,
} from "../diagnostico";
import { notificarNovoChamado } from "../notificacao";
import { MAX_CORPO_ENVIO_BYTES } from "../config";
import type { Env } from "../env";
import { buscarTenantPorId } from "../infra/tenant-repository";
import { confirmarResolucao as confirmarResolucaoApp } from "../application/confirmacao";
import {
  adicionarMensagemCliente as adicionarMensagemClienteApp,
  filtrarEventosDoCliente,
  resumoEvento,
} from "../application/timeline";
import { listarEventos } from "../infra/chamado-write-repository";
import { erro, json } from "../util";
import { enviarSubmissao as enviarSubmissaoApp } from "../application/enviar-submissao";

export async function contextoPublico(
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");
  let medicaoUrl: string | null = null;
  const tenant = await buscarTenantPorId(env.DB, chamado.tenantId).catch(() => null);
  const configurada = tenant?.medicao_url?.trim() || env.MEDICAO_URL;
  if (configurada) {
    try {
      const u = new URL(configurada);
      if (u.protocol === "http:" || u.protocol === "https:") medicaoUrl = u.origin;
    } catch {
      medicaoUrl = null;
    }
  }
  return json({
    protocolo: chamado.protocolo,
    tecnologia: chamado.tecnologia,
    status: chamado.status,
    medicaoUrl,
  });
}

/**
 * Acompanhamento do cliente (somente leitura pelo token): status atual,
 * datas de envio/fechamento e o diagnóstico já mostrado na tela de sucesso.
 */
export async function statusPublico(
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarStatusPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");

  const sub = await env.DB.prepare(
    "SELECT diagnostico_json, criado_em FROM submissoes WHERE chamado_id = ? AND tenant_id = ?",
  )
    .bind(chamado.id, chamado.tenantId)
    .first<{ diagnostico_json: string | null; criado_em: string }>();
  const fec = await env.DB.prepare(
    "SELECT fechado_em FROM fechamentos WHERE chamado_id = ? AND tenant_id = ?",
  )
    .bind(chamado.id, chamado.tenantId)
    .first<{ fechado_em: string }>();

  let diagnostico: unknown = null;
  if (sub?.diagnostico_json) {
    try {
      diagnostico = JSON.parse(sub.diagnostico_json) as unknown;
    } catch {
      diagnostico = null;
    }
  }

  return json({
    protocolo: chamado.protocolo,
    status: chamado.status,
    criadoEm: chamado.criadoEm,
    atualizadoEm: chamado.atualizadoEm,
    enviadoEm: sub?.criado_em ?? null,
    fechadoEm: fec?.fechado_em ?? null,
    diagnostico,
    confirmacaoSolicitadaEm: chamado.confirmacaoSolicitadaEm,
    confirmacaoResolvido: chamado.confirmacaoResolvido,
    confirmacaoEm: chamado.confirmacaoEm,
    confirmacaoComentario: chamado.confirmacaoComentario,
    confirmacaoExpiraEm: chamado.confirmacaoExpiraEm,
    confirmacaoNota: chamado.confirmacaoNota,
    timeline: filtrarEventosDoCliente(
      (await listarEventos(env.DB, chamado.id, chamado.tenantId)).map(resumoEvento),
    ),
    podeConfirmar:
      chamado.status === "enviado" &&
      chamado.confirmacaoSolicitadaEm !== null &&
      chamado.confirmacaoResolvido === null,
  });
}

/** Limites das regras a partir de env (%), com fallback aos padrões do piloto. */
function fracaoEnv(valor: string | undefined, padrao: number): number {
  const n = Number.parseFloat(valor ?? "");
  return Number.isFinite(n) && n >= 1 && n <= 99 ? n / 100 : padrao;
}

export function lerLimites(env: Env): LimitesDiagnostico {
  return {
    caboMinimoFracaoPlano: fracaoEnv(env.LIMITE_CABO_PCT, LIMITES_PADRAO.caboMinimoFracaoPlano),
    wifiLadoMinimoFracaoCabo: fracaoEnv(env.LIMITE_WIFI_LADO_PCT, LIMITES_PADRAO.wifiLadoMinimoFracaoCabo),
    wifiComodoMinimoFracaoWifiLado: fracaoEnv(
      env.LIMITE_WIFI_COMODO_PCT,
      LIMITES_PADRAO.wifiComodoMinimoFracaoWifiLado,
    ),
  };
}

export async function enviarSubmissao(
  request: Request,
  env: Env,
  token: string,
  ctx?: ExecutionContext,
): Promise<Response> {
  const chamado = await buscarPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");

  const tamanhoCorpo = Number(request.headers.get("content-length") || 0);
  if (tamanhoCorpo > MAX_CORPO_ENVIO_BYTES) {
    return erro(413, "Envio muito grande.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return erro(400, "Envio inválido.");
  }

  const r = await enviarSubmissaoApp(
    {
      db: env.DB,
      photos: env.PHOTOS,
      limites: lerLimites(env),
      whatsappNumber:
        (await buscarTenantPorId(env.DB, chamado.tenantId).catch(() => null))
          ?.whatsapp_number ?? env.WHATSAPP_NUMBER,
      notificar: (aviso) => notificarNovoChamado(env, ctx, aviso),
    },
    { chamado, form },
  );
  if (!r.ok) return erro(r.status, r.erro);

  return json(
    {
      protocolo: r.protocolo,
      status: r.status,
      criadoEm: r.criadoEm,
      diagnostico: r.diagnostico,
      resumoTexto: r.resumoTexto,
      whatsappUrl: r.whatsappUrl,
    },
    201,
  );
}

/** POST /api/public/<token>/confirmar — resposta do cliente à confirmação de resolução. */
export async function confirmarResolucaoPublica(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarStatusPorToken(env, token);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await confirmarResolucaoApp(env.DB, chamado, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true, resolvido: r.resolvido });
}

/** POST /api/public/<token>/mensagens — mensagem do cliente na linha do tempo. */
export async function adicionarMensagemClientePublica(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarStatusPorToken(env, token);
  let corpo: Record<string, unknown> | undefined;
  let corpoValido = true;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    corpoValido = false;
  }
  const r = await adicionarMensagemClienteApp(env.DB, chamado, { corpoValido, corpo });
  if (!r.ok) return erro(r.status, r.erro);
  return json({ ok: true, evento: r.evento }, 201);
}
