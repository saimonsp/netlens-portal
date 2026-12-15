/**
 * Repositório D1 de escrita de chamados (Fase C2 da clean architecture).
 *
 * Concentra o SQL de escrita que vivia em atendimento.ts/submissao.ts:
 * criar chamado, fechar, atribuir, trocar o token (novo link) e gravar o
 * envio completo do cliente (submissão + fotos + testes + status) num
 * batch só. Validação de entrada, auditoria, R2 e notificações continuam
 * nos handlers — aqui não há nenhum conhecimento de HTTP.
 */

export interface NovoChamadoDados {
  tenantId: number;
  tipo: string;
  categoria: string | null;
  subcategoria: string | null;
  tagsJson: string;
  protocolo: string;
  codigoContrato: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  bairro: string | null;
  responsavel: string | null;
  prioridade: string;
  prazoAtendimentoEm: string;
  tokenHash: string;
  tokenExpiraEm: string;
  agora: string;
}

/**
 * Insere o chamado; devolve o id novo ou null se o INSERT falhar
 * (UNIQUE de protocolo/token_hash, success=false) — quem chama decide
 * a política de retry.
 */
export async function inserirChamado(
  db: D1Database,
  dados: NovoChamadoDados,
): Promise<number | null> {
  try {
    const resultado = await db
      .prepare(
        `INSERT INTO chamados
           (protocolo, codigo_contrato, tecnologia, plano_download_mbps, bairro,
             responsavel, prioridade, prazo_atendimento_em,
             token_hash, token_expira_em, status, criado_em, atualizado_em, tenant_id, tipo, categoria, subcategoria, tags)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aguardando', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        dados.protocolo,
        dados.codigoContrato,
        dados.tecnologia,
        dados.planoDownloadMbps,
        dados.bairro,
        dados.responsavel,
        dados.prioridade,
        dados.prazoAtendimentoEm,
        dados.tokenHash,
        dados.tokenExpiraEm,
        dados.agora,
        dados.agora,
        dados.tenantId,
        dados.tipo,
        dados.categoria,
        dados.subcategoria,
        dados.tagsJson,
      )
      .run();
    return resultado.success ? Number(resultado.meta.last_row_id) : null;
  } catch {
    return null;
  }
}

export async function chamadoExiste(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<boolean> {
  const existente = await db
    .prepare("SELECT id FROM chamados WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<{ id: number }>();
  return existente !== null;
}

export interface FechamentoDados {
  tenantId: number;
  finalizacaoMotivo: string | null;
  causaReal: string;
  numeroMensagens: number;
  resumoAjudou: string;
  fechadoEm: string;
  /**
   * E-mail de quem fechou (identidade resolvida pelo handler); quando
   * presente, vira o responsável registrado do chamado.
   */
  responsavel: string | null;
}

/** Upsert do fechamento + status 'fechado' (+ responsável) num batch só. */
export async function salvarFechamento(
  db: D1Database,
  chamadoId: number,
  dados: FechamentoDados,
): Promise<void> {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO fechamentos
           (chamado_id, causa_real, numero_mensagens, resumo_ajudou, fechado_em, tenant_id)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(chamado_id) DO UPDATE SET
           causa_real = excluded.causa_real,
           numero_mensagens = excluded.numero_mensagens,
           resumo_ajudou = excluded.resumo_ajudou,
           fechado_em = excluded.fechado_em`,
      )
      .bind(
        chamadoId,
        dados.causaReal,
        dados.numeroMensagens,
        dados.resumoAjudou,
        dados.fechadoEm,
        dados.tenantId,
      ),
    db
      .prepare(
        "UPDATE chamados SET status = 'fechado', atualizado_em = ?, finalizacao_motivo = ? WHERE id = ? AND tenant_id = ?",
      )
      .bind(dados.fechadoEm, dados.finalizacaoMotivo, chamadoId, dados.tenantId),
  ];
  if (dados.responsavel) {
    statements.push(
      db
        .prepare("UPDATE chamados SET responsavel = ? WHERE id = ? AND tenant_id = ?")
        .bind(dados.responsavel, chamadoId, dados.tenantId),
    );
  }
  await db.batch(statements);
}

