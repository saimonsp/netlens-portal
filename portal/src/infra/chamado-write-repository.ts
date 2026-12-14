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
             token_hash, token_expira_em, status, criado_em, atualizado_em, tenant_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aguardando', ?, ?, ?)`,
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
        "UPDATE chamados SET status = 'fechado', atualizado_em = ? WHERE id = ? AND tenant_id = ?",
      )
      .bind(dados.fechadoEm, chamadoId, dados.tenantId),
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
}

/** Linha mínima para atribuir: criado_em é a base do recálculo de SLA. */
export async function buscarParaAtribuicao(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<AtribuicaoAtual | null> {
  const row = await db
    .prepare(
      "SELECT id, criado_em, responsavel, prioridade FROM chamados WHERE id = ? AND tenant_id = ?",
    )
    .bind(id, tenantId)
    .first<{
      id: number;
      criado_em: string;
      responsavel: string | null;
      prioridade: string;
    }>();
  return row
    ? {
        id: row.id,
        criadoEm: row.criado_em,
        responsavel: row.responsavel,
        prioridade: row.prioridade,
      }
    : null;
}

export async function atualizarAtribuicao(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
  dados: { responsavel: string | null; prioridade: string; prazoAtendimentoEm: string },
): Promise<void> {
  await db
    .prepare(
      "UPDATE chamados SET responsavel = ?, prioridade = ?, prazo_atendimento_em = ? WHERE id = ? AND tenant_id = ?",
    )
    .bind(dados.responsavel, dados.prioridade, dados.prazoAtendimentoEm, chamadoId, tenantId)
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
