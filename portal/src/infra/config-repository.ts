/**
 * Repositório D1 da configuração da plataforma (chave/valor) e do resumo
 * de eventos de gateway. Usado pelo painel /admin → Integrações.
 */

export async function buscarConfiguracoes(
  db: D1Database,
  chaves: string[],
): Promise<Record<string, string>> {
  if (!chaves.length) return {};
  const marcadores = chaves.map(() => "?").join(", ");
  const { results } = await db
    .prepare(`SELECT chave, valor FROM config_plataforma WHERE chave IN (${marcadores})`)
    .bind(...chaves)
    .all<{ chave: string; valor: string }>();
  const mapa: Record<string, string> = {};
  for (const r of results) mapa[r.chave] = r.valor;
  return mapa;
}

export async function salvarConfiguracao(
  db: D1Database,
  chave: string,
  valor: string,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO config_plataforma (chave, valor, atualizado_em) VALUES (?, ?, ?)
       ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em`,
    )
    .bind(chave, valor, agora)
    .run();
}

export async function apagarConfiguracao(db: D1Database, chave: string): Promise<void> {
  await db.prepare("DELETE FROM config_plataforma WHERE chave = ?").bind(chave).run();
}

export interface ResumoEventosGateway {
  total: number;
  ultimoRecebidoEm: string | null;
}

export async function resumoEventosGateway(db: D1Database): Promise<ResumoEventosGateway> {
  const row = await db
    .prepare("SELECT COUNT(*) AS total, MAX(recebido_em) AS ultimo FROM eventos_gateway")
    .first<{ total: number; ultimo: string | null }>();
  return { total: row?.total ?? 0, ultimoRecebidoEm: row?.ultimo ?? null };
}

export interface EventoGateway {
  gateway: string;
  eventId: string;
  tenantId: number | null;
  recebidoEm: string;
}

/** Eventos de gateway de um tenant específico (histórico do provedor). */
export async function contarEventosGatewayPorTenant(
  db: D1Database,
  tenantId: number,
): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM eventos_gateway WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function listarEventosGatewayPorTenant(
  db: D1Database,
  tenantId: number,
  limite = 50,
): Promise<EventoGateway[]> {
  const { results } = await db
    .prepare(
      "SELECT gateway, event_id, tenant_id, recebido_em FROM eventos_gateway WHERE tenant_id = ? ORDER BY id DESC LIMIT ?",
    )
    .bind(tenantId, limite)
    .all<{ gateway: string; event_id: string; tenant_id: number | null; recebido_em: string }>();
  return results.map((r) => ({
    gateway: r.gateway,
    eventId: r.event_id,
    tenantId: r.tenant_id,
    recebidoEm: r.recebido_em,
  }));
}

/** Últimos eventos recebidos dos gateways (mais recentes primeiro). */
export async function listarUltimosEventosGateway(
  db: D1Database,
  limite = 10,
): Promise<EventoGateway[]> {
  const { results } = await db
    .prepare(
      "SELECT gateway, event_id, tenant_id, recebido_em FROM eventos_gateway ORDER BY id DESC LIMIT ?",
    )
    .bind(limite)
    .all<{ gateway: string; event_id: string; tenant_id: number | null; recebido_em: string }>();
  return results.map((r) => ({
    gateway: r.gateway,
    eventId: r.event_id,
    tenantId: r.tenant_id,
    recebidoEm: r.recebido_em,
  }));
}
