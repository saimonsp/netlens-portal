import { buscarChamadoPorId } from "../infra/chamado-repository";
import {
  atualizarEquipamentoProvedor,
  buscarColetaPendenteMesma,
  buscarColetaTecnica,
  buscarEquipamentoProvedor,
  concluirColetaTecnica,
  contarColetasDoEquipamento,
  excluirEquipamentoProvedor,
  inserirColetaTecnica,
  inserirEquipamentoProvedor,
  listarColetasDoChamado,
  listarColetasPendentes,
  listarEquipamentosProvedor,
  type ColetaRow,
} from "../infra/equipamento-repository";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { lerTextoOpcional } from "./validacao";

/**
 * Equipamentos do provedor + coleta técnica remota (Fase G):
 * o atendente cadastra os ativos do provedor (servidores, OLTs,
 * switches...) por identificação e solicita coletas identificando o
 * equipamento do cliente analisado (contrato/serial/MAC). Quem executa
 * é o coletor na rede do provedor (poll + resultado); o portal não
 * alcança a LAN — a coleta nasce pendente e nunca finge ter rodado.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

const TIPOS_PROVEDOR = ["servidor", "olt", "switch", "roteador", "gw", "outro"] as const;

export interface EquipamentoProvedorResumo {
  id: number;
  identificacao: string;
  nome: string;
  tipo: string;
  endereco: string | null;
  local: string | null;
  observacao: string | null;
}

export interface ColetaResumo {
  id: number;
  identificacaoCliente: string;
  equipamentoProvedorId: number | null;
  equipamentoProvedor: string | null;
  status: string;
  solicitadoPor: string;
  criadaEm: string;
  concluidaEm: string | null;
  erro: string | null;
  resultado: unknown;
}

export function resumoColeta(r: ColetaRow): ColetaResumo {
  let resultado: unknown = null;
  if (r.resultado_json) {
    try {
      resultado = JSON.parse(r.resultado_json) as unknown;
    } catch {
      resultado = r.resultado_json;
    }
  }
  return {
    id: r.id,
    identificacaoCliente: r.identificacao_cliente,
    equipamentoProvedorId: r.equipamento_provedor_id,
    equipamentoProvedor: r.equipamento_provedor_identificacao,
    status: r.status,
    solicitadoPor: r.solicitado_por,
    criadaEm: r.criada_em,
    concluidaEm: r.concluida_em,
    erro: r.erro,
    resultado,
  };
}

export async function cadastrarEquipamentoProvedor(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; equipamento: EquipamentoProvedorResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const identificacao = lerTextoOpcional(corpo.identificacao, 80);
  if (!identificacao) return falha(400, "Informe a identificação do equipamento (até 80 caracteres).");
  const nome = lerTextoOpcional(corpo.nome, 120);
  if (!nome) return falha(400, "Informe o nome do equipamento (até 120 caracteres).");
  const tipoBruto = corpo.tipo === undefined || corpo.tipo === "" ? "servidor" : corpo.tipo;
  if (!(TIPOS_PROVEDOR as readonly string[]).includes(tipoBruto as string)) {
    return falha(400, "Tipo de equipamento inválido.");
  }
  const endereco = lerTextoOpcional(corpo.endereco, 120);
  if (endereco === undefined) return falha(400, "Endereço inválido (até 120 caracteres).");
  const local = lerTextoOpcional(corpo.local, 120);
  if (local === undefined) return falha(400, "Local inválido (até 120 caracteres).");
  const observacao = lerTextoOpcional(corpo.observacao, 500);
  if (observacao === undefined) return falha(400, "Observação inválida (até 500 caracteres).");

  try {
    const id = await inserirEquipamentoProvedor(db, {
      tenantId: identidade.tenantId,
      identificacao,
      nome,
      tipo: tipoBruto as string,
      endereco,
      local,
      observacao,
      agora: agoraIso(),
    });
    return {
      ok: true,
      equipamento: {
        id,
        identificacao,
        nome,
        tipo: tipoBruto as string,
        endereco,
        local,
        observacao,
      },
    };
  } catch {
    return falha(409, "Já existe um equipamento com esta identificação.");
  }
}

export async function listarEquipamentos(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; equipamentos: EquipamentoProvedorResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarEquipamentosProvedor(db, identidade.tenantId);
  return {
    ok: true,
    equipamentos: lista.map((e) => ({
      id: e.id,
      identificacao: e.identificacao,
      nome: e.nome,
      tipo: e.tipo,
      endereco: e.endereco,
      local: e.local,
      observacao: e.observacao,
    })),
  };
}

export async function atualizarEquipamentoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; equipamento: EquipamentoProvedorResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Equipamento inválido.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const identificacao = lerTextoOpcional(corpo.identificacao, 80);
  if (!identificacao) return falha(400, "Informe a identificação do equipamento (até 80 caracteres).");
  const nome = lerTextoOpcional(corpo.nome, 120);
  if (!nome) return falha(400, "Informe o nome do equipamento (até 120 caracteres).");
  const tipoBruto = corpo.tipo === undefined || corpo.tipo === "" ? "servidor" : corpo.tipo;
  if (!(TIPOS_PROVEDOR as readonly string[]).includes(tipoBruto as string)) {
    return falha(400, "Tipo de equipamento inválido.");
  }
  const endereco = lerTextoOpcional(corpo.endereco, 120);
  if (endereco === undefined) return falha(400, "Endereço inválido (até 120 caracteres).");
  const local = lerTextoOpcional(corpo.local, 120);
  if (local === undefined) return falha(400, "Local inválido (até 120 caracteres).");
  const observacao = lerTextoOpcional(corpo.observacao, 500);
  if (observacao === undefined) return falha(400, "Observação inválida (até 500 caracteres).");
  try {
    const atualizou = await atualizarEquipamentoProvedor(db, {
      tenantId: identidade.tenantId,
      id,
      identificacao,
      nome,
      tipo: tipoBruto as string,
      endereco,
      local,
      observacao,
      agora: agoraIso(),
    });
    if (!atualizou) return falha(404, "Equipamento não encontrado.");
  } catch {
    return falha(409, "Já existe um equipamento com esta identificação.");
  }
  return {
    ok: true,
    equipamento: { id, identificacao, nome, tipo: tipoBruto as string, endereco, local, observacao },
  };
}

export async function excluirEquipamentoDoTenant(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!Number.isInteger(id) || id <= 0) return falha(400, "Equipamento inválido.");
  const equipamento = await buscarEquipamentoProvedor(db, id, identidade.tenantId);
  if (!equipamento) return falha(404, "Equipamento não encontrado.");
  if ((await contarColetasDoEquipamento(db, identidade.tenantId, id)) > 0) {
    return falha(409, "Há coletas usando este equipamento; aguarde ou remova-as antes.");
  }
  const excluiu = await excluirEquipamentoProvedor(db, identidade.tenantId, id);
  if (!excluiu) return falha(404, "Equipamento não encontrado.");
  return { ok: true };
}

export async function solicitarColeta(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; duplicado: boolean; coleta: ColetaResumo } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const identificacaoCliente =
    lerTextoOpcional(corpo.identificacaoCliente, 120) ?? chamado.codigoContrato;
  if (!identificacaoCliente) {
    return falha(400, "Informe a identificação do equipamento do cliente (contrato, serial ou MAC).");
  }

  let provedorId: number | null = null;
  let provedorIdentificacao: string | null = null;
  if (corpo.equipamentoProvedorId !== undefined && corpo.equipamentoProvedorId !== null && corpo.equipamentoProvedorId !== "") {
    const idNum = Number(corpo.equipamentoProvedorId);
    if (!Number.isInteger(idNum) || idNum < 1) {
      return falha(400, "Equipamento do provedor inválido.");
    }
    const provedor = await buscarEquipamentoProvedor(db, idNum, identidade.tenantId);
    if (!provedor) return falha(404, "Equipamento do provedor não encontrado.");
    provedorId = provedor.id;
    provedorIdentificacao = provedor.identificacao;
  }

  const existente = await buscarColetaPendenteMesma(
    db,
    identidade.tenantId,
    chamadoId,
    identificacaoCliente,
    provedorId,
  );
  if (existente) return { ok: true, duplicado: true, coleta: resumoColeta(existente) };

  const id = await inserirColetaTecnica(db, {
    tenantId: identidade.tenantId,
    chamadoId,
    identificacaoCliente,
    equipamentoProvedorId: provedorId,
    equipamentoProvedorIdentificacao: provedorIdentificacao,
    solicitadoPor: identidade.email,
    agora: agoraIso(),
  });
  return {
    ok: true,
    duplicado: false,
    coleta: {
      id,
      identificacaoCliente,
      equipamentoProvedorId: provedorId,
      equipamentoProvedor: provedorIdentificacao,
      status: "pendente",
      solicitadoPor: identidade.email,
      criadaEm: agoraIso(),
      concluidaEm: null,
      erro: null,
      resultado: null,
    },
  };
}

export async function listarColetas(
  db: D1Database,
  identidade: Identidade | null,
  chamadoId: number,
): Promise<{ ok: true; coletas: ColetaResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
  if (!chamado) return falha(404, "Chamado não encontrado.");
  const lista = await listarColetasDoChamado(db, chamadoId, identidade.tenantId);
  return { ok: true, coletas: lista.map(resumoColeta) };
}

/** Lado do coletor (tenant já resolvido pelo segredo no handler). */
export async function listarPendentesParaColetor(
  db: D1Database,
  tenantId: number,
): Promise<{ ok: true; coletas: unknown[] }> {
  const lista = await listarColetasPendentes(db, tenantId);
  return {
    ok: true,
    coletas: lista.map((c) => ({
      id: c.id,
      chamadoId: c.chamado_id,
      identificacaoCliente: c.identificacao_cliente,
      equipamentoProvedorId: c.equipamento_provedor_id,
      equipamentoProvedorIdentificacao: c.equipamento_provedor_identificacao,
      provedor: c.equipamento_provedor_id
        ? {
            nome: c.provedor_nome,
            tipo: c.provedor_tipo,
            endereco: c.provedor_endereco,
          }
        : null,
      criadaEm: c.criada_em,
    })),
  };
}

