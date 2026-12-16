/**
 * Repositório D1 de leitura de chamados (Fase C1 da clean architecture).
 *
 * Concentra o SQL de leitura que vivia em atendimento.ts: listar com
 * filtros/paginação, detalhar (chamado + submissão/fotos/testes/
 * fechamento/equipamento) e buscar pelo hash do token. Escrita continua
 * em atendimento.ts/submissao.ts por enquanto (Fase C2).
 *
 * Os handlers HTTP traduzem Request/Response; aqui não há nenhum
 * conhecimento de HTTP — filtros inválidos voltam como { ok: false }.
 */

export interface ChamadoResumo {
  tenantId: number;
  confirmacaoSolicitadaEm: string | null;
  confirmacaoResolvido: boolean | null;
  confirmacaoEm: string | null;
  confirmacaoComentario: string | null;
  confirmacaoExpiraEm: string | null;
  confirmacaoNota: number | null;
  finalizacaoMotivo: string | null;
  tipo: string;
  categoria: string | null;
  subcategoria: string | null;
  tags: string[];
  slaPausadoEm: string | null;
  prazoEfetivoEm: string | null;
  grupoId: number | null;
  problemaId: number | null;
  id: number;
  protocolo: string;
  codigoContrato: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  bairro: string | null;
  responsavel: string | null;
  prioridade: string;
  prazoAtendimentoEm: string | null;
  status: string;
  criadoEm: string;
  atualizadoEm: string;
  tokenExpiraEm: string;
  temFotos: boolean;
  fotosCount: number;
}

interface ChamadoRow {
  tenant_id: number;
  id: number;
  protocolo: string;
  codigo_contrato: string;
  tecnologia: string;
  plano_download_mbps: number | null;
  bairro: string | null;
  responsavel: string | null;
  prioridade: string;
  prazo_atendimento_em: string | null;
  status: string;
  criado_em: string;
  atualizado_em: string;
  token_expira_em: string;
  fotos_count: number;
  confirmacao_solicitada_em: string | null;
  confirmacao_resolvido: number | null;
  confirmacao_comentario: string | null;
  confirmacao_em: string | null;
  confirmacao_expira_em: string | null;
  confirmacao_nota: number | null;
  finalizacao_motivo: string | null;
  tipo: string;
  categoria: string | null;
  subcategoria: string | null;
  tags: string;
  sla_pausado_em: string | null;
  grupo_id: number | null;
  problema_id: number | null;
}

function paraResumo(row: ChamadoRow): ChamadoResumo {
  const fotosCount = row.fotos_count ?? 0;
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags ?? "[]") as unknown;
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === "string");
  } catch {
    tags = [];
  }
  // Prazo efetivo: enquanto pausado (aguardando o cliente), o relógio para.
  let prazoEfetivoEm: string | null = row.prazo_atendimento_em;
  if (row.prazo_atendimento_em && row.sla_pausado_em) {
    const fimPausa = row.confirmacao_em ?? new Date().toISOString();
    const pausaMs = Math.max(
      0,
      new Date(fimPausa).getTime() - new Date(row.sla_pausado_em).getTime(),
    );
    prazoEfetivoEm = new Date(new Date(row.prazo_atendimento_em).getTime() + pausaMs).toISOString();
  }
  return {
    confirmacaoSolicitadaEm: row.confirmacao_solicitada_em ?? null,
    confirmacaoResolvido:
      row.confirmacao_resolvido === 1 ? true : row.confirmacao_resolvido === 0 ? false : null,
    confirmacaoEm: row.confirmacao_em ?? null,
    confirmacaoComentario: row.confirmacao_comentario ?? null,
    confirmacaoExpiraEm: row.confirmacao_expira_em ?? null,
    confirmacaoNota: row.confirmacao_nota ?? null,
    finalizacaoMotivo: row.finalizacao_motivo ?? null,
    tipo: row.tipo || "incidente",
    categoria: row.categoria ?? null,
    subcategoria: row.subcategoria ?? null,
    tags,
    slaPausadoEm: row.sla_pausado_em ?? null,
    grupoId: row.grupo_id ?? null,
    problemaId: row.problema_id ?? null,
    prazoEfetivoEm,
    tenantId: row.tenant_id ?? 1,
    id: row.id,
    protocolo: row.protocolo,
    codigoContrato: row.codigo_contrato,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.plano_download_mbps,
    bairro: row.bairro,
    responsavel: row.responsavel,
    prioridade: row.prioridade || "normal",
    prazoAtendimentoEm: row.prazo_atendimento_em,
    status: row.status,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
    tokenExpiraEm: row.token_expira_em,
    temFotos: fotosCount > 0,
    fotosCount,
  };
}

