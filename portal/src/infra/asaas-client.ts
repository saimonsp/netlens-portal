import type { Env } from "../env";
import { buscarConfiguracoes } from "./config-repository";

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

/** Chaves do Asaas que o painel /admin pode salvar no banco. */
export const CHAVES_ASAAS = ["ASAAS_API_KEY", "ASAAS_API_URL", "ASAAS_WEBHOOK_TOKEN"] as const;

/** Configuração salva pelo painel (tolerante se a tabela ainda não existir). */
export async function carregarConfigAsaas(db: D1Database): Promise<Record<string, string>> {
  try {
    return await buscarConfiguracoes(db, [...CHAVES_ASAAS]);
  } catch {
    return {};
  }
}

/** Config efetiva do cliente Asaas: painel (/admin) tem precedência sobre o env. */
export async function resolverConfigAsaas(env: Env): Promise<AsaasConfig | null> {
  const c = await carregarConfigAsaas(env.DB);
  const apiKey = (c.ASAAS_API_KEY || env.ASAAS_API_KEY || "").trim();
  if (!apiKey) return null;
  const baseUrl = (c.ASAAS_API_URL || env.ASAAS_API_URL || "https://api.asaas.com/v3")
    .trim()
    .replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

/** Token do webhook do Asaas: painel (/admin) tem precedência sobre o env. */
export async function resolverTokenWebhookAsaas(env: Env): Promise<string> {
  const c = await carregarConfigAsaas(env.DB);
  return (c.ASAAS_WEBHOOK_TOKEN || env.ASAAS_WEBHOOK_TOKEN || "").trim();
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
  metodo: "GET" | "POST" | "PUT" | "DELETE",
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
  dados: { nome: string; email: string; cpfCnpj?: string | null; externalReference: string },
): Promise<{ id: string }> {
  return requisicao<{ id: string }>(cfg, "POST", "/customers", {
    name: dados.nome,
    email: dados.email,
    ...(dados.cpfCnpj ? { cpfCnpj: dados.cpfCnpj } : {}),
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

/** Chamada leve só para validar credenciais/URL (tela de Integrações). */
export async function testarConexaoAsaas(cfg: AsaasConfig): Promise<void> {
  await requisicao(cfg, "GET", "/customers?limit=1");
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
  value?: number;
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

/** Remove a assinatura no Asaas (o provedor pediu o cancelamento). */
export async function cancelarAssinaturaAsaas(cfg: AsaasConfig, id: string): Promise<void> {
  await requisicao<unknown>(cfg, "DELETE", `/subscriptions/${encodeURIComponent(id)}`);
}

export interface AssinaturaDetalheAsaas {
  id: string;
  status: string;
  customer?: string;
  billingType?: string;
  value?: number;
  nextDueDate?: string;
}

/** Assinatura com o cliente vinculado (para atualizar dados de cobrança). */
export async function obterAssinaturaAsaas(
  cfg: AsaasConfig,
  id: string,
): Promise<AssinaturaDetalheAsaas> {
  return requisicao<AssinaturaDetalheAsaas>(
    cfg,
    "GET",
    `/subscriptions/${encodeURIComponent(id)}`,
  );
}

/** Troca a forma de pagamento da assinatura (PIX, BOLETO, CREDIT_CARD...). */
export async function atualizarFormaPagamentoAsaas(
  cfg: AsaasConfig,
  id: string,
  billingType: string,
): Promise<void> {
  await requisicao<unknown>(cfg, "PUT", `/subscriptions/${encodeURIComponent(id)}`, {
    billingType,
  });
}

/** Atualiza os dados do cliente no Asaas (e-mail e/ou CPF/CNPJ). */
export async function atualizarClienteAsaas(
  cfg: AsaasConfig,
  customerId: string,
  dados: { email?: string; cpfCnpj?: string },
): Promise<void> {
  await requisicao<unknown>(cfg, "PUT", `/customers/${encodeURIComponent(customerId)}`, dados);
}

export interface PixQrCodeAsaas {
  encodedImage?: string;
  payload?: string;
  expirationDate?: string;
}

/** QR code + copia-e-cola PIX de uma cobrança (2ª via no painel). */
export async function obterPixQrCodeAsaas(
  cfg: AsaasConfig,
  cobrancaId: string,
): Promise<PixQrCodeAsaas> {
  return requisicao<PixQrCodeAsaas>(
    cfg,
    "GET",
    `/payments/${encodeURIComponent(cobrancaId)}/pixQrCode`,
  );
}