export async function concluirColeta(
  db: D1Database,
  tenantId: number,
  coletaId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; id: number; status: "coletado" | "erro" } | Falha> {
  const atual = await buscarColetaTecnica(db, coletaId, tenantId);
  if (!atual) return falha(404, "Coleta não encontrada.");
  if (atual.status !== "pendente") return falha(409, "Esta coleta já foi concluída.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  if (typeof corpo.sucesso !== "boolean") {
    return falha(400, "Informe sucesso (true/false).");
  }
  const erroTexto = lerTextoOpcional(corpo.erro, 500);
  if (erroTexto === undefined) return falha(400, "Erro inválido (até 500 caracteres).");

  let resultadoJson: string | null = null;
  if (corpo.sucesso) {
    const resultado = corpo.resultado;
    if (resultado === null || resultado === undefined || typeof resultado !== "object") {
      return falha(400, "Informe o resultado da coleta (objeto).");
    }
    resultadoJson = JSON.stringify(resultado);
  }
  const status = corpo.sucesso ? "coletado" : "erro";
  await concluirColetaTecnica(db, coletaId, tenantId, {
    status,
    resultadoJson,
    erro: corpo.sucesso ? null : (erroTexto ?? "Coleta falhou no equipamento."),
    agora: agoraIso(),
  });
  return { ok: true, id: coletaId, status };
}