const COLUNAS =
  "id, protocolo, codigo_contrato, tecnologia, plano_download_mbps, bairro, responsavel, prioridade, prazo_atendimento_em, status, criado_em, atualizado_em, token_expira_em, " +
  "(SELECT COUNT(*) FROM fotos WHERE fotos.chamado_id = chamados.id) AS fotos_count, " +
  "confirmacao_solicitada_em, confirmacao_resolvido, confirmacao_comentario, confirmacao_em, confirmacao_expira_em, confirmacao_nota, finalizacao_motivo, tipo, categoria, subcategoria, tags, sla_pausado_em, grupo_id, problema_id";

export interface FiltrosListagemChamados {
  tenantId: number;
  tipo?: string | null;
  categoria?: string | null;
  tag?: string | null;
  busca?: string | null;
  tecnologia?: string | null;
  status?: string | null;
  /** Instante de referência para os filtros de status (aguardando/expirado). */
  agora: string;
  /** recentes (padrão) | antigos | sla | prioridade | criticos */
  ordenacao?: string | null;
  limite: number;
  deslocamento: number;
}

export type ResultadoListagem =
  | { ok: true; chamados: ChamadoResumo[]; total: number }
  | { ok: false; erro: string };

/**
 * Lista com filtros e paginação server-side. Sem filtros, mantém o
 * comportamento histórico (mais recentes, máx. 200 — quem chama define
 * limite/deslocamento).
 */
