import {
  ErroAsaas,
  atualizarClienteAsaas,
  atualizarFormaPagamentoAsaas,
  cancelarAssinaturaAsaas,
  obterAssinaturaAsaas,
  obterPixQrCodeAsaas,
  criarAssinaturaAsaas,
  criarClienteAsaas,
  listarCobrancasDaAssinatura,
  type AsaasConfig,
  type CobrancaAsaas,
} from "../infra/asaas-client";
import { valorDoPlanoPorCodigo } from "./planos";
import {
  buscarConfiguracoes,
  contarEventosGatewayPorTenant,
  listarEventosGatewayPorTenant,
  type EventoGateway,
} from "../infra/config-repository";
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

export interface HistoricoPagamentos {
  tenant: {
    id: number;
    nome: string;
    plano: string;
    status: string;
    expiraEm: string | null;
    trialTerminaEm: string | null;
    gatewayAssinaturaId: string | null;
  };
  eventos: EventoGateway[];
  /** Cobranças reais do Asaas (null quando não foi possível consultar). */
  cobrancas: CobrancaAsaas[] | null;
  cobrancasErro: string | null;
}

/**
 * Histórico de um provedor na tela Cobrança: eventos do webhook gravados
 * localmente + cobranças da assinatura consultadas ao vivo no Asaas
 * (quando há gateway configurado). Sempre escopado ao tenant pedido.
 */
export async function historicoPagamentosDoTenant(
  db: D1Database,
  cfg: AsaasConfig | null,
  identidade: Identidade | null,
  tenantId: number,
): Promise<{ ok: true; historico: HistoricoPagamentos } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");

  const eventos = await listarEventosGatewayPorTenant(db, tenantId).catch(() => []);
  let cobrancas: CobrancaAsaas[] | null = null;
  let cobrancasErro: string | null = null;
  if (!tenant.gateway_assinatura_id) {
    cobrancasErro = "Provedor sem assinatura no gateway.";
  } else if (!cfg) {
    cobrancasErro = "Asaas não configurado (Admin → Integrações).";
  } else {
    try {
      cobrancas = await listarCobrancasDaAssinatura(cfg, tenant.gateway_assinatura_id);
    } catch (e) {
      cobrancasErro = e instanceof ErroAsaas ? e.message : "Falha ao consultar o Asaas.";
    }
  }

  return {
    ok: true,
    historico: {
      tenant: {
        id: tenant.id,
        nome: tenant.nome,
        plano: tenant.plano,
        status: tenant.assinatura_status,
        expiraEm: tenant.assinatura_expira_em,
        trialTerminaEm: tenant.trial_termina_em,
        gatewayAssinaturaId: tenant.gateway_assinatura_id,
      },
      eventos,
      cobrancas,
      cobrancasErro,
    },
  };
}

// ---- Assinatura self-service do provedor --------------------------------

/**
 * Valor mensal do plano: primeiro o catálogo (pelo código do plano do
 * tenant), depois o valor único legado (Admin → Integrações).
 */
