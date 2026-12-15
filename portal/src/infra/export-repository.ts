/**
 * Exportação completa dos dados de um tenant (LGPD/portabilidade):
 * leitura bruta por tabela, sempre escopada por tenant_id. Colunas de
 * segredo (hashes/secret) nunca são selecionadas aqui — e a camada de
 * aplicação remove qualquer resíduo por nome de campo, por defesa.
 */

async function todas(db: D1Database, sql: string, tenantId: number): Promise<Record<string, unknown>[]> {
  const { results } = await db.prepare(sql).bind(tenantId).all<Record<string, unknown>>();
  return results;
}

export async function exportarDadosDoTenant(
  db: D1Database,
  tenantId: number,
): Promise<Record<string, Record<string, unknown>[]>> {
  const tenantRes = await db
    .prepare(
      `SELECT id, nome, slug, asn, whatsapp_number, webhook_url, medicao_url,
              access_ativo, google_permitir_cadastro, plano, assinatura_status,
              trial_termina_em, assinatura_expira_em, gateway_assinatura_id,
              alerta_email_to, alerta_whatsapp_to, sla_horario_inicio, sla_horario_fim,
              sla_dias, sla_fuso, ativo, criado_em, atualizado_em
         FROM tenants WHERE id = ?`,
    )
    .bind(tenantId)
    .all<Record<string, unknown>>();
  const tenantRows = tenantRes.results;
  return {
    tenant: tenantRows,
    usuarios: await todas(
      db,
      "SELECT id, nome, email, papel, funcao, grupo_id, ativo, criado_em, atualizado_em, tenant_id FROM usuarios WHERE tenant_id = ?",
      tenantId,
    ),
    chamados: await todas(db, "SELECT * FROM chamados WHERE tenant_id = ?", tenantId),
    submissoes: await todas(db, "SELECT * FROM submissoes WHERE tenant_id = ?", tenantId),
    resultados_testes: await todas(db, "SELECT * FROM resultados_testes WHERE tenant_id = ?", tenantId),
    fotos: await todas(db, "SELECT * FROM fotos WHERE tenant_id = ?", tenantId),
    fechamentos: await todas(db, "SELECT * FROM fechamentos WHERE tenant_id = ?", tenantId),
    eventos: await todas(db, "SELECT * FROM eventos_chamado WHERE tenant_id = ?", tenantId),
    auditoria: await todas(db, "SELECT * FROM auditoria WHERE tenant_id = ?", tenantId),
    visitas: await todas(db, "SELECT * FROM visitas_tecnicas WHERE tenant_id = ?", tenantId),
    coletas: await todas(db, "SELECT * FROM coletas_tecnicas WHERE tenant_id = ?", tenantId),
    equipamentosProvedor: await todas(
      db,
      "SELECT * FROM equipamentos_provedor WHERE tenant_id = ?",
      tenantId,
    ),
    problemas: await todas(db, "SELECT * FROM problemas WHERE tenant_id = ?", tenantId),
    anexos: await todas(db, "SELECT * FROM anexos_chamado WHERE tenant_id = ?", tenantId),
    artigosKb: await todas(db, "SELECT * FROM artigos_kb WHERE tenant_id = ?", tenantId),
    grupos: await todas(db, "SELECT * FROM grupos_atendimento WHERE tenant_id = ?", tenantId),
    categorias: await todas(db, "SELECT * FROM categorias_tenant WHERE tenant_id = ?", tenantId),
    regrasAutomacao: await todas(db, "SELECT * FROM regras_automacao WHERE tenant_id = ?", tenantId),
    apiTokens: await todas(
      db,
      "SELECT id, tenant_id, nome, escopos, ativo, ultimo_uso_em, criado_por, criado_em FROM api_tokens WHERE tenant_id = ?",
      tenantId,
    ),
    portalTokens: await todas(
      db,
      "SELECT id, tenant_id, codigo_contrato, expira_em, criado_por, criado_em FROM portal_tokens WHERE tenant_id = ?",
      tenantId,
    ),
    metricasDiarias: await todas(db, "SELECT * FROM metricas_diarias WHERE tenant_id = ?", tenantId),
    registrosCampo: await todas(db, "SELECT * FROM registros_campo WHERE tenant_id = ?", tenantId),
  };
}
