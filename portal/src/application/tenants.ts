import {
  atualizarConfigTenant as atualizarConfigTenantRepo,
  atualizarCobrancaTenant as atualizarCobrancaTenantRepo,
  atualizarStatusAssinatura,
  atualizarTrialTenant,
  buscarTenantPorId,
  contarTenants,
  criarTenant as criarTenantRepo,
  listarTenantsAtivos,
  listarTenantsComUso,
  resolverTenantPadraoId,
  type TenantRow,
} from "../infra/tenant-repository";
import { STATUS_VALIDOS } from "./assinatura";
import {
  apagarSessoesDoUsuario,
  atualizarAtivoUsuario,
  buscarUsuarioPorId,
  contarUsuariosPorAtivo,
  listarUsuarios as listarUsuariosRepo,
  resumoUsuario,
} from "../infra/usuario-repository";
import { buscarGrupo } from "../infra/operacao-repository";
import { exportarDadosDoTenant as exportarDadosDoTenantRepo } from "../infra/export-repository";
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
  plano: string;
  assinaturaStatus: string;
  trialTerminaEm: string | null;
  assinaturaExpiraEm: string | null;
  gatewayAssinaturaId: string | null;
  alertaEmailPara: string | null;
  alertaWhatsappPara: string | null;
  slaHorarioInicio: string | null;
  slaHorarioFim: string | null;
  slaDias: string | null;
  slaFuso: string | null;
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
    plano: t.plano,
    assinaturaStatus: t.assinatura_status,
    trialTerminaEm: t.trial_termina_em,
    assinaturaExpiraEm: t.assinatura_expira_em,
    gatewayAssinaturaId: t.gateway_assinatura_id,
    alertaEmailPara: t.alerta_email_to,
    alertaWhatsappPara: t.alerta_whatsapp_to,
    slaHorarioInicio: t.sla_horario_inicio,
    slaHorarioFim: t.sla_horario_fim,
    slaDias: t.sla_dias,
    slaFuso: t.sla_fuso,
  };
}

export async function negarSeNaoAdminDaPlataforma(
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
      plano: "basico",
      assinaturaStatus: "trial",
      trialTerminaEm,
      assinaturaExpiraEm: null,
      gatewayAssinaturaId: null,
      alertaEmailPara: null,
      alertaWhatsappPara: null,
      slaHorarioInicio,
      slaHorarioFim,
      slaDias,
      slaFuso,
    },
    primeiroAdmin: { id: adminId, nome: adminNome, email: adminEmail, papel: "admin" },
  };
}

const HORA_MINUTO_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Atualização parcial da configuração do tenant (campos presentes no
 * corpo). Segredo do coletor: campo ausente/vazio mantém o atual.
 */
