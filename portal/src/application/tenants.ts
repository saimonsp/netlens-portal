import {
  criarTenant as criarTenantRepo,
  listarTenantsAtivos,
  resolverTenantPadraoId,
  type TenantRow,
} from "../infra/tenant-repository";
import { inserirUsuario } from "../infra/usuario-repository";
import { agoraIso, hashSenha } from "../util";
import { semearRegrasPadrao } from "./automacoes";
import type { Identidade } from "./identidade";
import { lerNome, lerTextoOpcional, normalizarEmail } from "./validacao";

/**
 * Administração de tenants (Fase D5, MVP de plataforma): apenas um
 * administrador DO TENANT PADRÃO cria/lista provedores. Sem slug: o
 * acesso de cada provedor é pelo e-mail dos seus usuários (login resolve
 * o tenant pelo e-mail) e pelo token dos seus chamados.
 */

export interface TenantPublico {
  id: number;
  nome: string;
  slug: string | null;
  asn: string;
  whatsappNumber: string | null;
  webhookUrl: string | null;
  medicaoUrl: string | null;
  accessAtivo: boolean;
  googlePermitirCadastro: boolean;
  ativo: boolean;
  criadoEm: string;
  assinaturaStatus: string;
  trialTerminaEm: string | null;
  assinaturaExpiraEm: string | null;
}

export interface PrimeiroAdminResumo {
  id: number;
  nome: string;
  email: string;
  papel: "admin";
}

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

function resumoTenant(t: TenantRow): TenantPublico {
  return {
    id: t.id,
    nome: t.nome,
    slug: t.slug,
    asn: t.asn,
    whatsappNumber: t.whatsapp_number,
    webhookUrl: t.webhook_url,
    medicaoUrl: t.medicao_url,
    accessAtivo: t.access_ativo === 1,
    googlePermitirCadastro: t.google_permitir_cadastro === 1,
    ativo: t.ativo === 1,
    criadoEm: t.criado_em,
    assinaturaStatus: t.assinatura_status,
    trialTerminaEm: t.trial_termina_em,
    assinaturaExpiraEm: t.assinatura_expira_em,
  };
}

async function negarSeNaoAdminDaPlataforma(
  db: D1Database,
  identidade: Identidade | null,
): Promise<Falha | null> {
  if (!identidade) return falha(401, "Não autenticado.");
  const padraoId = await resolverTenantPadraoId(db);
  if (identidade.papel !== "admin" || identidade.tenantId !== padraoId) {
    return falha(403, "Só administradores do tenant principal podem gerenciar tenants.");
  }
  return null;
}

export async function listarTenants(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; tenants: TenantPublico[] } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenants = await listarTenantsAtivos(db);
  return { ok: true, tenants: tenants.map(resumoTenant) };
}

function urlOpcionalHttp(valor: unknown): string | null | undefined {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string") return undefined;
  try {
    const u = new URL(valor.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? valor.trim() : undefined;
  } catch {
    return undefined;
  }
}

function asnValido(valor: unknown): string | undefined {
  if (valor === undefined || valor === null || valor === "") return "0";
  if (typeof valor !== "string" && typeof valor !== "number") return undefined;
  const texto = String(valor).trim();
  const partes = texto.split(",").map((trecho) => trecho.trim());
  const ok = partes.every((p) => /^\d+$/.test(p));
  return ok ? texto : undefined;
}

export async function criarTenant(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; tenant: TenantPublico; primeiroAdmin: PrimeiroAdminResumo } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const nome = lerNome(corpo.nome);
  if (!nome) return falha(400, "Informe o nome do provedor (até 80 caracteres).");
  const asn = asnValido(corpo.asn);
  if (asn === undefined) return falha(400, "ASN inválido.");

  let whatsappNumber: string | null = null;
  if (corpo.whatsappNumber !== undefined && corpo.whatsappNumber !== null && corpo.whatsappNumber !== "") {
    const digitos = String(corpo.whatsappNumber).replace(/\D/g, "");
    if (digitos.length < 10 || digitos.length > 15) {
      return falha(400, "WhatsApp inválido (DDI + DDD + número).");
    }
    whatsappNumber = digitos;
  }
  const webhookUrl = urlOpcionalHttp(corpo.webhookUrl);
  if (webhookUrl === undefined) return falha(400, "webhookUrl inválida.");
  const medicaoUrl = urlOpcionalHttp(corpo.medicaoUrl);
  if (medicaoUrl === undefined) return falha(400, "medicaoUrl inválida.");

  const accessAtivo = corpo.accessAtivo === true;
  const googlePermitirCadastro = corpo.googlePermitirCadastro === true;
  const segredoEquip =
    typeof corpo.equipamentosSecret === "string" && corpo.equipamentosSecret.trim()
      ? corpo.equipamentosSecret.trim()
      : null;

  const adminBruto = (corpo.primeiroAdmin ?? {}) as Record<string, unknown>;
  const adminNome = lerNome(adminBruto.nome);
  const adminEmail = normalizarEmail(adminBruto.email);
  const adminSenha = typeof adminBruto.senha === "string" ? adminBruto.senha : "";
  if (!adminNome) return falha(400, "Informe o nome do primeiro administrador.");
  if (!adminEmail) return falha(400, "Informe um e-mail válido para o primeiro administrador.");
  if (adminSenha.length < 8) {
    return falha(400, "A senha do primeiro administrador precisa de ao menos 8 caracteres.");
  }

  const agora = agoraIso();
  const trialTerminaEm = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const slaHorarioInicio = lerTextoOpcional(corpo.slaHorarioInicio, 10);
  const slaHorarioFim = lerTextoOpcional(corpo.slaHorarioFim, 10);
  const slaDias = lerTextoOpcional(corpo.slaDias, 30);
  const slaFuso = lerTextoOpcional(corpo.slaFuso, 40);
  if (slaHorarioInicio === undefined || slaHorarioFim === undefined || slaDias === undefined || slaFuso === undefined) {
    return falha(400, "Configuração de SLA inválida.");
  }
  const tenantId = await criarTenantRepo(db, {
    slaHorarioInicio,
    slaHorarioFim,
    slaDias,
    slaFuso,
    nome,
    asn,
    whatsappNumber,
    webhookUrl,
    medicaoUrl,
    accessAtivo,
    googlePermitirCadastro,
    equipamentosSecret: segredoEquip,
    trialTerminaEm,
    agora,
  });

  let adminId: number;
  try {
    adminId = await inserirUsuario(db, {
      nome: adminNome,
      email: adminEmail,
      senhaHash: await hashSenha(adminSenha),
      papel: "admin",
      funcao: "",
      grupoId: null,
      tenantId,
      agora,
    });
  } catch {
    return falha(409, "Não foi possível criar o primeiro administrador deste tenant.");
  }
  await semearRegrasPadrao(db, tenantId);

  return {
    ok: true,
    tenant: {
      id: tenantId,
      nome,
      slug: null,
      asn,
      whatsappNumber,
      webhookUrl,
      medicaoUrl,
      accessAtivo,
      googlePermitirCadastro,
      ativo: true,
      criadoEm: agora,
      assinaturaStatus: "trial",
      trialTerminaEm,
      assinaturaExpiraEm: null,
    },
    primeiroAdmin: { id: adminId, nome: adminNome, email: adminEmail, papel: "admin" },
  };
}