export interface AtribuicaoAtual {
  id: number;
  criadoEm: string;
  responsavel: string | null;
  prioridade: string;
  tipo: string;
  categoria: string | null;
  subcategoria: string | null;
  tags: string[];
  grupoId: number | null;
}

/** Linha mínima para atribuir: criado_em é a base do recálculo de SLA. */
export async function buscarParaAtribuicao(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<AtribuicaoAtual | null> {
  const row = await db
    .prepare(
      "SELECT id, criado_em, responsavel, prioridade, tipo, categoria, subcategoria, tags, grupo_id FROM chamados WHERE id = ? AND tenant_id = ?",
    )
    .bind(id, tenantId)
    .first<{
      id: number;
      criado_em: string;
      responsavel: string | null;
      prioridade: string;
      tipo: string;
      categoria: string | null;
      subcategoria: string | null;
      tags: string;
      grupo_id: number | null;
    }>();
  let tags: string[] = [];
  if (row) {
    try {
      const parsed = JSON.parse(row.tags ?? "[]") as unknown;
      if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === "string");
    } catch {
      tags = [];
    }
  }
  return row
    ? {
        id: row.id,
        criadoEm: row.criado_em,
        responsavel: row.responsavel,
        prioridade: row.prioridade,
        tipo: row.tipo || "incidente",
        categoria: row.categoria,
        subcategoria: row.subcategoria,
        tags,
        grupoId: row.grupo_id ?? null,
      }
    : null;
}

export async function atualizarAtribuicao(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: {
    responsavel: string | null;
    prioridade: string;
    prazoAtendimentoEm: string;
    tipo: string;
    categoria: string | null;
    subcategoria: string | null;
    tagsJson: string;
    grupoId: number | null;
  },
): Promise<void> {
  await db
    .prepare(
      "UPDATE chamados SET responsavel = ?, prioridade = ?, prazo_atendimento_em = ?, tipo = ?, categoria = ?, subcategoria = ?, tags = ?, grupo_id = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(
      dados.responsavel,
      dados.prioridade,
      dados.prazoAtendimentoEm,
      dados.tipo,
      dados.categoria,
      dados.subcategoria,
      dados.tagsJson,
      dados.grupoId,
      chamadoId,
      tenantId,
    )
    .run();
}

export interface ChamadoParaNovoLink {
  id: number;
  protocolo: string;
  status: string;
}

