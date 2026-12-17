/**
 * Repositório D1 de tenants (provedores). A configuração do provedor
 * mora aqui (decisão 2026-12-14): nome/ASN/WhatsApp/webhook/medição e
 * flags de Access/Google por tenant. Sem slug por enquanto — o tenant
 * vem do usuário logado ou do token do chamado.
 */

export interface TenantRow {
  id: number;
  nome: string;
  slug: string | null;
  asn: string;
  whatsapp_number: string | null;
  webhook_url: string | null;
  webhook_secret: string | null;
  medicao_url: string | null;
  access_ativo: number;
  google_permitir_cadastro: number;
  equipamentos_secret: string | null;
  plano: string;
  assinatura_status: string;
  trial_termina_em: string | null;
  assinatura_expira_em: string | null;
  gateway_assinatura_id: string | null;
  gateway_evento_em: string | null;
  alerta_email_to: string | null;
  alerta_whatsapp_to: string | null;
  sla_horario_inicio: string | null;
  sla_horario_fim: string | null;
  sla_dias: string | null;
  sla_fuso: string | null;
  ativo: number;
  criado_em: string;
  atualizado_em: string;
}

const COLUNAS =
  "id, nome, slug, asn, whatsapp_number, webhook_url, webhook_secret, medicao_url, access_ativo, google_permitir_cadastro, equipamentos_secret, plano, assinatura_status, trial_termina_em, assinatura_expira_em, gateway_assinatura_id, gateway_evento_em, alerta_email_to, alerta_whatsapp_to, sla_horario_inicio, sla_horario_fim, sla_dias, sla_fuso, ativo, criado_em, atualizado_em";

/** Tenant-semente: primeiro ativo por id (o provedor atual). */
export async function buscarTenantPadrao(db: D1Database): Promise<TenantRow | null> {
  return db
    .prepare(`SELECT ${COLUNAS} FROM tenants WHERE ativo = 1 ORDER BY id LIMIT 1`)
    .first<TenantRow>();
}

/** Id do tenant padrão, com fallback 1 se a tabela ainda não tiver linhas. */
export async function resolverTenantPadraoId(db: D1Database): Promise<number> {
  try {
    const tenant = await buscarTenantPadrao(db);
    return tenant?.id ?? 1;
  } catch {
    return 1;
  }
}

export async function buscarTenantPorId(
  db: D1Database,
  id: number,
): Promise<TenantRow | null> {
  return db
    .prepare(`SELECT ${COLUNAS} FROM tenants WHERE id = ?`)
    .bind(id)
    .first<TenantRow>();
}

/** Tenant dono de uma assinatura no gateway (fallback do webhook sem externalReference). */
export async function buscarTenantPorGatewayAssinaturaId(
  db: D1Database,
  gatewayAssinaturaId: string,
): Promise<TenantRow | null> {
  if (!gatewayAssinaturaId) return null;
  return db
    .prepare(`SELECT ${COLUNAS} FROM tenants WHERE gateway_assinatura_id = ?`)
    .bind(gatewayAssinaturaId)
    .first<TenantRow>();
}