export async function atualizarConfigTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; tenant: TenantPublico } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const atual = await buscarTenantPorId(db, tenantId);
  if (!atual) return falha(404, "Tenant não encontrado.");
  const corpo = entrada.corpo as Record<string, unknown>;

  let nome = atual.nome;
  if ("nome" in corpo) {
    const lido = lerTextoOpcional(corpo.nome, 80);
    if (!lido) return falha(400, "Informe o nome do provedor (até 80 caracteres).");
    nome = lido;
  }
  let asn = atual.asn;
  if ("asn" in corpo) {
    const lido = asnValido(corpo.asn);
    if (lido === undefined) return falha(400, "ASN inválido.");
    asn = lido;
  }
  let whatsappNumber = atual.whatsapp_number;
  if ("whatsappNumber" in corpo) {
    if (corpo.whatsappNumber === null || corpo.whatsappNumber === "") {
      whatsappNumber = null;
    } else {
      const digitos = String(corpo.whatsappNumber).replace(/\D/g, "");
      if (digitos.length < 10 || digitos.length > 15) {
        return falha(400, "WhatsApp inválido (DDI + DDD + número).");
      }
      whatsappNumber = digitos;
    }
  }
  let webhookUrl = atual.webhook_url;
  if ("webhookUrl" in corpo) {
    const lido = urlOpcionalHttp(corpo.webhookUrl);
    if (lido === undefined) return falha(400, "webhookUrl inválida.");
    webhookUrl = lido;
  }
  let medicaoUrl = atual.medicao_url;
  if ("medicaoUrl" in corpo) {
    const lido = urlOpcionalHttp(corpo.medicaoUrl);
    if (lido === undefined) return falha(400, "medicaoUrl inválida.");
    medicaoUrl = lido;
  }
  let accessAtivo = atual.access_ativo === 1;
  if ("accessAtivo" in corpo) {
    if (typeof corpo.accessAtivo !== "boolean") return falha(400, "accessAtivo deve ser true ou false.");
    accessAtivo = corpo.accessAtivo;
  }
  let googlePermitirCadastro = atual.google_permitir_cadastro === 1;
  if ("googlePermitirCadastro" in corpo) {
    if (typeof corpo.googlePermitirCadastro !== "boolean") {
      return falha(400, "googlePermitirCadastro deve ser true ou false.");
    }
    googlePermitirCadastro = corpo.googlePermitirCadastro;
  }
  let alertaEmailTo = atual.alerta_email_to;
  if ("alertaEmailTo" in corpo) {
    if (corpo.alertaEmailTo === null || corpo.alertaEmailTo === "") alertaEmailTo = null;
    else {
      const lido = normalizarEmail(corpo.alertaEmailTo);
      if (!lido) return falha(400, "E-mail de alerta inválido.");
      alertaEmailTo = lido;
    }
  }
  let alertaWhatsappTo = atual.alerta_whatsapp_to;
  if ("alertaWhatsappTo" in corpo) {
    if (corpo.alertaWhatsappTo === null || corpo.alertaWhatsappTo === "") alertaWhatsappTo = null;
    else {
      const digitos = String(corpo.alertaWhatsappTo).replace(/\D/g, "");
      if (digitos.length < 10 || digitos.length > 15) {
        return falha(400, "WhatsApp de alerta inválido (DDI + DDD + número).");
      }
      alertaWhatsappTo = digitos;
    }
  }
  const lerHora = (campo: string, atualValor: string | null): string | null | undefined => {
    if (!(campo in corpo)) return atualValor;
    const v = corpo[campo];
    if (v === null || v === "") return null;
    if (typeof v !== "string" || !HORA_MINUTO_REGEX.test(v.trim())) return undefined;
    return v.trim();
  };
  const slaHorarioInicio = lerHora("slaHorarioInicio", atual.sla_horario_inicio);
  const slaHorarioFim = lerHora("slaHorarioFim", atual.sla_horario_fim);
  if (slaHorarioInicio === undefined || slaHorarioFim === undefined) {
    return falha(400, "Horário de SLA inválido (use HH:MM).");
  }
  let slaDias = atual.sla_dias;
  if ("slaDias" in corpo) {
    const v = corpo.slaDias;
    if (v === null || v === "") slaDias = null;
    else if (typeof v !== "string" || !/^[0-6](,[0-6])*$/.test(v.replace(/\s/g, ""))) {
      return falha(400, "Dias de SLA inválidos (0=dom..6=sáb, separados por vírgula).");
    } else slaDias = v.replace(/\s/g, "");
  }
  let slaFuso = atual.sla_fuso;
  if ("slaFuso" in corpo) {
    const v = corpo.slaFuso;
    if (v === null || v === "") slaFuso = null;
    else if (typeof v !== "string" || !/^(America\/Sao_Paulo|UTC([+-]\d{1,2}(:[0-5]\d)?)?)$/.test(v.trim())) {
      return falha(400, "Fuso inválido (America/Sao_Paulo, UTC ou UTC±HH:MM).");
    } else slaFuso = v.trim();
  }
  let equipamentosSecret: string | null = null;
  if ("equipamentosSecret" in corpo && corpo.equipamentosSecret) {
    const v = String(corpo.equipamentosSecret).trim();
    if (v.length < 8 || v.length > 200) {
      return falha(400, "Segredo do coletor inválido (8 a 200 caracteres).");
    }
    equipamentosSecret = v;
  }
  let webhookSecret: string | null = null;
  if ("webhookSecret" in corpo && corpo.webhookSecret) {
    const v = String(corpo.webhookSecret).trim();
    if (v.length < 8 || v.length > 200) {
      return falha(400, "Segredo do webhook inválido (8 a 200 caracteres).");
    }
    webhookSecret = v;
  }

  const agora = agoraIso();
  await atualizarConfigTenantRepo(db, tenantId, {
    nome,
    asn,
    whatsappNumber,
    webhookUrl,
    medicaoUrl,
    accessAtivo,
    googlePermitirCadastro,
    alertaEmailTo,
    alertaWhatsappTo,
    slaHorarioInicio,
    slaHorarioFim,
    slaDias,
    slaFuso,
    equipamentosSecret,
    webhookSecret,
    agora,
  });

  return {
    ok: true,
    tenant: resumoTenant({
      ...atual,
      nome,
      asn,
      whatsapp_number: whatsappNumber,
      webhook_url: webhookUrl,
      medicao_url: medicaoUrl,
      access_ativo: accessAtivo ? 1 : 0,
      google_permitir_cadastro: googlePermitirCadastro ? 1 : 0,
      alerta_email_to: alertaEmailTo,
      alerta_whatsapp_to: alertaWhatsappTo,
      sla_horario_inicio: slaHorarioInicio,
      sla_horario_fim: slaHorarioFim,
      sla_dias: slaDias,
      sla_fuso: slaFuso,
      atualizado_em: agora,
    }),
  };
}

