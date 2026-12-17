import type { Env } from "../env";

/**
 * Cliente mínimo da API do Asaas (v3), usado só pelo adaptador de cobrança.
 * Configuração por ambiente: ASAAS_API_KEY (secret, vazio = desligado) e
 * ASAAS_API_URL (padrão produção; sandbox em
 * https://api-sandbox.asaas.com/v3). `fetchImpl` permite testes sem rede.
 */

export interface AsaasConfig {
  apiKey: string;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export function configAsaasDoEnv(env: Env): AsaasConfig | null {
  const apiKey = env.ASAAS_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = (env.ASAAS_API_URL?.trim() || "https://api.asaas.com/v3").replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

export class ErroAsaas extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroAsaas";
  }
}

async function requisicao<T>(
  cfg: AsaasConfig,
  metodo: "GET" | "POST",
  caminho: string,
  corpo?: unknown,
): Promise<T> {
  const fetchFn = cfg.fetchImpl ?? fetch;
  const resp = await fetchFn(`${cfg.baseUrl}${caminho}`, {
    method: metodo,
    headers: {
      access_token: cfg.apiKey,
      "content-type": "application/json",
      "user-agent": "NetLens-Portal",
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await resp.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = null;
  }
  if (!resp.ok) {
    const erros = (dados as { errors?: Array<{ description?: string }> } | null)?.errors;
    const descricao = erros?.[0]?.description ?? `HTTP ${resp.status}`;
    throw new ErroAsaas(resp.status, `Asaas: ${descricao}`);
  }
  return dados as T;
}

export async function criarClienteAsaas(
  cfg: AsaasConfig,
  dados: { nome: string; email: string; externalReference: string },
): Promise<{ id: string }> {
  return requisicao<{ id: string }>(cfg, "POST", "/customers", {
    name: dados.nome,
    email: dados.email,
    externalReference: dados.externalReference,
  });
}

export async function criarAssinaturaAsaas(
  cfg: AsaasConfig,
  dados: {
    customer: string;
    valor: number;
    /** Primeiro vencimento, "YYYY-MM-DD". */
    vencimento: string;
    formaPagamento: "PIX" | "BOLETO" | "CREDIT_CARD" | "UNDEFINED";
    descricao: string;
    externalReference: string;
  },
): Promise<{ id: string }> {
  return requisicao<{ id: string }>(cfg, "POST", "/subscriptions", {
    customer: dados.customer,
    billingType: dados.formaPagamento,
    value: dados.valor,
    nextDueDate: dados.vencimento,
    cycle: "MONTHLY",
    description: dados.descricao,
    externalReference: dados.externalReference,
  });
}

export async function consultarAssinaturaAsaas(
  cfg: AsaasConfig,
  id: string,
): Promise<{ id: string; status: string }> {
  return requisicao<{ id: string; status: string }>(
    cfg,
    "GET",
    `/subscriptions/${encodeURIComponent(id)}`,
  );
}

export interface CobrancaAsaas {
  id: string;
  status: string;
  dueDate: string;
  paymentDate?: string | null;
  invoiceUrl?: string | null;
}

/** Cobranças geradas por uma assinatura (mais recentes primeiro no Asaas). */
export async function listarCobrancasDaAssinatura(
  cfg: AsaasConfig,
  subscriptionId: string,
): Promise<CobrancaAsaas[]> {
  const r = await requisicao<{ data?: CobrancaAsaas[] }>(
    cfg,
    "GET",
    `/payments?subscription=${encodeURIComponent(subscriptionId)}`,
  );
  return r.data ?? [];
}