export async function buscarParaNovoLink(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<ChamadoParaNovoLink | null> {
  return db
    .prepare("SELECT id, protocolo, status FROM chamados WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<ChamadoParaNovoLink>();
}

export async function atualizarTokenDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: { tokenHash: string; tokenExpiraEm: string; atualizadoEm: string },
): Promise<void> {
  await db
    .prepare(
      "UPDATE chamados SET token_hash = ?, token_expira_em = ?, atualizado_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(dados.tokenHash, dados.tokenExpiraEm, dados.atualizadoEm, chamadoId, tenantId)
    .run();
}

// ---- Envio do cliente -------------------------------------------------------

export async function statusAtualDoChamado(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<string | null> {
  const row = await db
    .prepare("SELECT status FROM chamados WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<{ status: string }>();
  return row?.status ?? null;
}

export interface SubmissaoParaGravar {
  tenantId: number;
  chamadoId: number;
  sintoma: string;
  desdeQuando: string;
  horario: string;
  afetaTodos: number | null;
  jaReiniciou: number | null;
  luzVermelhaLos: string;
  consentimentoVersao: string;
  diagnosticoJson: string;
  agora: string;
}

export interface FotoParaGravar {
  tipo: string;
  chave: string;
  tamanho: number;
}

export interface TesteParaGravar {
  tipo: string;
  downloadMbps: number;
  uploadMbps: number;
  latenciaMs: number;
  jitterMs: number;
  foraRede: boolean;
  asnOrigem: number | null;
}

/**
 * Grava o envio completo num batch só: submissão, linhas de foto (objetos
 * já estão no R2 — limpeza em caso de falha é do chamador), resultados de
 * teste e o UPDATE do status para 'enviado'.
 */
export async function gravarEnvioDoCliente(
  db: D1Database,
  submissao: SubmissaoParaGravar,
  fotos: FotoParaGravar[],
  testes: TesteParaGravar[],
): Promise<void> {
  const agora = submissao.agora;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO submissoes
           (chamado_id, sintoma, desde_quando, horario, afeta_todos,
             ja_reiniciou, luz_vermelha_los, consentimento, consentimento_versao,
             diagnostico_json, criado_em, tenant_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      )
      .bind(
        submissao.chamadoId,
        submissao.sintoma,
        submissao.desdeQuando,
        submissao.horario,
        submissao.afetaTodos,
        submissao.jaReiniciou,
        submissao.luzVermelhaLos,
        submissao.consentimentoVersao,
        submissao.diagnosticoJson,
        agora,
        submissao.tenantId,
      ),
  ];
  for (const foto of fotos) {
    statements.push(
      db
        .prepare(
          `INSERT INTO fotos (chamado_id, tipo, r2_key, content_type, tamanho_bytes, criado_em, tenant_id)
           VALUES (?, ?, ?, 'image/jpeg', ?, ?, ?)`,
        )
        .bind(submissao.chamadoId, foto.tipo, foto.chave, foto.tamanho, agora, submissao.tenantId),
    );
  }
  for (const teste of testes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO resultados_testes
             (chamado_id, tipo, download_mbps, upload_mbps, latencia_ms,
               jitter_ms, fora_da_rede, asn_origem, criado_em, tenant_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          submissao.chamadoId,
          teste.tipo,
          teste.downloadMbps,
          teste.uploadMbps,
          teste.latenciaMs,
          teste.jitterMs,
          teste.foraRede ? 1 : 0,
          teste.asnOrigem,
          agora,
          submissao.tenantId,
        ),
    );
  }
  statements.push(
    db
      .prepare(
        "UPDATE chamados SET status = 'enviado', atualizado_em = ? WHERE id = ? AND tenant_id = ?",
      )
      .bind(agora, submissao.chamadoId, submissao.tenantId),
  );
  await db.batch(statements);
}

/** Pede a confirmação do cliente: token novo de acompanhamento + marca a solicitação (zera a decisão anterior). */
export async function solicitarConfirmacaoDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: { tokenHash: string; tokenExpiraEm: string; agora: string; confirmacaoExpiraEm: string },
): Promise<void> {
  await db
    .prepare(
      `UPDATE chamados SET
         token_hash = ?, token_expira_em = ?, atualizado_em = ?,
         confirmacao_solicitada_em = ?, confirmacao_expira_em = ?, sla_pausado_em = ?,
         confirmacao_resolvido = NULL, confirmacao_comentario = NULL, confirmacao_em = NULL,
         confirmacao_avisada_em = NULL
       WHERE id = ? AND tenant_id = ? AND status = 'enviado'`,
    )
    .bind(dados.tokenHash, dados.tokenExpiraEm, dados.agora, dados.agora, dados.confirmacaoExpiraEm, dados.agora, chamadoId, tenantId)
    .run();
}

/** Registra a resposta do cliente (resolvido ou não) com o comentário dele. */
export async function registrarConfirmacaoDoCliente(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: { resolvido: boolean; comentario: string | null; nota: number | null; agora: string },
): Promise<void> {
  await db
    .prepare(
      `UPDATE chamados SET
         confirmacao_resolvido = ?, confirmacao_comentario = ?, confirmacao_nota = ?, confirmacao_em = ?
       WHERE id = ? AND tenant_id = ?`,
    )
    .bind(dados.resolvido ? 1 : 0, dados.comentario, dados.nota, dados.agora, chamadoId, tenantId)
    .run();
}

/** Chamados aguardando confirmação do cliente cujo prazo já venceu. */
export async function listarConfirmacoesExpiradas(
  db: D1Database,
  agora: string,
): Promise<{ id: number; tenantId: number; protocolo: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT id, tenant_id, protocolo FROM chamados
        WHERE status = 'enviado' AND confirmacao_solicitada_em IS NOT NULL
          AND confirmacao_resolvido IS NULL AND confirmacao_expira_em <= ?`,
    )
    .bind(agora)
    .all<{ id: number; tenant_id: number; protocolo: string }>();
  return results.map((r) => ({ id: r.id, tenantId: r.tenant_id, protocolo: r.protocolo }));
}

/** Chamados com confirmação vencendo até `ate` e ainda sem lembrete. */
export async function listarConfirmacoesAVencer(
  db: D1Database,
  agora: string,
  ate: string,
): Promise<{ id: number; tenantId: number; protocolo: string; expiraEm: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT id, tenant_id, protocolo, confirmacao_expira_em FROM chamados
        WHERE status = 'enviado' AND confirmacao_solicitada_em IS NOT NULL
          AND confirmacao_resolvido IS NULL AND confirmacao_avisada_em IS NULL
          AND confirmacao_expira_em > ? AND confirmacao_expira_em <= ?`,
    )
    .bind(agora, ate)
    .all<{ id: number; tenant_id: number; protocolo: string; confirmacao_expira_em: string }>();
  return results.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    protocolo: r.protocolo,
    expiraEm: r.confirmacao_expira_em,
  }));
}