export async function valorMensalDoPlano(
  db: D1Database,
  codigoPlano: string | null = null,
): Promise<number | null> {
  if (codigoPlano) {
    const doCatalogo = await valorDoPlanoPorCodigo(db, codigoPlano).catch(() => null);
    if (doCatalogo !== null) return doCatalogo;
  }
  const config = await buscarConfiguracoes(db, ["PLANO_VALOR_MENSAL"]);
  const valor = Number(config.PLANO_VALOR_MENSAL);
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

/**
 * O administrador do próprio provedor assina a mensalidade direto pelo
 * painel: cria cliente + assinatura no Asaas com o valor do plano
 * configurado pela plataforma e devolve o link da primeira cobrança.
 * O webhook mantém o status depois (mesmas regras do fluxo do /admin).
 */
export async function assinarProprioTenantNoAsaas(
  db: D1Database,
  cfg: AsaasConfig,
  identidade: Identidade | null,
  entrada: EntradaAssinaturaAsaas,
): Promise<
  { ok: true; gatewayAssinaturaId: string; linkPagamento: string | null } | Falha
> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só o administrador do provedor assina a cobrança.");
  }
  const tenant = await buscarTenantPorId(db, identidade.tenantId);
  if (!tenant) return falha(404, "Provedor não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  if (tenant.gateway_assinatura_id) {
    return falha(409, "Este provedor já tem assinatura no gateway.");
  }
  const valor = await valorMensalDoPlano(db, tenant.plano);
  if (valor === null) {
    return falha(400, "Valor do plano não configurado pela plataforma (Admin → Integrações).");
  }
  const corpo = entrada.corpo ?? {};
  const cpfCnpj = String(corpo.cpfCnpj ?? "").replace(/\D/g, "");
  if (cpfCnpj.length !== 11 && cpfCnpj.length !== 14) {
    return falha(400, "Informe CPF/CNPJ (11 ou 14 dígitos).");
  }
  const email = String(corpo.email ?? identidade.email ?? "").trim().toLowerCase().slice(0, 120);
  if (!email.includes("@")) return falha(400, "E-mail inválido.");
  const forma = String(corpo.formaPagamento ?? "UNDEFINED").trim().toUpperCase() as Forma;
  if (!FORMAS.includes(forma)) return falha(400, "Forma de pagamento inválida.");
  let vencimento = String(corpo.vencimento ?? "").trim();
  if (!vencimento) {
    vencimento = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || Number.isNaN(new Date(vencimento).getTime())) {
    return falha(400, "Vencimento inválido (use AAAA-MM-DD).");
  }
  try {
    const cliente = await criarClienteAsaas(cfg, {
      nome: tenant.nome,
      email,
      cpfCnpj,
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

export interface MinhaAssinatura {
  nome: string;
  plano: string;
  status: string;
  trialTerminaEm: string | null;
  expiraEm: string | null;
  gatewayAssinaturaId: string | null;
  valorMensal: number | null;
  eventos: EventoGateway[];
  eventosTotal: number;
  eventosLimite: number;
  cobrancas: CobrancaAsaas[] | null;
  cobrancasErro: string | null;
}

/** Tela "Minha assinatura" do painel do provedor (admin do próprio tenant). */
export async function minhaAssinaturaDoTenant(
  db: D1Database,
  cfg: AsaasConfig | null,
  identidade: Identidade | null,
  opcoes: { eventosLimite?: number | null } = {},
): Promise<{ ok: true; assinatura: MinhaAssinatura } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só o administrador do provedor vê a assinatura.");
  }
  const tenant = await buscarTenantPorId(db, identidade.tenantId);
  if (!tenant) return falha(404, "Provedor não encontrado.");
  const pedido = Number(opcoes.eventosLimite);
  const eventosLimite = Number.isInteger(pedido) ? Math.min(50, Math.max(10, pedido)) : 10;
  const [eventos, eventosTotal] = await Promise.all([
    listarEventosGatewayPorTenant(db, tenant.id, eventosLimite).catch(() => []),
    contarEventosGatewayPorTenant(db, tenant.id).catch(() => 0),
  ]);
  let cobrancas: CobrancaAsaas[] | null = null;
  let cobrancasErro: string | null = null;
  if (!tenant.gateway_assinatura_id) {
    cobrancasErro = "Sem assinatura no gateway ainda.";
  } else if (!cfg) {
    cobrancasErro = "Asaas não configurado pela plataforma.";
  } else {
    try {
      cobrancas = await listarCobrancasDaAssinatura(cfg, tenant.gateway_assinatura_id);
    } catch (e) {
      cobrancasErro = e instanceof ErroAsaas ? e.message : "Falha ao consultar o Asaas.";
    }
  }
  return {
    ok: true,
    assinatura: {
      nome: tenant.nome,
      plano: tenant.plano,
      status: tenant.assinatura_status,
      trialTerminaEm: tenant.trial_termina_em,
      expiraEm: tenant.assinatura_expira_em,
      gatewayAssinaturaId: tenant.gateway_assinatura_id,
      valorMensal: await valorMensalDoPlano(db, tenant.plano),
      eventos,
      eventosTotal,
      eventosLimite,
      cobrancas,
      cobrancasErro,
    },
  };
}

/**
 * Cancelamento pedido pelo próprio provedor: remove a assinatura no
 * Asaas e desvincula o gateway do tenant. O status/prazo pago continuam
 * valendo até o vencimento (o bloqueio só ocorre quando o período termina).
 */
export async function cancelarMinhaAssinatura(
  db: D1Database,
  cfg: AsaasConfig | null,
  identidade: Identidade | null,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só o administrador do provedor cancela a assinatura.");
  }
  const tenant = await buscarTenantPorId(db, identidade.tenantId);
  if (!tenant) return falha(404, "Provedor não encontrado.");
  if (!tenant.gateway_assinatura_id) return falha(409, "Não há assinatura no gateway para cancelar.");
  if (!cfg) return falha(503, "Asaas não configurado pela plataforma.");
  try {
    await cancelarAssinaturaAsaas(cfg, tenant.gateway_assinatura_id);
  } catch (e) {
    if (e instanceof ErroAsaas) return falha(502, e.message);
    return falha(502, "Falha ao falar com o Asaas.");
  }
  await db
    .prepare("UPDATE tenants SET gateway_assinatura_id = NULL, atualizado_em = ? WHERE id = ?")
    .bind(agoraIso(), tenant.id)
    .run();
  return { ok: true };
}