const CAMPOS_SENSIVEIS = ["senha_hash", "token_hash", "equipamentos_secret"];

/**
 * Exportação completa do tenant (LGPD/portabilidade) para o admin do
 * tenant padrão. Nunca inclui hashes de senha/token nem o segredo do
 * coletor — as queries já não os selecionam e removemos por nome aqui
 * também, por defesa em profundidade.
 */
export async function exportarDadosDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
): Promise<{ ok: true; geradoEm: string; tenantId: number; dados: Record<string, unknown> } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");
  const bruto = await exportarDadosDoTenantRepo(db, tenantId);
  const dados: Record<string, unknown> = {};
  for (const [tabela, linhas] of Object.entries(bruto)) {
    dados[tabela] = linhas.map((linha) => {
      const limpa: Record<string, unknown> = {};
      for (const [chave, valor] of Object.entries(linha)) {
        if (!CAMPOS_SENSIVEIS.includes(chave)) limpa[chave] = valor;
      }
      return limpa;
    });
  }
  return { ok: true, geradoEm: agoraIso(), tenantId, dados };
}

// ---- Dashboard da plataforma, cobrança e usuários por provedor ----

export interface ProvedorComUso extends TenantPublico {
  uso: { chamados: number; usuarios: number; fotos: number; bytesFotos: number; coletas: number };
}

export async function resumoPlataforma(
  db: D1Database,
  identidade: Identidade | null,
): Promise<
  | {
      ok: true;
      totalProvedores: number;
      ativos: number;
      emDia: number;
      emAtraso: number;
      bloqueados: number;
      emTrial: number;
      totalChamados: number;
      totalUsuarios: number;
      usuariosAtivos: number;
      usuariosInativos: number;
      totalFotos: number;
      bytesFotos: number;
      provedores: ProvedorComUso[];
    }
  | Falha
> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenants = await listarTenantsComUso(db);
  const agora = Date.now();
  let emDia = 0;
  let emAtraso = 0;
  let bloqueados = 0;
  let emTrial = 0;
  let totalChamados = 0;
  let totalUsuarios = 0;
  let totalFotos = 0;
  let bytesFotos = 0;
  const provedores: ProvedorComUso[] = tenants.map((t) => {
    totalChamados += t.total_chamados;
    totalUsuarios += t.total_usuarios;
    totalFotos += t.total_fotos;
    bytesFotos += t.bytes_fotos;
    if (t.assinatura_status === "trial") emTrial++;
    else if (t.assinatura_status === "past_due") emAtraso++;
    else if (t.assinatura_status === "bloqueada" || t.assinatura_status === "cancelada") bloqueados++;
    else if (
      t.assinatura_status === "ativa" &&
      (!t.assinatura_expira_em || new Date(t.assinatura_expira_em).getTime() > agora)
    ) {
      emDia++;
    }
    return {
      ...resumoTenant(t),
      uso: {
        chamados: t.total_chamados,
        usuarios: t.total_usuarios,
        fotos: t.total_fotos,
        bytesFotos: t.bytes_fotos,
        coletas: t.total_coletas,
      },
    };
  });
  const usuarios = await contarUsuariosPorAtivo(db);
  return {
    ok: true,
    totalProvedores: await contarTenants(db),
    ativos: tenants.length - bloqueados,
    emDia,
    emAtraso,
    bloqueados,
    emTrial,
    totalChamados,
    totalUsuarios,
    usuariosAtivos: usuarios.ativos,
    usuariosInativos: usuarios.inativos,
    totalFotos,
    bytesFotos,
    provedores,
  };
}

export async function atualizarCobrancaDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; tenant: TenantPublico } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const atual = await buscarTenantPorId(db, tenantId);
  if (!atual) return falha(404, "Tenant não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  let plano = atual.plano;
  if ("plano" in corpo) {
    const lido = lerTextoOpcional(corpo.plano, 40);
    if (!lido) return falha(400, "Informe o plano (até 40 caracteres).");
    plano = lido;
  }
  let status = atual.assinatura_status;
  if ("status" in corpo) {
    if (!(STATUS_VALIDOS as readonly string[]).includes(corpo.status as string)) {
      return falha(400, "Status de assinatura inválido.");
    }
    status = corpo.status as string;
  }
  let expiraEm = atual.assinatura_expira_em;
  if ("expiraEm" in corpo) {
    if (corpo.expiraEm === null || corpo.expiraEm === "") expiraEm = null;
    else {
      const d = typeof corpo.expiraEm === "string" ? new Date(corpo.expiraEm) : new Date("");
      if (Number.isNaN(d.getTime())) return falha(400, "Data de expiração inválida.");
      expiraEm = d.toISOString();
    }
  }
  const agora = agoraIso();
  await atualizarCobrancaTenantRepo(db, tenantId, { plano, status, expiraEm, agora });
  return {
    ok: true,
    tenant: resumoTenant({
      ...atual,
      plano,
      assinatura_status: status,
      assinatura_expira_em: expiraEm,
      atualizado_em: agora,
    }),
  };
}