export async function marcarConfirmacaoAvisada(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE chamados SET confirmacao_avisada_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(agora, chamadoId, tenantId)
    .run();
}

/** Encerra por decurso de prazo: NÃO finge confirmação do cliente — o motivo fica em finalizacao_motivo. */
export async function finalizarPorPrazoExpirado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: { agora: string; motivo: string },
): Promise<void> {
  await db
    .prepare(
      `UPDATE chamados SET status = 'fechado', atualizado_em = ?, finalizacao_motivo = ?
        WHERE id = ? AND tenant_id = ? AND status = 'enviado' AND confirmacao_resolvido IS NULL`,
    )
    .bind(dados.agora, dados.motivo, chamadoId, tenantId)
    .run();
}

export type TipoEvento = "mensagem_cliente" | "mensagem_atendente" | "nota_interna" | "sistema";

export interface EventoRow {
  id: number;
  tenant_id: number;
  chamado_id: number;
  tipo: string;
  autor: string;
  texto: string;
  criado_em: string;
}

export async function inserirEvento(
  db: D1Database,
  dados: {
    tenantId: number;
    chamadoId: number;
    tipo: TipoEvento;
    autor: string;
    texto: string;
    agora: string;
  },
): Promise<number> {
  const inserido = await db
    .prepare(
      `INSERT INTO eventos_chamado (tenant_id, chamado_id, tipo, autor, texto, criado_em)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(dados.tenantId, dados.chamadoId, dados.tipo, dados.autor, dados.texto, dados.agora)
    .run();
  return Number(inserido.meta.last_row_id);
}

export async function listarEventos(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<EventoRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM eventos_chamado WHERE chamado_id = ? AND tenant_id = ? ORDER BY criado_em ASC, id ASC",
    )
    .bind(chamadoId, tenantId)
    .all<EventoRow>();
  return results;
}

/** Reabre chamado fechado: volta p/ enviado, limpa o ciclo de confirmação e remove o fechamento anterior. */
export async function reabrirChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE chamados SET status = 'enviado', atualizado_em = ?,
           confirmacao_solicitada_em = NULL, confirmacao_resolvido = NULL,
           confirmacao_comentario = NULL, confirmacao_em = NULL,
           confirmacao_expira_em = NULL, confirmacao_avisada_em = NULL,
           confirmacao_nota = NULL, finalizacao_motivo = NULL, sla_avisado_em = NULL, sla_pausado_em = NULL
         WHERE id = ? AND tenant_id = ?`,
      )
      .bind(agora, chamadoId, tenantId),
    db
      .prepare("DELETE FROM fechamentos WHERE chamado_id = ? AND tenant_id = ?")
      .bind(chamadoId, tenantId),
  ]);
}