export async function listarChamados(
  db: D1Database,
  filtros: FiltrosListagemChamados,
): Promise<ResultadoListagem> {
  const condicoes: string[] = ["tenant_id = ?"];
  const binds: unknown[] = [filtros.tenantId];

  if (filtros.busca) {
    condicoes.push("(protocolo LIKE ? OR codigo_contrato LIKE ?)");
    binds.push(`%${filtros.busca}%`, `%${filtros.busca}%`);
  }
  if (filtros.tecnologia) {
    if (filtros.tecnologia !== "fibra" && filtros.tecnologia !== "radio") {
      return { ok: false, erro: "Tecnologia deve ser 'fibra' ou 'radio'." };
    }
    condicoes.push("tecnologia = ?");
    binds.push(filtros.tecnologia);
  }
  if (filtros.tipo) {
    condicoes.push("tipo = ?");
    binds.push(filtros.tipo);
  }
  if (filtros.categoria) {
    condicoes.push("categoria = ?");
    binds.push(filtros.categoria);
  }
  if (filtros.tag) {
    condicoes.push("tags LIKE ?");
    binds.push(`%"${filtros.tag}"%`);
  }
  if (filtros.status) {
    if (filtros.status === "resolvido") {
      condicoes.push("(status = 'enviado' AND confirmacao_resolvido = 1)");
    } else if (filtros.status === "pendente_cliente") {
      condicoes.push(
        "(status = 'enviado' AND confirmacao_solicitada_em IS NOT NULL AND confirmacao_resolvido IS NULL)",
      );
    } else if (filtros.status === "expirado") {
      condicoes.push("(status = 'aguardando' AND token_expira_em <= ?)");
      binds.push(filtros.agora);
    } else if (filtros.status === "aguardando") {
      condicoes.push("(status = 'aguardando' AND token_expira_em > ?)");
      binds.push(filtros.agora);
    } else if (filtros.status === "enviado" || filtros.status === "fechado") {
      condicoes.push("status = ?");
      binds.push(filtros.status);
    } else {
      return {
        ok: false,
        erro: "Status deve ser aguardando, enviado, fechado ou expirado.",
      };
    }
  }

  // Ordenação: padrão mantém recentes primeiro (compatível). "Criticos"
  // é uma pontuação SQL: SLA vencido/vencendo, prioridade, link ou
  // confirmação expirando, dias de espera e reincidência do contrato;
  // fechados vão para o fim (-1000).
  const agoraMs = new Date(filtros.agora).getTime();
  const mais4h = new Date(agoraMs + 4 * 3600_000).toISOString();
  const mais24h = new Date(agoraMs + 24 * 3600_000).toISOString();
  const ORDENS: Record<string, { sql: string; binds: string[] }> = {
    recentes: { sql: "criado_em DESC", binds: [] },
    antigos: { sql: "criado_em ASC", binds: [] },
    sla: {
      sql: "(status = 'fechado') ASC, (prazo_atendimento_em IS NULL) ASC, prazo_atendimento_em ASC, criado_em ASC",
      binds: [],
    },
    prioridade: {
      sql: `(status = 'fechado') ASC,
            CASE prioridade WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC,
            (prazo_atendimento_em IS NULL) ASC, prazo_atendimento_em ASC, criado_em ASC`,
      binds: [],
    },
    criticos: {
      sql: `(
        CASE WHEN status = 'fechado' THEN -1000 ELSE 0 END
        + CASE WHEN status <> 'fechado' AND prazo_atendimento_em IS NOT NULL AND prazo_atendimento_em < ? THEN 100 ELSE 0 END
        + CASE WHEN status <> 'fechado' AND prazo_atendimento_em >= ? AND prazo_atendimento_em < ? THEN 50 ELSE 0 END
        + CASE prioridade WHEN 'urgente' THEN 30 WHEN 'alta' THEN 15 ELSE 0 END
        + CASE
            WHEN status = 'aguardando' AND token_expira_em <= ? THEN 40
            WHEN status = 'aguardando' AND token_expira_em <= ? THEN 10
            ELSE 0
          END
        + CASE
            WHEN status = 'enviado' AND confirmacao_solicitada_em IS NOT NULL AND confirmacao_resolvido IS NULL AND confirmacao_expira_em <= ? THEN 40
            WHEN status = 'enviado' AND confirmacao_solicitada_em IS NOT NULL AND confirmacao_resolvido IS NULL AND confirmacao_expira_em <= ? THEN 20
            ELSE 0
          END
        + MIN(20, MAX(0, CAST(julianday(?) - julianday(criado_em) AS INTEGER)))
        + MAX(0, (SELECT COUNT(*) FROM chamados c2 WHERE c2.tenant_id = chamados.tenant_id AND c2.codigo_contrato = chamados.codigo_contrato) - 1) * 3
      ) DESC,
      (prazo_atendimento_em IS NULL) ASC, prazo_atendimento_em ASC, criado_em ASC`,
      binds: [
        filtros.agora,
        filtros.agora,
        mais4h,
        filtros.agora,
        mais24h,
        filtros.agora,
        mais4h,
        filtros.agora,
      ],
    },
  };
  const ordenacao = filtros.ordenacao || "recentes";
  const ordem = ORDENS[ordenacao];
  if (!ordem) {
    return {
      ok: false,
      erro: "Ordenação inválida (use recentes, antigos, sla, prioridade ou criticos).",
    };
  }
  const onde = condicoes.length ? `WHERE ${condicoes.join(" AND ")}` : "";
  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS n FROM chamados ${onde}`)
    .bind(...binds)
    .first<{ n: number }>();

  const { results } = await db
    .prepare(
      `SELECT ${COLUNAS} FROM chamados ${onde} ORDER BY ${ordem.sql} LIMIT ? OFFSET ?`,
    )
    .bind(...binds, ...ordem.binds, filtros.limite, filtros.deslocamento)
    .all<ChamadoRow>();
  return {
    ok: true,
    chamados: results.map(paraResumo),
    total: totalRow?.n ?? results.length,
  };
}

export async function buscarChamadoPorProtocolo(
  db: D1Database,
  protocolo: string,
  tenantId: number,
): Promise<ChamadoResumo | null> {
  const row = await db
    .prepare(`SELECT ${COLUNAS} FROM chamados WHERE protocolo = ? AND tenant_id = ?`)
    .bind(protocolo, tenantId)
    .first<ChamadoRow>();
  return row ? paraResumo(row) : null;
}

export async function buscarChamadoPorId(
  db: D1Database,
  id: number,
  tenantId: number,
): Promise<ChamadoResumo | null> {
  const row = await db
    .prepare(`SELECT ${COLUNAS} FROM chamados WHERE id = ? AND tenant_id = ?`)
    .bind(id, tenantId)
    .first<ChamadoRow>();
  return row ? paraResumo(row) : null;
}

/** Chamado mínimo do link do cliente (contexto/medição/envio), com expiração p/ o chamador decidir. */
export interface ChamadoParaLink {
  id: number;
  protocolo: string;
  tecnologia: string;
  planoDownloadMbps: number | null;
  status: string;
  codigoContrato: string;
  tenantId: number;
  tokenExpiraEm: string;
}

export async function buscarChamadoParaLink(
  db: D1Database,
  tokenHash: string,
): Promise<ChamadoParaLink | null> {
  const row = await db
    .prepare(
      `SELECT id, protocolo, tecnologia, plano_download_mbps AS planoDownloadMbps, token_expira_em, status, codigo_contrato, tenant_id
         FROM chamados WHERE token_hash = ?`,
    )
    .bind(tokenHash)
    .first<{
      id: number;
      protocolo: string;
      tecnologia: string;
      planoDownloadMbps: number | null;
      token_expira_em: string;
      status: string;
      codigo_contrato: string;
      tenant_id: number;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    protocolo: row.protocolo,
    tecnologia: row.tecnologia,
    planoDownloadMbps: row.planoDownloadMbps,
    status: row.status,
    codigoContrato: row.codigo_contrato,
    tenantId: row.tenant_id ?? 1,
    tokenExpiraEm: row.token_expira_em,
  };
}

export async function buscarChamadoPorTokenHash(
  db: D1Database,
  tokenHash: string,
): Promise<ChamadoResumo | null> {
  const row = await db
    .prepare(`SELECT ${COLUNAS} FROM chamados WHERE token_hash = ?`)
    .bind(tokenHash)
    .first<ChamadoRow>();
  return row ? paraResumo(row) : null;
}

export interface SubmissaoRow {
  sintoma: string;
  desde_quando: string;
  horario: string;
  afeta_todos: number | null;
  ja_reiniciou: number | null;
  luz_vermelha_los: string;
  diagnostico_json: string | null;
  criado_em: string;
}

export async function buscarSubmissaoDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<SubmissaoRow | null> {
  return db
    .prepare(
      `SELECT sintoma, desde_quando, horario, afeta_todos, ja_reiniciou,
              luz_vermelha_los, diagnostico_json, criado_em
         FROM submissoes WHERE chamado_id = ? AND tenant_id = ?`,
    )
    .bind(chamadoId, tenantId)
    .first<SubmissaoRow>();
}

export interface FotoResumoRow {
  id: number;
  tipo: string;
  content_type: string;
  tamanho_bytes: number;
  criado_em: string;
}

export async function listarFotosDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<FotoResumoRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, tipo, content_type, tamanho_bytes, criado_em
         FROM fotos WHERE chamado_id = ? AND tenant_id = ? ORDER BY tipo`,
    )
    .bind(chamadoId, tenantId)
    .all<FotoResumoRow>();
  return results;
}

