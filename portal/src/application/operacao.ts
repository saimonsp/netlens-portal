import { buscarChamadoPorId } from "../infra/chamado-repository";
import {
  buscarAnexo,
  excluirAnexo as excluirAnexoRepo,
  buscarGrupo,
  buscarProblema,
  inserirAnexo,
  atualizarGrupo,
  atualizarProblema,
  contarChamadosDoProblema,
  contarUsosDoGrupo,
  excluirGrupo,
  excluirProblema,
  inserirGrupo,
  inserirProblema,
  listarAnexosDoChamado,
  listarGrupos,
  listarProblemas,
  resolverProblema as resolverProblemaRepo,
  vincularProblemaAoChamado,
  type AnexoRow,
  type GrupoRow,
  type ProblemaComContagem,
} from "../infra/operacao-repository";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { lerTextoOpcional } from "./validacao";

/**
 * Operação de service desk (Sprint 3): grupos/filas, problema-mestre e
 * anexos do chamado. Tudo escopado pelo tenant da identidade.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

// ---- Grupos ----

export interface GrupoResumo {
  id: number;
  nome: string;
  descricao: string | null;
}

export function resumoGrupo(g: GrupoRow): GrupoResumo {
  return { id: g.id, nome: g.nome, descricao: g.descricao };
}

export async function criarGrupo(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; grupo: GrupoResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 80);
  if (!nome) return falha(400, "Informe o nome do grupo (até 80 caracteres).");
  const descricao = lerTextoOpcional(corpo.descricao, 300);
  if (descricao === undefined) return falha(400, "Descrição inválida (até 300 caracteres).");
  try {
    const id = await inserirGrupo(db, {
      tenantId: identidade.tenantId,
      nome,
      descricao,
      agora: agoraIso(),
    });
    return { ok: true, grupo: { id, nome, descricao } };
  } catch {
    return falha(409, "Já existe um grupo com este nome.");
  }
}

export async function listarGruposDoTenant(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; grupos: GrupoResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarGrupos(db, identidade.tenantId);
  return { ok: true, grupos: lista.map(resumoGrupo) };
}

export async function atualizarGrupoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; grupo: GrupoResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Grupo inválido.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 80);
  if (!nome) return falha(400, "Informe o nome do grupo (até 80 caracteres).");
  const descricao = lerTextoOpcional(corpo.descricao, 300);
  if (descricao === undefined) return falha(400, "Descrição inválida (até 300 caracteres).");
  const atual = await buscarGrupo(db, id, identidade.tenantId);
  if (!atual) return falha(404, "Grupo não encontrado.");
  const ativo = corpo.ativo === undefined ? atual.ativo === 1 : corpo.ativo === true;
  try {
    const atualizou = await atualizarGrupo(db, {
      tenantId: identidade.tenantId,
      id,
      nome,
      descricao,
      ativo,
    });
    if (!atualizou) return falha(404, "Grupo não encontrado.");
  } catch {
    return falha(409, "Já existe um grupo com este nome.");
  }
  return { ok: true, grupo: { id, nome, descricao } };
}

export async function excluirGrupoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Grupo inválido.");
  const atual = await buscarGrupo(db, id, identidade.tenantId);
  if (!atual) return falha(404, "Grupo não encontrado.");
  if ((await contarUsosDoGrupo(db, identidade.tenantId, id)) > 0) {
    return falha(409, "Há chamados, usuários ou regras usando este grupo; troque-os antes de excluir.");
  }
  const excluiu = await excluirGrupo(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Grupo não encontrado.");
  return { ok: true };
}

// ---- Problema-mestre ----

export interface ProblemaResumo {
  id: number;
  titulo: string;
  descricao: string | null;
  status: string;
  chamadosVinculados: number;
  criadoPor: string;
  criadoEm: string;
  resolvidoEm: string | null;
}

export function resumoProblema(p: ProblemaComContagem): ProblemaResumo {
  return {
    id: p.id,
    titulo: p.titulo,
    descricao: p.descricao,
    status: p.status,
    chamadosVinculados: p.chamados_vinculados,
    criadoPor: p.criado_por,
    criadoEm: p.criado_em,
    resolvidoEm: p.resolvido_em,
  };
}

export async function criarProblema(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; problema: ProblemaResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const titulo = lerTextoOpcional(corpo.titulo, 160);
  if (!titulo) return falha(400, "Informe o título do problema (até 160 caracteres).");
  const descricao = lerTextoOpcional(corpo.descricao, 1000);
  if (descricao === undefined) return falha(400, "Descrição inválida (até 1.000 caracteres).");
  const agora = agoraIso();
  const id = await inserirProblema(db, {
    tenantId: identidade.tenantId,
    titulo,
    descricao,
    criadoPor: identidade.email,
    agora,
  });
  return {
    ok: true,
    problema: {
      id,
      titulo,
      descricao,
      status: "aberta",
      chamadosVinculados: 0,
      criadoPor: identidade.email,
      criadoEm: agora,
      resolvidoEm: null,
    },
  };
}

export async function listarProblemasDoTenant(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; problemas: ProblemaResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarProblemas(db, identidade.tenantId);
  return { ok: true, problemas: lista.map(resumoProblema) };
}

export async function vincularProblema(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; chamadoId: number; problemaId: number | null } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  let problemaId: number | null = null;
  if (corpo.problemaId !== undefined && corpo.problemaId !== null && corpo.problemaId !== "") {
    const n = Number(corpo.problemaId);
    if (!Number.isInteger(n) || n < 1) return falha(400, "Problema inválido.");
    const problema = await buscarProblema(db, n, identidade.tenantId);
    if (!problema) return falha(404, "Problema não encontrado.");
    problemaId = n;
  }
  await vincularProblemaAoChamado(db, chamadoId, identidade.tenantId, problemaId);
  return { ok: true, chamadoId, problemaId };
}

export async function resolverProblemaMestre(
  db: D1Database,
  identidade: Identidade | null,
  problemaId: number,
): Promise<{ ok: true; id: number; status: "resolvida" } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const atual = await buscarProblema(db, problemaId, identidade.tenantId);
  if (!atual) return falha(404, "Problema não encontrado.");
  if (atual.status === "resolvida") return falha(409, "Este problema já está resolvido.");
  await resolverProblemaRepo(db, problemaId, identidade.tenantId, agoraIso());
  return { ok: true, id: problemaId, status: "resolvida" };
}

export async function atualizarProblemaDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; problema: { id: number; titulo: string; descricao: string | null } } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Problema inválido.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const titulo = lerTextoOpcional(corpo.titulo, 160);
  if (!titulo) return falha(400, "Informe o título do problema (até 160 caracteres).");
  const descricao = lerTextoOpcional(corpo.descricao, 2000);
  if (descricao === undefined) return falha(400, "Descrição inválida (até 2.000 caracteres).");
  const atual = await buscarProblema(db, id, identidade.tenantId);
  if (!atual) return falha(404, "Problema não encontrado.");
  const atualizou = await atualizarProblema(db, {
    tenantId: identidade.tenantId,
    id,
    titulo,
    descricao,
  });
  if (!atualizou) return falha(404, "Problema não encontrado.");
  return { ok: true, problema: { id, titulo, descricao } };
}

export async function excluirProblemaDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Problema inválido.");
  const atual = await buscarProblema(db, id, identidade.tenantId);
  if (!atual) return falha(404, "Problema não encontrado.");
  if ((await contarChamadosDoProblema(db, identidade.tenantId, id)) > 0) {
    return falha(409, "Há chamados vinculados; desvincule-os antes de excluir.");
  }
  const excluiu = await excluirProblema(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Problema não encontrado.");
  return { ok: true };
}

// ---- Anexos ----

export interface AnexoResumo {
  id: number;
  nome: string;
  contentType: string;
  tamanhoBytes: number;
  enviadoPor: string;
  criadoEm: string;
}

export function resumoAnexo(a: AnexoRow): AnexoResumo {
  return {
    id: a.id,
    nome: a.nome,
    contentType: a.content_type,
    tamanhoBytes: a.tamanho_bytes,
    enviadoPor: a.enviado_por,
    criadoEm: a.criado_em,
  };
}

const MAX_ANEXO_BYTES = 5 * 1024 * 1024;

function detectarTipo(bytes: Uint8Array): { contentType: string; extensao: string } | null {
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", extensao: "jpg" };
  }
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  ) {
    return { contentType: "image/png", extensao: "png" };
  }
  if (
    bytes.length > 4 &&
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
  ) {
    return { contentType: "application/pdf", extensao: "pdf" };
  }
  return null;
}

export interface PortaFotos {
  put: (chave: string, valor: ArrayBuffer, opts: { httpMetadata: { contentType: string } }) => Promise<unknown>;
  delete: (chave: string) => Promise<unknown>;
}

export async function anexarArquivo(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  arquivo: { nome: string; bytes: ArrayBuffer },
  photos: PortaFotos,
): Promise<{ ok: true; anexo: AnexoResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  const bytes = new Uint8Array(arquivo.bytes);
  if (bytes.byteLength === 0) return falha(400, "Arquivo vazio.");
  if (bytes.byteLength > MAX_ANEXO_BYTES) {
    return falha(413, "Arquivo muito grande (máx. 5 MB).");
  }
  const detectado = detectarTipo(bytes);
  if (!detectado) {
    return falha(400, "Formato não aceito (envie JPEG, PNG ou PDF).");
  }
  const nomeLimpo =
    (arquivo.nome || "arquivo").split(/[\\/]/).pop()?.trim().slice(0, 120) || "arquivo";
  const chave = `${chamadoId}/anexo-${crypto.randomUUID()}.${detectado.extensao}`;
  try {
    await photos.put(chave, arquivo.bytes, {
      httpMetadata: { contentType: detectado.contentType },
    });
  } catch {
    return falha(500, "Não foi possível guardar o arquivo.");
  }
  const agora = agoraIso();
  try {
    const id = await inserirAnexo(db, {
      tenantId: identidade.tenantId,
      chamadoId,
      nome: nomeLimpo,
      contentType: detectado.contentType,
      tamanhoBytes: bytes.byteLength,
      r2Key: chave,
      enviadoPor: identidade.email,
      agora,
    });
    return {
      ok: true,
      anexo: {
        id,
        nome: nomeLimpo,
        contentType: detectado.contentType,
        tamanhoBytes: bytes.byteLength,
        enviadoPor: identidade.email,
        criadoEm: agora,
      },
    };
  } catch {
    await photos.delete(chave).catch(() => undefined);
    return falha(500, "Não foi possível registrar o anexo.");
  }
}

export async function listarAnexos(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
): Promise<{ ok: true; anexos: AnexoResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  const lista = await listarAnexosDoChamado(db, chamadoId, identidade.tenantId);
  return { ok: true, anexos: lista.map(resumoAnexo) };
}

export async function buscarAnexoPorId(
  db: D1Database,
  identidade: Identidade | null,
  anexoId: number,
): Promise<{ ok: true; anexo: AnexoRow } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const anexo = await buscarAnexo(db, anexoId, identidade.tenantId);
  if (!anexo) return falha(404, "Anexo não encontrado.");
  return { ok: true, anexo };
}

export async function excluirAnexoDoChamado(
  db: D1Database,
  identidade: Identidade | null,
  anexoId: number,
  photos: PortaFotos,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(anexoId) || anexoId <= 0) return falha(400, "Anexo inválido.");
  const anexo = await buscarAnexo(db, anexoId, identidade.tenantId);
  if (!anexo) return falha(404, "Anexo não encontrado.");
  const excluiu = await excluirAnexoRepo(db, identidade.tenantId, anexoId);
  if (!excluiu) return falha(404, "Anexo não encontrado.");
  await photos.delete(anexo.r2_key).catch(() => undefined);
  return { ok: true };
}