const FORMAS_COBRANCA = ["PIX", "BOLETO", "CREDIT_CARD", "UNDEFINED"] as const;

/**
 * Corrige os dados de cobrança da assinatura (e-mail, CPF/CNPJ e forma de
 * pagamento) direto no Asaas, pelo próprio administrador do provedor.
 */
export async function atualizarDadosDeCobranca(
  db: D1Database,
  cfg: AsaasConfig | null,
  identidade: Identidade | null,
  entrada: EntradaAssinaturaAsaas,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só o administrador do provedor altera os dados de cobrança.");
  }
  const tenant = await buscarTenantPorId(db, identidade.tenantId);
  if (!tenant) return falha(404, "Provedor não encontrado.");
  if (!tenant.gateway_assinatura_id) {
    return falha(409, "Não há assinatura no gateway para atualizar.");
  }
  if (!cfg) return falha(503, "Asaas não configurado pela plataforma.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo ?? {};

  const emailBruto = corpo.email === undefined ? undefined : String(corpo.email ?? "").trim().toLowerCase();
  if (emailBruto !== undefined && !emailBruto.includes("@")) {
    return falha(400, "E-mail inválido.");
  }
  const cpfBruto =
    corpo.cpfCnpj === undefined ? undefined : String(corpo.cpfCnpj ?? "").replace(/\D/g, "");
  if (cpfBruto !== undefined && cpfBruto.length !== 11 && cpfBruto.length !== 14) {
    return falha(400, "CPF/CNPJ inválido (11 ou 14 dígitos).");
  }
  const forma =
    corpo.formaPagamento === undefined || corpo.formaPagamento === ""
      ? undefined
      : (String(corpo.formaPagamento).trim().toUpperCase() as (typeof FORMAS_COBRANCA)[number]);
  if (forma !== undefined && !FORMAS_COBRANCA.includes(forma)) {
    return falha(400, "Forma de pagamento inválida.");
  }
  if (emailBruto === undefined && cpfBruto === undefined && forma === undefined) {
    return falha(400, "Informe e-mail, CPF/CNPJ ou forma de pagamento.");
  }

  try {
    if (forma !== undefined) {
      await atualizarFormaPagamentoAsaas(cfg, tenant.gateway_assinatura_id, forma);
    }
    if (emailBruto !== undefined || cpfBruto !== undefined) {
      const assinatura = await obterAssinaturaAsaas(cfg, tenant.gateway_assinatura_id);
      if (!assinatura.customer) return falha(502, "O Asaas não devolveu o cliente da assinatura.");
      await atualizarClienteAsaas(cfg, assinatura.customer, {
        ...(emailBruto !== undefined && emailBruto ? { email: emailBruto } : {}),
        ...(cpfBruto !== undefined && cpfBruto ? { cpfCnpj: cpfBruto } : {}),
      });
    }
  } catch (e) {
    if (e instanceof ErroAsaas) return falha(502, e.message);
    return falha(502, "Falha ao falar com o Asaas.");
  }
  return { ok: true };
}

/**
 * PIX (QR + copia-e-cola) de uma cobrança da própria assinatura: a
 * cobrança é validada contra a lista do gateway do tenant antes de
 * consultar (nada de id de outro provedor).
 */
export async function obterPixDaCobranca(
  db: D1Database,
  cfg: AsaasConfig | null,
  identidade: Identidade | null,
  cobrancaIdBruta: string,
): Promise<{ ok: true; payload: string; encodedImage: string | null; expirationDate: string | null } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só o administrador do provedor consulta o pagamento.");
  }
  const tenant = await buscarTenantPorId(db, identidade.tenantId);
  if (!tenant) return falha(404, "Provedor não encontrado.");
  if (!tenant.gateway_assinatura_id) return falha(409, "Sem assinatura no gateway.");
  if (!cfg) return falha(503, "Asaas não configurado pela plataforma.");
  const cobrancaId = String(cobrancaIdBruta ?? "").trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(cobrancaId)) return falha(400, "Cobrança inválida.");

  try {
    const cobrancas = await listarCobrancasDaAssinatura(cfg, tenant.gateway_assinatura_id);
    if (!cobrancas.some((c) => c.id === cobrancaId)) {
      return falha(404, "Cobrança não encontrada para este provedor.");
    }
    const pix = await obterPixQrCodeAsaas(cfg, cobrancaId);
    if (!pix.payload) {
      return falha(404, "Esta cobrança não tem PIX disponível (talvez já paga ou outro meio).");
    }
    return {
      ok: true,
      payload: pix.payload,
      encodedImage: pix.encodedImage ?? null,
      expirationDate: pix.expirationDate ?? null,
    };
  } catch (e) {
    if (e instanceof ErroAsaas) return falha(502, e.message);
    return falha(502, "Falha ao falar com o Asaas.");
  }
}
