import type { Env } from "../env";
import {
  buscarContagemLimite,
  salvarContagemLimite,
} from "../infra/limite-repository";
import { json } from "../util";

/**
 * Rate-limit dos endpoints públicos (sem sessão): link do cliente,
 * portal do contrato e webhook de assinaturas. Janela fixa por IP+rota,
 * contada no D1. O rate-limit de login continua no fluxo de sessão.
 */

interface LimiteRota {
  max: number;
  janelaSeg: number;
}

const ROTAS: { prefixo: string; nome: string; limite: LimiteRota }[] = [
  { prefixo: "/api/public/", nome: "publico", limite: { max: 60, janelaSeg: 60 } },
  { prefixo: "/api/portal/", nome: "portal", limite: { max: 60, janelaSeg: 60 } },
  {
    prefixo: "/api/assinaturas/webhook",
    nome: "webhook-assinatura",
    limite: { max: 300, janelaSeg: 60 },
  },
];

export async function limitarRotaPublica(
  request: Request,
  env: Env,
  agora: Date = new Date(),
): Promise<Response | null> {
  const caminho = new URL(request.url).pathname;
  const rota = ROTAS.find((r) => caminho === r.prefixo || caminho.startsWith(r.prefixo));
  if (!rota) return null;

  const ip = request.headers.get("cf-connecting-ip")?.trim() || "desconhecido";
  const chave = `${rota.nome}:${ip}`;
  const agoraIso = agora.toISOString();
  const corte = new Date(agora.getTime() - rota.limite.janelaSeg * 1000).toISOString();

  const atual = await buscarContagemLimite(env.DB, chave);
  const naJanela = atual !== null && atual.janelaInicio >= corte;
  const contagem = naJanela ? atual.contagem + 1 : 1;
  const janelaInicio = naJanela ? atual.janelaInicio : agoraIso;
  await salvarContagemLimite(env.DB, chave, contagem, janelaInicio, agoraIso);

  if (contagem <= rota.limite.max) return null;
  const resp = json(
    { erro: "Muitas requisições em pouco tempo. Aguarde um instante e tente de novo." },
    429,
  );
  resp.headers.set("retry-after", String(rota.limite.janelaSeg));
  return resp;
}