export interface ChamadoAbertoResumo {
  id: number;
  protocolo: string;
  status: string;
  criadoEm: string;
}

/** Chamado aberto mais recente do mesmo contrato (aviso de duplicidade na criação). */
export async function buscarChamadoAbertoPorContrato(
  db: D1Database,
  tenantId: number,
  codigoContrato: string,
): Promise<ChamadoAbertoResumo | null> {
  const row = await db
    .prepare(
      `SELECT id, protocolo, status, criado_em FROM chamados
        WHERE tenant_id = ? AND codigo_contrato = ? AND status IN ('aguardando', 'enviado')
        ORDER BY criado_em DESC LIMIT 1`,
    )
    .bind(tenantId, codigoContrato)
    .first<{ id: number; protocolo: string; status: string; criado_em: string }>();
  return row
    ? { id: row.id, protocolo: row.protocolo, status: row.status, criadoEm: row.criado_em }
    : null;
}

/** Chamados com prazo de SLA vencendo na janela (e ainda não avisados). */
export async function listarSLAVencendo(
  db: D1Database,
  tenantId: number,
  agora: string,
  ate: string,
): Promise<{ id: number; protocolo: string; prazoEm: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT id, protocolo, prazo_atendimento_em FROM chamados
        WHERE tenant_id = ? AND status IN ('aguardando', 'enviado')
          AND prazo_atendimento_em > ? AND prazo_atendimento_em <= ?
          AND sla_avisado_em IS NULL
          AND NOT (sla_pausado_em IS NOT NULL AND confirmacao_em IS NULL AND confirmacao_solicitada_em IS NOT NULL)`,
    )
    .bind(tenantId, agora, ate)
    .all<{ id: number; protocolo: string; prazo_atendimento_em: string }>();
  return results.map((r) => ({ id: r.id, protocolo: r.protocolo, prazoEm: r.prazo_atendimento_em }));
}

export async function marcarSLAAvisado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  agora: string,
): Promise<void> {
  await db
    .prepare("UPDATE chamados SET sla_avisado_em = ? WHERE id = ? AND tenant_id = ?")
    .bind(agora, chamadoId, tenantId)
    .run();
}

export interface ResumoSLA {
  atrasados: number;
  vencendo4h: number;
  resolvidos7d: number;
  backlog: number;
}

/** Contadores do resumo semanal de SLA (aproximação: prazo cru menos pausados em curso). */
export async function resumoSLA(
  db: D1Database,
  tenantId: number,
  agora: string,
  ate4h: string,
  corte7d: string,
): Promise<ResumoSLA> {
  const row = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN status IN ('aguardando','enviado') AND prazo_atendimento_em <= ? AND prazo_atendimento_em IS NOT NULL
                   AND NOT (sla_pausado_em IS NOT NULL AND confirmacao_em IS NULL AND confirmacao_solicitada_em IS NOT NULL)
                  THEN 1 ELSE 0 END) AS atrasados,
         SUM(CASE WHEN status IN ('aguardando','enviado') AND prazo_atendimento_em > ? AND prazo_atendimento_em <= ?
                   AND sla_avisado_em IS NULL
                   AND NOT (sla_pausado_em IS NOT NULL AND confirmacao_em IS NULL AND confirmacao_solicitada_em IS NOT NULL)
                  THEN 1 ELSE 0 END) AS vencendo4h,
         SUM(CASE WHEN status IN ('aguardando','enviado') THEN 1 ELSE 0 END) AS backlog
       FROM chamados WHERE tenant_id = ?`,
    )
    .bind(agora, agora, ate4h, tenantId)
    .first<{ atrasados: number | null; vencendo4h: number | null; backlog: number | null }>();
  const fech = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM fechamentos WHERE tenant_id = ? AND fechado_em >= ?",
    )
    .bind(tenantId, corte7d)
    .first<{ n: number }>();
  return {
    atrasados: row?.atrasados ?? 0,
    vencendo4h: row?.vencendo4h ?? 0,
    resolvidos7d: fech?.n ?? 0,
    backlog: row?.backlog ?? 0,
  };
}