/**
 * Telemetria externa (Sprint 4): sistema do provedor/ACS empurra dados
 * técnicos de um equipamento do cliente (coleta concluída na hora,
 * associada opcionalmente a um chamado/equipamento do provedor).
 */
export async function registrarTelemetriaExterna(
  db: D1Database,
  tenantId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; id: number; status: "coletado" } | Falha> {
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const identificacaoCliente = lerTextoOpcional(corpo.identificacaoCliente, 120);
  if (!identificacaoCliente) {
    return falha(400, "Informe a identificação do equipamento do cliente.");
  }
  if (corpo.resultado === null || typeof corpo.resultado !== "object" || Array.isArray(corpo.resultado)) {
    return falha(400, "Informe o resultado da telemetria (objeto).");
  }
  let provedorId: number | null = null;
  let provedorIdent: string | null = null;
  if (corpo.equipamentoProvedorId !== undefined && corpo.equipamentoProvedorId !== null && corpo.equipamentoProvedorId !== "") {
    const gid = Number(corpo.equipamentoProvedorId);
    if (!Number.isInteger(gid) || gid < 1) return falha(400, "Equipamento do provedor inválido.");
    const prov = await buscarEquipamentoProvedor(db, gid, tenantId);
    if (!prov) return falha(404, "Equipamento do provedor não encontrado.");
    provedorId = gid;
    provedorIdent = prov.identificacao;
  }
  let chamadoId: number | null = null;
  if (corpo.chamadoId !== undefined && corpo.chamadoId !== null && corpo.chamadoId !== "") {
    const cid = Number(corpo.chamadoId);
    if (!Number.isInteger(cid) || cid < 1) return falha(400, "Chamado inválido.");
    const chamado = await buscarChamadoPorId(db, cid, tenantId);
    if (!chamado) return falha(404, "Chamado não encontrado.");
    chamadoId = cid;
  }
  const agora = agoraIso();
  const id = await inserirColetaTecnica(db, {
    tenantId,
    chamadoId,
    identificacaoCliente,
    equipamentoProvedorId: provedorId,
    equipamentoProvedorIdentificacao: provedorIdent,
    solicitadoPor: "telemetria-externa",
    agora,
  });
  await concluirColetaTecnica(db, id, tenantId, {
    status: "coletado",
    resultadoJson: JSON.stringify(corpo.resultado),
    erro: null,
    agora,
  });
  return { ok: true, id, status: "coletado" };
}