export async function listarTenantsAtivos(db: D1Database): Promise<TenantRow[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUNAS} FROM tenants WHERE ativo = 1 ORDER BY id`)
    .all<TenantRow>();
  return results;
}

export async function buscarTenantPorSegredoEquipamentos(
  db: D1Database,
  segredo: string,
): Promise<TenantRow | null> {
  if (!segredo) return null;
  return db
    .prepare(`SELECT ${COLUNAS} FROM tenants WHERE equipamentos_secret = ?`)
    .bind(segredo)
    .first<TenantRow>();
}

export async function criarTenant(
  db: D1Database,
  dados: {
    nome: string;
    asn: string;
    whatsappNumber: string | null;
    webhookUrl: string | null;
    medicaoUrl: string | null;
    accessAtivo: boolean;
    googlePermitirCadastro: boolean;
    equipamentosSecret: string | null;
    slaHorarioInicio: string | null;
    slaHorarioFim: string | null;
    slaDias: string | null;
    slaFuso: string | null;
    trialTerminaEm: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO tenants
         (nome, slug, asn, whatsapp_number, webhook_url, medicao_url,
          access_ativo, google_permitir_cadastro, equipamentos_secret, trial_termina_em, sla_horario_inicio, sla_horario_fim, sla_dias, sla_fuso, ativo, criado_em, atualizado_em)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      dados.nome,
      dados.asn,
      dados.whatsappNumber,
      dados.webhookUrl,
      dados.medicaoUrl,
      dados.accessAtivo ? 1 : 0,
      dados.googlePermitirCadastro ? 1 : 0,
      dados.equipamentosSecret,
      dados.trialTerminaEm,
      dados.slaHorarioInicio,
      dados.slaHorarioFim,
      dados.slaDias,
      dados.slaFuso,
      dados.agora,
      dados.agora,
    )
    .run();
  return Number(inserido.meta.last_row_id);
}

/** Vincula a assinatura criada no gateway ao tenant (sem tocar no status). */
export async function atualizarGatewayAssinatura(
  db: D1Database,
  id: number,
  gatewayAssinaturaId: string,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE tenants SET gateway_assinatura_id = ?, atualizado_em = ? WHERE id = ?",
    )
    .bind(gatewayAssinaturaId, agora, id)
    .run();
}

export async function contarTenantsComGateway(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM tenants WHERE gateway_assinatura_id IS NOT NULL")
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Tenants com assinatura no gateway que podem estar dessincronizados. */
export async function listarTenantsParaReconciliar(db: D1Database): Promise<TenantRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS} FROM tenants
        WHERE ativo = 1 AND gateway_assinatura_id IS NOT NULL
          AND assinatura_status IN ('past_due', 'bloqueada')
        ORDER BY id`,
    )
    .all<TenantRow>();
  return results;
}

export async function atualizarStatusAssinatura(
  db: D1Database,
  id: number,
  status: string,
): Promise<void> {
  await db
    .prepare("UPDATE tenants SET assinatura_status = ?, atualizado_em = ? WHERE id = ?")
    .bind(status, new Date().toISOString(), id)
    .run();
}

export async function atualizarAssinaturaCompleta(
  db: D1Database,
  id: number,
  dados: {
    status: string;
    assinaturaExpiraEm: string | null;
    gatewayAssinaturaId: string | null;
    gatewayEventoEm?: string | null;
    agora: string;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE tenants SET
         assinatura_status = ?,
         assinatura_expira_em = COALESCE(?, assinatura_expira_em),
         gateway_assinatura_id = COALESCE(?, gateway_assinatura_id),
         gateway_evento_em = COALESCE(?, gateway_evento_em),
         atualizado_em = ?
       WHERE id = ?`,
    )
    .bind(
      dados.status,
      dados.assinaturaExpiraEm,
      dados.gatewayAssinaturaId,
      dados.gatewayEventoEm ?? null,
      dados.agora,
      id,
    )
    .run();
}

/**
 * Registra o evento do gateway antes de processá-lo. Devolve false quando o
 * evento já foi recebido (entrega "at least once" → ignorar duplicata).
 */
export async function registrarEventoGateway(
  db: D1Database,
  dados: { gateway: string; eventId: string; tenantId: number; recebidoEm: string },
): Promise<boolean> {
  const r = await db
    .prepare(
      "INSERT OR IGNORE INTO eventos_gateway (gateway, event_id, tenant_id, recebido_em) VALUES (?, ?, ?, ?)",
    )
    .bind(dados.gateway, dados.eventId, dados.tenantId, dados.recebidoEm)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

export interface ConfigTenantDados {
  nome: string;
  asn: string;
  whatsappNumber: string | null;
  webhookUrl: string | null;
  medicaoUrl: string | null;
  accessAtivo: boolean;
  googlePermitirCadastro: boolean;
  alertaEmailTo: string | null;
  alertaWhatsappTo: string | null;
  slaHorarioInicio: string | null;
  slaHorarioFim: string | null;
  slaDias: string | null;
  slaFuso: string | null;
  equipamentosSecret: string | null;
  webhookSecret: string | null;
  agora: string;
}

export async function atualizarConfigTenant(
  db: D1Database,
  id: number,
  dados: ConfigTenantDados,
): Promise<void> {
  await db
    .prepare(
      `UPDATE tenants SET
         nome = ?, asn = ?, whatsapp_number = ?, webhook_url = ?, medicao_url = ?,
         access_ativo = ?, google_permitir_cadastro = ?,
         alerta_email_to = ?, alerta_whatsapp_to = ?,
         sla_horario_inicio = ?, sla_horario_fim = ?, sla_dias = ?, sla_fuso = ?,
         equipamentos_secret = COALESCE(?, equipamentos_secret),
         webhook_secret = COALESCE(?, webhook_secret),
         atualizado_em = ?
       WHERE id = ?`,
    )
    .bind(
      dados.nome,
      dados.asn,
      dados.whatsappNumber,
      dados.webhookUrl,
      dados.medicaoUrl,
      dados.accessAtivo ? 1 : 0,
      dados.googlePermitirCadastro ? 1 : 0,
      dados.alertaEmailTo,
      dados.alertaWhatsappTo,
      dados.slaHorarioInicio,
      dados.slaHorarioFim,
      dados.slaDias,
      dados.slaFuso,
      dados.equipamentosSecret,
      dados.webhookSecret,
      dados.agora,
      id,
    )
    .run();
}

export interface TenantComUso extends TenantRow {
  total_chamados: number;
  total_usuarios: number;
  total_fotos: number;
  bytes_fotos: number;
  total_coletas: number;
}

/** Tenants ativos com contadores de uso (dashboard da plataforma). */
export async function listarTenantsComUso(db: D1Database): Promise<TenantComUso[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*,
              (SELECT COUNT(*) FROM chamados c WHERE c.tenant_id = t.id) AS total_chamados,
              (SELECT COUNT(*) FROM usuarios u WHERE u.tenant_id = t.id) AS total_usuarios,
              (SELECT COUNT(*) FROM fotos f WHERE f.tenant_id = t.id) AS total_fotos,
              (SELECT COALESCE(SUM(tamanho_bytes), 0) FROM fotos f WHERE f.tenant_id = t.id) AS bytes_fotos,
              (SELECT COUNT(*) FROM coletas_tecnicas ct WHERE ct.tenant_id = t.id) AS total_coletas
         FROM tenants t WHERE t.ativo = 1 ORDER BY t.id`,
    )
    .all<TenantComUso>();
  return results;
}