export interface TesteRow {
  tipo: string;
  download_mbps: number;
  upload_mbps: number;
  latencia_ms: number;
  jitter_ms: number;
  fora_da_rede: number;
  asn_origem: number | null;
}

export async function listarTestesDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<TesteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT tipo, download_mbps, upload_mbps, latencia_ms, jitter_ms,
              fora_da_rede, asn_origem
         FROM resultados_testes WHERE chamado_id = ? AND tenant_id = ?
         ORDER BY CASE tipo WHEN 'cabo' THEN 0 WHEN 'wifi_lado' THEN 1 ELSE 2 END`,
    )
    .bind(chamadoId, tenantId)
    .all<TesteRow>();
  return results;
}

export interface FechamentoRow {
  causa_real: string;
  numero_mensagens: number;
  resumo_ajudou: string;
  fechado_em: string;
}

export async function buscarFechamentoDoChamado(
  db: D1Database,
  chamadoId: number,
  tenantId: number,
): Promise<FechamentoRow | null> {
  return db
    .prepare(
      `SELECT causa_real, numero_mensagens, resumo_ajudou, fechado_em
         FROM fechamentos WHERE chamado_id = ? AND tenant_id = ?`,
    )
    .bind(chamadoId, tenantId)
    .first<FechamentoRow>();
}

export interface EquipamentoRow {
  tipo: string;
  sinal_dbm: number | null;
  nivel_optico_dbm: number | null;
  los: number | null;
  modelo: string | null;
  uptime_seg: number | null;
  clientes_wifi: number | null;
  canal_wifi: number | null;
  atualizado_em: string;
}

/** Snapshot do coletor para o contrato, preferindo o tipo da tecnologia do chamado. */
export async function buscarEquipamentoDoChamado(
  db: D1Database,
  codigoContrato: string,
  tecnologia: string,
  tenantId: number,
): Promise<EquipamentoRow | null> {
  const { results } = await db
    .prepare(
      `SELECT tipo, sinal_dbm, nivel_optico_dbm, los, modelo, uptime_seg,
              clientes_wifi, canal_wifi, atualizado_em
         FROM equipamentos_snapshot WHERE codigo_contrato = ? AND tenant_id = ?`,
    )
    .bind(codigoContrato, tenantId)
    .all<EquipamentoRow>();
  const tipoPreferido = tecnologia === "radio" ? "radio" : "olt";
  return results.find((e) => e.tipo === tipoPreferido) ?? results[0] ?? null;
}