export async function definirStatusAssinatura(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  status: "bloqueada" | "ativa",
): Promise<{ ok: true; tenantId: number; status: string } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const atual = await buscarTenantPorId(db, tenantId);
  if (!atual) return falha(404, "Tenant não encontrado.");
  await atualizarStatusAssinatura(db, tenantId, status);
  return { ok: true, tenantId, status };
}

export async function estenderTrial(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; tenantId: number; trialTerminaEm: string } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const atual = await buscarTenantPorId(db, tenantId);
  if (!atual) return falha(404, "Tenant não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const dias = corpo.dias === undefined ? 14 : Number(corpo.dias);
  if (!Number.isInteger(dias) || dias < 1 || dias > 90) {
    return falha(400, "Período de trial inválido (1 a 90 dias).");
  }
  const trialTerminaEm = new Date(Date.now() + dias * 86_400_000).toISOString();
  await atualizarTrialTenant(db, tenantId, { trialTerminaEm, agora: agoraIso() });
  return { ok: true, tenantId, trialTerminaEm };
}

export async function listarUsuariosDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
): Promise<{ ok: true; usuarios: ReturnType<typeof resumoUsuario>[] } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");
  // A administração da plataforma enxerga só os administradores do
  // provedor; os demais usuários são geridos no painel do próprio provedor.
  const lista = (await listarUsuariosRepo(db, tenantId)).filter((u) => u.papel === "admin");
  return { ok: true, usuarios: lista.map(resumoUsuario) };
}

const FUNCOES_USUARIO = ["", "tecnico", "financeiro", "visualizador"] as const;

export async function criarUsuarioDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; usuario: ReturnType<typeof resumoUsuario> } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerNome(corpo.nome);
  if (!nome) return falha(400, "Informe o nome (até 80 caracteres).");
  const email = normalizarEmail(corpo.email);
  if (!email) return falha(400, "Informe um e-mail válido.");
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  if (senha.length < 8) return falha(400, "A senha precisa de ao menos 8 caracteres.");
  const papel = corpo.papel === undefined || corpo.papel === "" ? "atendente" : corpo.papel;
  if (papel !== "admin" && papel !== "atendente") {
    return falha(400, "Papel deve ser admin ou atendente.");
  }
  const funcao = corpo.funcao === undefined || corpo.funcao === null ? "" : corpo.funcao;
  if (!(FUNCOES_USUARIO as readonly string[]).includes(funcao as string)) {
    return falha(400, "Função inválida (tecnico, financeiro ou visualizador).");
  }
  let grupoId: number | null = null;
  if (corpo.grupoId !== undefined && corpo.grupoId !== null && corpo.grupoId !== "") {
    const gid = Number(corpo.grupoId);
    if (!Number.isInteger(gid) || gid < 1) return falha(400, "Grupo inválido.");
    const grupo = await buscarGrupo(db, gid, tenantId);
    if (!grupo) return falha(404, "Grupo não encontrado.");
    grupoId = gid;
  }
  const agora = agoraIso();
  try {
    const id = await inserirUsuario(db, {
      nome,
      email,
      senhaHash: await hashSenha(senha),
      papel: papel as string,
      // Função operacional só vale para atendente; admin sempre sem função.
      funcao: papel === "admin" ? "" : (funcao as string),
      grupoId,
      tenantId,
      agora,
    });
    const criado = await buscarUsuarioPorId(db, id, tenantId);
    return {
      ok: true,
      usuario: criado
        ? resumoUsuario(criado)
        : {
            id,
            nome,
            email,
            papel: papel as string,
            funcao: papel === "admin" ? "" : (funcao as string),
            grupoId,
            ativo: true,
            criadoEm: agora,
          },
    };
  } catch {
    return falha(409, "Já existe um usuário com este e-mail neste provedor.");
  }
}

export async function definirAtivoUsuarioDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  tenantId: number,
  usuarioId: number,
  ativo: boolean,
): Promise<{ ok: true; id: number; ativo: boolean } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const tenant = await buscarTenantPorId(db, tenantId);
  if (!tenant) return falha(404, "Tenant não encontrado.");
  const usuario = await buscarUsuarioPorId(db, usuarioId, tenantId);
  if (!usuario) return falha(404, "Usuário não encontrado.");
  await atualizarAtivoUsuario(db, usuarioId, tenantId, ativo, agoraIso());
  if (!ativo) {
    await apagarSessoesDoUsuario(db, usuarioId, tenantId).catch(() => undefined);
  }
  return { ok: true, id: usuarioId, ativo };
}