export async function contarTenants(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM tenants").first<{ n: number }>();
  return row?.n ?? 0;
}

export async function atualizarCobrancaTenant(
  db: D1Database,
  id: number,
  dados: { plano: string; status: string; expiraEm: string | null; agora: string },
): Promise<void> {
  await db
    .prepare(
      "UPDATE tenants SET plano = ?, assinatura_status = ?, assinatura_expira_em = ?, atualizado_em = ? WHERE id = ?",
    )
    .bind(dados.plano, dados.status, dados.expiraEm, dados.agora, id)
    .run();
}

export async function atualizarTrialTenant(
  db: D1Database,
  id: number,
  dados: { trialTerminaEm: string; agora: string },
): Promise<void> {
  await db
    .prepare(
      "UPDATE tenants SET assinatura_status = 'trial', trial_termina_em = ?, assinatura_expira_em = NULL, atualizado_em = ? WHERE id = ?",
    )
    .bind(dados.trialTerminaEm, dados.agora, id)
    .run();
}

// ---- Aviso de vencimento da assinatura (Cron) ----

export interface AssinaturaParaAviso {
  id: number;
  nome: string;
  assinatura_status: string;
  assinatura_expira_em: string | null;
}

/** Tenants com vencimento próximo/vencido ainda sem aviso nas últimas 20h. */
export async function listarAssinaturasParaAviso(
  db: D1Database,
  limiteIso: string,
  corteAvisoIso: string,
): Promise<AssinaturaParaAviso[]> {
  const { results } = await db
    .prepare(
      `SELECT id, nome, assinatura_status, assinatura_expira_em
         FROM tenants
        WHERE ativo = 1
          AND assinatura_status IN ('ativa', 'past_due', 'trial')
          AND assinatura_expira_em IS NOT NULL
          AND assinatura_expira_em <= ?
          AND (assinatura_aviso_em IS NULL OR assinatura_aviso_em < ?)
        ORDER BY assinatura_expira_em ASC LIMIT 50`,
    )
    .bind(limiteIso, corteAvisoIso)
    .all<AssinaturaParaAviso>();
  return results;
}

export async function marcarAssinaturaAvisada(
  db: D1Database,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE tenants SET assinatura_aviso_em = ? WHERE id = ?")
    .bind(agora, tenantId)
    .run();
}
