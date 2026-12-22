/**
 * Catálogo de planos do SaaS: o admin da plataforma define código, nome,
 * valor e descrição; o plano do tenant referencia o código. Sem HTTP:
 * resultados tipados com status/mensagem.
 */

import { agoraIso } from "../util";
import {
  atualizarPlano,
  buscarPlanoPorCodigo,
  contarTenantsComPlano,
  excluirPlano,
  inserirPlano,
  listarPlanos,
  type PlanoRow,
} from "../infra/plano-repository";
import { negarSeNaoAdminDaPlataforma } from "./tenants";
import { lerTextoOpcional } from "./validacao";
import type { Identidade } from "./identidade";

type Falha = { ok: false; status: number; erro: string };

function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

export const CODIGO_PLANO_REGEX = /^[a-z0-9][a-z0-9_-]{1,39}$/;

export interface PlanoResumo {
  id: number;
  codigo: string;
  nome: string;
  valorMensal: number;
  descricao: string | null;
  ativo: boolean;
  ordem: number;
}

export function resumoPlano(p: PlanoRow): PlanoResumo {
  return {
    id: p.id,
    codigo: p.codigo,
    nome: p.nome,
    valorMensal: p.valor_mensal,
    descricao: p.descricao,
    ativo: p.ativo === 1,
    ordem: p.ordem,
  };
}

/** Lista completa para o admin da plataforma (inclui inativos). */
export async function listarPlanosDaPlataforma(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; planos: PlanoResumo[] } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  const lista = await listarPlanos(db, true);
  return { ok: true, planos: lista.map(resumoPlano) };
}

function lerValorMensal(valor: unknown): number | undefined {
  if (valor === undefined || valor === null || valor === "") return 0;
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return undefined;
  return Math.round(n * 100) / 100;
}

function lerOrdem(valor: unknown): number {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : 0;
}

/**
 * Cria (sem id) ou atualiza (com id) um plano. O código é imutável depois
 * de criado, porque tenants.plano referencia o código por texto.
 */
export async function salvarPlanoDaPlataforma(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; plano: PlanoResumo } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerTextoOpcional(corpo.nome, 60);
  if (!nome) return falha(400, "Informe o nome do plano (até 60 caracteres).");
  const descricao = lerTextoOpcional(corpo.descricao, 200);
  if (descricao === undefined) return falha(400, "Descrição inválida (até 200 caracteres).");
  const valorMensal = lerValorMensal(corpo.valorMensal);
  if (valorMensal === undefined) return falha(400, "Valor mensal inválido.");
  const ordem = lerOrdem(corpo.ordem);
  const agora = agoraIso();

  const idBruto = corpo.id;
  if (idBruto === undefined || idBruto === null || idBruto === "") {
    const codigo = typeof corpo.codigo === "string" ? corpo.codigo.trim().toLowerCase() : "";
    if (!CODIGO_PLANO_REGEX.test(codigo)) {
      return falha(400, "Código inválido: 2–40 caracteres, a-z, 0-9, _ ou -.");
    }
    try {
      const id = await inserirPlano(db, { codigo, nome, valorMensal, descricao, ordem, agora });
      return {
        ok: true,
        plano: resumoPlano({
          id,
          codigo,
          nome,
          valor_mensal: valorMensal,
          descricao,
          ativo: 1,
          ordem,
          criado_em: agora,
          atualizado_em: agora,
        }),
      };
    } catch {
      return falha(409, "Já existe um plano com este código.");
    }
  }

  const id = Number(idBruto);
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Plano inválido.");
  const atual = (await db
    .prepare("SELECT * FROM planos WHERE id = ?")
    .bind(id)
    .first<PlanoRow>()) as PlanoRow | null;
  if (!atual) return falha(404, "Plano não encontrado.");
  const ativo = corpo.ativo === undefined ? atual.ativo === 1 : corpo.ativo === true;
  const atualizou = await atualizarPlano(db, id, {
    nome,
    valorMensal,
    descricao,
    ativo,
    ordem,
    agora,
  });
  if (!atualizou) return falha(404, "Plano não encontrado.");
  return {
    ok: true,
    plano: resumoPlano({
      ...atual,
      nome,
      valor_mensal: valorMensal,
      descricao,
      ativo: ativo ? 1 : 0,
      ordem,
      atualizado_em: agora,
    }),
  };
}

export async function excluirPlanoDaPlataforma(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(db, identidade);
  if (negado) return negado;
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Plano inválido.");
  const atual = await db
    .prepare("SELECT * FROM planos WHERE id = ?")
    .bind(id)
    .first<PlanoRow>();
  if (!atual) return falha(404, "Plano não encontrado.");
  if ((await contarTenantsComPlano(db, atual.codigo)) > 0) {
    return falha(409, "Há provedores usando este plano; troque-os antes de excluir.");
  }
  const ativos = await listarPlanos(db);
  if (ativos.length <= 1 && atual.ativo === 1) {
    return falha(409, "O catálogo precisa de ao menos um plano ativo.");
  }
  const excluiu = await excluirPlano(db, id);
  if (!excluiu) return falha(404, "Plano não encontrado.");
  return { ok: true };
}

/** Valor do plano pelo código (catálogo); null se não houver valor definido. */
export async function valorDoPlanoPorCodigo(
  db: D1Database,
  codigo: string,
): Promise<number | null> {
  const plano = await buscarPlanoPorCodigo(db, codigo).catch(() => null);
  if (plano && plano.valor_mensal > 0) return plano.valor_mensal;
  return null;
}
