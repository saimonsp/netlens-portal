import { buscarPorToken } from "./atendimento";
import type { Env } from "../env";
import { buscarTenantPorId } from "../infra/tenant-repository";
import { erro, json } from "../util";

/** Maior resposta de download aceita por requisição de medição (bytes). */
export const MAX_DOWNLOAD_BYTES = 25_000_000;
/** Maior corpo aceito por requisição de upload de medição (bytes). */
export const MAX_UPLOAD_BYTES = 26_000_000;

const HEADERS_MEDICAO: Record<string, string> = {
  "cache-control": "no-store",
  "timing-allow-origin": "*",
};

/**
 * GET /__down?bytes=N — devolve N bytes (zeros) em streaming.
 * É o alvo dos testes de download/latência, na mesma origem do portal
 * (borda Cloudflare mais próxima do cliente), não em speed.cloudflare.com.
 */
export function responderDownload(request: Request): Response {
  const bruto = new URL(request.url).searchParams.get("bytes");
  const bytes = bruto === null ? NaN : Number(bruto);
  if (!Number.isInteger(bytes) || bytes < 0 || bytes > MAX_DOWNLOAD_BYTES) {
    return erro(400, "Parâmetro bytes inválido.");
  }

  const bloco = new Uint8Array(64 * 1024);
  for (let i = 0; i < bloco.length; i++) bloco[i] = i % 251;

  const corpo = new ReadableStream<Uint8Array>({
    start(controller) {
      let enviados = 0;
      while (enviados < bytes) {
        const pedaco = Math.min(bloco.length, bytes - enviados);
        controller.enqueue(bloco.subarray(0, pedaco));
        enviados += pedaco;
      }
      controller.close();
    },
  });

  return new Response(corpo, {
    headers: {
      ...HEADERS_MEDICAO,
      "content-type": "application/octet-stream",
      "content-length": String(bytes),
    },
  });
}

/**
 * POST /__up — consome o corpo (descartando) para cronometrar o upload.
 */
export async function responderUpload(request: Request): Promise<Response> {
  if (!request.body) return erro(400, "Corpo ausente.");
  const leitor = request.body.getReader();
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_UPLOAD_BYTES) {
      await leitor.cancel().catch(() => undefined);
      return erro(413, "Upload de medição muito grande.");
    }
  }
  return json({ ok: true, bytesRecebidos: total });
}

export interface VerificacaoRede {
  asnOrigem: number | null;
  asnProvedor: number | null;
  /** true = mesma rede; false = fora da rede; null = não foi possível comparar. */
  mesmaRede: boolean | null;
  comparacao: "ok" | "nao_medida";
}

/**
 * Compara o ASN de origem da requisição (request.cf.asn) com o ASN
 * configurado do provedor. Nunca expõe IP: só o número do ASN.
 * Localmente (wrangler dev) cf.asn não existe -> "nao_medida".
 */
export function verificarRede(
  request: Request,
  asnProvedorConfig: string | undefined,
): VerificacaoRede {
  const cf = (request as unknown as { cf?: { asn?: number } }).cf;
  const asnOrigem =
    typeof cf?.asn === "number" && Number.isFinite(cf.asn) ? cf.asn : null;
  // Aceita vários ASNs separados por vírgula (provedor com ASN de
  // parceiro/upstream): basta um deles bater para estar "na rede".
  const asnsProvedor = (asnProvedorConfig ?? "")
    .split(",")
    .map((trecho) => Number.parseInt(trecho.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  const asnProvedor = asnsProvedor[0] ?? null;

  if (asnOrigem === null || asnsProvedor.length === 0) {
    return { asnOrigem, asnProvedor, mesmaRede: null, comparacao: "nao_medida" };
  }
  return {
    asnOrigem,
    asnProvedor,
    mesmaRede: asnsProvedor.includes(asnOrigem),
    comparacao: "ok",
  };
}

export async function contextoRede(
  request: Request,
  env: Env,
  token: string,
): Promise<Response> {
  const chamado = await buscarPorToken(env, token);
  if (!chamado) return erro(404, "Link inválido ou expirado.");
  const tenant = await buscarTenantPorId(env.DB, chamado.tenantId).catch(() => null);
  const asnConfig = tenant?.asn?.trim() ? tenant.asn : env.PROVIDER_ASN;
  return json(verificarRede(request, asnConfig));
}
