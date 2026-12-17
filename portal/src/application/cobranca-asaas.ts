import {
  ErroAsaas,
  criarAssinaturaAsaas,
  criarClienteAsaas,
  listarCobrancasDaAssinatura,
  type AsaasConfig,
} from "../infra/asaas-client";
import {
  atualizarGatewayAssinatura,
  buscarTenantPorId,
} from "../infra/tenant-repository";
import type { Identidade } from "./identidade";
import { negarSeNaoAdminDaPlataforma } from "./tenants";
import { agoraIso } from "../util";

/**
 * Caso de uso: criar a assinatura do tenant no Asaas (admin da
 * plataforma) e devolver o link de pagamento da primeira cobrança.
 * O webhook (http/assinatura-asaas.ts) mantém o status depois; aqui só
 * vinculamos o gateway ao tenant.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

const FORMAS = ["PIX", "BOLETO", "CREDIT_CARD", "UNDEFINED"] as const;
type Forma = (typeof FORMAS)[number];

export interface EntradaAssinaturaAsaas {
  corpoValido: boolean;
  corpo?: Record<string, unknown>;
}

export async function assinarTenantNoAsaas(
  db: D1Database,
  cfg: AsaasConfig,
  identidade: Identidade | null,
  tenantId: number,
  entrada: EntradaAssinaturaAsaas,
): Promise<
  { ok: true; gatewayAssinaturaId: string; linkPagamento: string | null } | Falha
> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo ?? {};

  const valor = Number(corpo.valor);
  if (!Number.isFinite(valor) || valor <= 0 || valor > 100_000) {
    return falha(400, "Valor mensal inválido.");
  }
  const vencimento = String(corpo.vencimento ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || Number.isNaN(new Date(vencimento).getTime())) {
    return falha(400, "Vencimento inválido (use AAAA-MM-DD).");
  }
  const forma = String(corpo.formaPagamento ?? "UNDEFINED").trim().toUpperCase() as Forma;
  if (!FORMAS.includes(forma)) {
    return falha(400, "Forma de pagamento inválida.");
  }
  const email = String(corpo.email ?? "").trim().toLowerCase().slice(0, 120);
  if (!email || !email.includes("@")) {
    return falha(400, "Informe o e-mail do cliente no Asaas.");
  }
  const cpfCnpj = String(corpo.cpfCnpj ?? "").replace(/\D/g, "");
  if (cpfCnpj && cpfCnpj.length !== 11 && cpfCnpj.length !== 14) {
    return falha(400, "CPF/CNPJ inválido (11 ou 14 dígitos).");
  }
  if (tenant.gateway_assinatura_id) {
    return falha(409, "Este provedor já tem assinatura no gateway.");
  }

  try {
    const cliente = await criarClienteAsaas(cfg, {
      nome: tenant.nome,
      email,
      cpfCnpj: cpfCnpj || null,
      externalReference: `tenant:${tenant.id}`,
    });
    const assinatura = await criarAssinaturaAsaas(cfg, {
      customer: cliente.id,
      valor,
      vencimento,
      formaPagamento: forma,
      descricao: `NetLens ${tenant.nome}`,
      externalReference: `tenant:${tenant.id}`,
    });
    await atualizarGatewayAssinatura(db, tenant.id, assinatura.id, agoraIso());
    const cobrancas = await listarCobrancasDaAssinatura(cfg, assinatura.id);
    const link =
      (cobrancas.find((c) => c.status === "PENDING") ?? cobrancas[0])?.invoiceUrl ?? null;
    return { ok: true, gatewayAssinaturaId: assinatura.id, linkPagamento: link };
  } catch (e) {
    if (e instanceof ErroAsaas) return falha(502, e.message);
    return falha(502, "Falha ao falar com o Asaas.");
  }
}
