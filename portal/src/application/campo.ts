import {
  anexarFotoRegistro,
  buscarContratos as buscarContratosRepo,
  buscarRegistroCampo,
  buscarRegistroPorClientUuid,
  buscarUltimaColetaDoContrato,
  decidirRegistroCampo,
  inserirRegistroCampo,
  listarChamadosDoContrato,
  listarRegistrosPorStatus,
  listarVisitasDoContrato,
  type RegistroCampoRow,
} from "../infra/campo-repository";
import { buscarChamadoPorId } from "../infra/chamado-repository";
import { atualizarStatusVisita, buscarVisita } from "../infra/visita-repository";
import { MAX_FOTO_BYTES } from "../config";
import { agoraIso } from "../util";
import type { Identidade } from "./identidade";
import { CODIGO_CONTRATO_REGEX, lerTextoOpcional } from "./validacao";

/**
 * Registros de campo (Fase E2): o técnico coleta offline no aparelho e
 * sincroniza; o registro nasce 'pendente' e só é oficial após aprovação
 * (ou rejeição) do atendente. Envio idempotente por client_uuid.
 */

export interface RegistroCampoResumo {
  id: number;
  clientUuid: string;
  codigoContrato: string;
  tipo: string;
  leitura: string | null;
  observacao: string | null;
  status: string;
  criadoEm: string;
  chamadoId: number | null;
  protocolo: string | null;
  visitaId: number | null;
  resultado: string | null;
  motivoNaoProdutiva: string | null;
  servicoExecutado: string | null;
  sinalAntesDbm: number | null;
  sinalDepoisDbm: number | null;
  losAceso: string | null;
  modeloEquipamento: string | null;
  serialEquipamento: string | null;
  serialRetirado: string | null;
  clientePresente: boolean | null;
  downloadLocalMbps: number | null;
  uploadLocalMbps: number | null;
  proximaAcao: string | null;
  iniciadoEm: string | null;
  concluidoEm: string | null;
  foto: boolean;
}

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

function resumo(r: RegistroCampoRow): RegistroCampoResumo {
  return {
    id: r.id,
    clientUuid: r.client_uuid,
    codigoContrato: r.codigo_contrato,
    tipo: r.tipo,
    leitura: r.leitura,
    observacao: r.observacao,
    status: r.status,
    criadoEm: r.criado_em,
    chamadoId: r.chamado_id,
    protocolo: r.protocolo ?? null,
    visitaId: r.visita_id,
    resultado: r.resultado,
    motivoNaoProdutiva: r.motivo_nao_produtiva,
    servicoExecutado: r.servico_executado,
    sinalAntesDbm: r.sinal_antes_dbm,
    sinalDepoisDbm: r.sinal_depois_dbm,
    losAceso: r.los_aceso,
    modeloEquipamento: r.modelo_equipamento,
    serialEquipamento: r.serial_equipamento,
    serialRetirado: r.serial_retirado,
    clientePresente: r.cliente_presente === null ? null : r.cliente_presente === 1,
    downloadLocalMbps: r.download_local_mbps,
    uploadLocalMbps: r.upload_local_mbps,
    proximaAcao: r.proxima_acao,
    iniciadoEm: r.iniciado_em,
    concluidoEm: r.concluido_em,
    foto: !!r.foto_r2_key,
  };
}

export const RESULTADOS_CAMPO = ["realizada", "parcial", "nao_produtiva"] as const;

export const MOTIVOS_NAO_PRODUTIVA = [
  "cliente_ausente",
  "acesso_impossivel",
  "endereco_nao_localizado",
  "falta_material",
  "aguardando_rede",
  "recusa_cliente",
  "condicoes_inseguras",
  "outro",
] as const;

type FalhaLeitura = { ok: false; erro: string };

function lerInteiroOpcional(
  v: unknown,
  min: number,
  max: number,
): number | null | FalhaLeitura {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) return { ok: false, erro: "valor inválido" };
  return n;
}

function lerDecimalOpcional(v: unknown, min: number, max: number): number | null | FalhaLeitura {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return { ok: false, erro: "valor inválido" };
  return Math.round(n * 10) / 10;
}

function lerIsoOpcional(v: unknown): string | null | FalhaLeitura {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") return { ok: false, erro: "data inválida" };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { ok: false, erro: "data inválida" };
  return d.toISOString();
}

function ehFalhaLeitura(v: unknown): v is FalhaLeitura {
  return typeof v === "object" && v !== null && (v as { ok?: unknown }).ok === false;
}

const TIPOS_CAMPO = ["visita", "instalacao", "medicao", "outra"] as const;

export async function registrarCampo(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<
  { ok: true; duplicado: boolean; registro: RegistroCampoResumo } | Falha
> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const clientUuid = typeof corpo.clientUuid === "string" ? corpo.clientUuid.trim() : "";
  if (!/^[A-Za-z0-9-]{8,80}$/.test(clientUuid)) {
    return falha(400, "clientUuid inválido.");
  }
  const codigoContrato = String(corpo.codigoContrato ?? "").trim();
  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return falha(400, "Código do contrato inválido.");
  }
  const tipoBruto = corpo.tipo === undefined || corpo.tipo === "" ? "visita" : corpo.tipo;
  if (!(TIPOS_CAMPO as readonly string[]).includes(tipoBruto as string)) {
    return falha(400, "Tipo de registro de campo inválido.");
  }
  const leitura = lerTextoOpcional(corpo.leitura, 120);
  if (leitura === undefined) return falha(400, "Leitura inválida (até 120 caracteres).");
  const observacao = lerTextoOpcional(corpo.observacao, 500);
  if (observacao === undefined) return falha(400, "Observação inválida (até 500 caracteres).");

  // ---- Fase 1: atendimento guiado (vínculo, resultado, equipamento) ----
  const chamadoId = lerInteiroOpcional(corpo.chamadoId, 1, 2_147_483_647);
  if (ehFalhaLeitura(chamadoId)) return falha(400, "Chamado inválido.");
  const visitaId = lerInteiroOpcional(corpo.visitaId, 1, 2_147_483_647);
  if (ehFalhaLeitura(visitaId)) return falha(400, "Visita inválida.");
  if (chamadoId !== null) {
    const chamado = await buscarChamadoPorId(db, chamadoId, identidade.tenantId);
    if (!chamado) return falha(400, "Chamado não encontrado para este provedor.");
  }
  if (visitaId !== null) {
    const visita = await buscarVisita(db, visitaId, identidade.tenantId);
    if (!visita) return falha(400, "Visita não encontrada para este provedor.");
    if (chamadoId !== null && visita.chamado_id !== chamadoId) {
      return falha(400, "A visita selecionada pertence a outro chamado.");
    }
  }

  const resultadoBruto = corpo.resultado === undefined || corpo.resultado === "" ? null : corpo.resultado;
  if (
    resultadoBruto !== null &&
    !(RESULTADOS_CAMPO as readonly string[]).includes(resultadoBruto as string)
  ) {
    return falha(400, "Resultado da visita inválido.");
  }
  const resultado = resultadoBruto as string | null;
  const motivoBruto =
    corpo.motivoNaoProdutiva === undefined || corpo.motivoNaoProdutiva === ""
      ? null
      : corpo.motivoNaoProdutiva;
  if (resultado === "nao_produtiva") {
    if (!(MOTIVOS_NAO_PRODUTIVA as readonly string[]).includes(motivoBruto as string)) {
      return falha(400, "Informe o motivo da visita não produtiva.");
    }
  } else if (motivoBruto !== null) {
    return falha(400, "Motivo de visita não produtiva só vale quando o resultado é não produtiva.");
  }
  const motivoNaoProdutiva = resultado === "nao_produtiva" ? (motivoBruto as string) : null;

  const servicoExecutado = lerTextoOpcional(corpo.servicoExecutado, 120);
  if (servicoExecutado === undefined) return falha(400, "Serviço executado inválido (até 120 caracteres).");
  const proximaAcao = lerTextoOpcional(corpo.proximaAcao, 200);
  if (proximaAcao === undefined) return falha(400, "Próxima ação inválida (até 200 caracteres).");
  const modeloEquipamento = lerTextoOpcional(corpo.modeloEquipamento, 80);
  if (modeloEquipamento === undefined) return falha(400, "Modelo do equipamento inválido (até 80 caracteres).");
  const serialEquipamento = lerTextoOpcional(corpo.serialEquipamento, 80);
  if (serialEquipamento === undefined) return falha(400, "Serial do equipamento inválido (até 80 caracteres).");
  const serialRetirado = lerTextoOpcional(corpo.serialRetirado, 80);
  if (serialRetirado === undefined) return falha(400, "Serial retirado inválido (até 80 caracteres).");

  const sinalAntesDbm = lerDecimalOpcional(corpo.sinalAntesDbm, -60, 20);
  if (ehFalhaLeitura(sinalAntesDbm)) return falha(400, "Sinal antes inválido (dBm entre -60 e 20).");
  const sinalDepoisDbm = lerDecimalOpcional(corpo.sinalDepoisDbm, -60, 20);
  if (ehFalhaLeitura(sinalDepoisDbm)) return falha(400, "Sinal depois inválido (dBm entre -60 e 20).");

  const losBruto = corpo.losAceso === undefined || corpo.losAceso === "" ? null : corpo.losAceso;
  if (losBruto !== null && losBruto !== "sim" && losBruto !== "nao") {
    return falha(400, "LOS aceso deve ser sim ou nao.");
  }

  let clientePresente: boolean | null = null;
  if (corpo.clientePresente !== undefined && corpo.clientePresente !== null && corpo.clientePresente !== "") {
    if (typeof corpo.clientePresente !== "boolean") {
      return falha(400, "Cliente presente deve ser true ou false.");
    }
    clientePresente = corpo.clientePresente;
  }

  const downloadLocalMbps = lerInteiroOpcional(corpo.downloadLocalMbps, 0, 100000);
  if (ehFalhaLeitura(downloadLocalMbps)) return falha(400, "Download local inválido (Mbps entre 0 e 100000).");
  const uploadLocalMbps = lerInteiroOpcional(corpo.uploadLocalMbps, 0, 100000);
  if (ehFalhaLeitura(uploadLocalMbps)) return falha(400, "Upload local inválido (Mbps entre 0 e 100000).");

  const iniciadoEm = lerIsoOpcional(corpo.iniciadoEm);
  if (ehFalhaLeitura(iniciadoEm)) return falha(400, "Horário de início inválido.");
  const concluidoEm = lerIsoOpcional(corpo.concluidoEm);
  if (ehFalhaLeitura(concluidoEm)) return falha(400, "Horário de conclusão inválido.");

  const existente = await buscarRegistroPorClientUuid(db, identidade.tenantId, clientUuid);
  if (existente) return { ok: true, duplicado: true, registro: resumo(existente) };

  const agora = agoraIso();
  try {
    const id = await inserirRegistroCampo(db, {
      tenantId: identidade.tenantId,
      clientUuid,
      codigoContrato,
      tipo: tipoBruto as string,
      leitura,
      observacao,
      chamadoId,
      visitaId,
      resultado,
      motivoNaoProdutiva,
      servicoExecutado,
      sinalAntesDbm,
      sinalDepoisDbm,
      losAceso: losBruto as string | null,
      modeloEquipamento,
      serialEquipamento,
      serialRetirado,
      clientePresente,
      downloadLocalMbps,
      uploadLocalMbps,
      proximaAcao,
      iniciadoEm,
      concluidoEm,
      agora,
    });
    return {
      ok: true,
      duplicado: false,
      registro: {
        id,
        clientUuid,
        codigoContrato,
        tipo: tipoBruto as string,
        leitura,
        observacao,
        status: "pendente",
        criadoEm: agora,
        chamadoId,
        protocolo: null,
        visitaId,
        resultado,
        motivoNaoProdutiva,
        servicoExecutado,
        sinalAntesDbm,
        sinalDepoisDbm,
        losAceso: losBruto as string | null,
        modeloEquipamento,
        serialEquipamento,
        serialRetirado,
        clientePresente,
        downloadLocalMbps,
        uploadLocalMbps,
        proximaAcao,
        iniciadoEm,
        concluidoEm,
        foto: false,
      },
    };
  } catch {
    // Corrida de sincronização: outro envio com o mesmo UUID venceu.
    const corrida = await buscarRegistroPorClientUuid(db, identidade.tenantId, clientUuid).catch(
      () => null,
    );
    if (corrida) return { ok: true, duplicado: true, registro: resumo(corrida) };
    return falha(500, "Não foi possível registrar o atendimento de campo.");
  }
}

export async function listarPendentesDeCampo(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; registros: RegistroCampoResumo[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const lista = await listarRegistrosPorStatus(db, identidade.tenantId, "pendente");
  return { ok: true, registros: lista.map(resumo) };
}

export async function decidirRegistroDeCampo(
  db: D1Database,
  identidade: Identidade | null,
  id: number,
  decisao: "aprovar" | "rejeitar",
): Promise<{ ok: true; id: number; status: "aprovado" | "rejeitado" } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const atual = await buscarRegistroCampo(db, id, identidade.tenantId);
  if (!atual) return falha(404, "Registro de campo não encontrado.");
  if (atual.status !== "pendente") {
    return falha(409, "Este registro já foi decidido.");
  }
  const status = decisao === "aprovar" ? "aprovado" : "rejeitado";
  await decidirRegistroCampo(db, id, identidade.tenantId, status, identidade.email, agoraIso());
  // Aprovação fecha o ciclo da visita agendada vinculada (best-effort):
  // realizada/parcial conclui; não produtiva cancela (não houve serviço).
  if (status === "aprovado" && atual.visita_id !== null && atual.resultado !== null) {
    const novoStatus = atual.resultado === "nao_produtiva" ? "cancelada" : "concluida";
    await atualizarStatusVisita(db, atual.visita_id, identidade.tenantId, novoStatus, agoraIso()).catch(
      () => undefined,
    );
  }
  return { ok: true, id, status };
}

// ---- Contexto do contrato (tela de campo guiada, Fase 1) ----

export interface ContextoContrato {
  codigoContrato: string;
  chamados: {
    id: number;
    protocolo: string;
    status: string;
    prioridade: string;
    tecnologia: string;
    tipo: string;
    criadoEm: string;
    prazoAtendimentoEm: string | null;
  }[];
  visitas: {
    id: number;
    chamadoId: number;
    protocolo: string | null;
    tecnico: string;
    janelaInicio: string;
    janelaFim: string;
    status: string;
  }[];
  ultimaColeta: {
    status: string;
    resultado: unknown;
    equipamentoProvedor: string | null;
    criadoEm: string;
  } | null;
}

export async function contextoDoContrato(
  db: D1Database,
  identidade: Identidade | null,
  codigoContratoBruto: string,
): Promise<{ ok: true; contexto: ContextoContrato } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const codigoContrato = codigoContratoBruto.trim();
  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return falha(400, "Código do contrato inválido.");
  }
  const tenantId = identidade.tenantId;
  const [chamados, visitas, ultima] = await Promise.all([
    listarChamadosDoContrato(db, tenantId, codigoContrato),
    listarVisitasDoContrato(db, tenantId, codigoContrato),
    buscarUltimaColetaDoContrato(db, tenantId, codigoContrato),
  ]);
  let resultado: unknown = null;
  if (ultima?.resultado_json) {
    try {
      resultado = JSON.parse(ultima.resultado_json) as unknown;
    } catch {
      resultado = ultima.resultado_json;
    }
  }
  return {
    ok: true,
    contexto: {
      codigoContrato,
      chamados: chamados.map((c) => ({
        id: c.id,
        protocolo: c.protocolo,
        status: c.status,
        prioridade: c.prioridade,
        tecnologia: c.tecnologia,
        tipo: c.tipo,
        criadoEm: c.criado_em,
        prazoAtendimentoEm: c.prazo_atendimento_em,
      })),
      visitas: visitas.map((v) => ({
        id: v.id,
        chamadoId: v.chamado_id,
        protocolo: v.protocolo,
        tecnico: v.tecnico,
        janelaInicio: v.janela_inicio,
        janelaFim: v.janela_fim,
        status: v.status,
      })),
      ultimaColeta: ultima
        ? {
            status: ultima.status,
            resultado,
            equipamentoProvedor: ultima.equipamento_provedor_identificacao,
            criadoEm: ultima.criado_em,
          }
        : null,
    },
  };
}

export async function buscarContratosCampo(
  db: D1Database,
  identidade: Identidade | null,
  buscaBruta: string,
): Promise<{ ok: true; contratos: { codigo: string; totalChamados: number; ultimoEm: string }[] } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const busca = buscaBruta.trim().slice(0, 64);
  const contratos = await buscarContratosRepo(db, identidade.tenantId, busca);
  return { ok: true, contratos };
}

// ---- Foto do equipamento (Fase 2): JPEG reduzido no aparelho ----

/** Foto reduzida no cliente deve ser JPEG (canvas.toBlob). Confere o magic. */
function ehJpeg(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9
  );
}

export interface FotosPort {
  put(
    chave: string,
    valor: ArrayBuffer | Uint8Array,
    opcoes?: { httpMetadata?: { contentType: string } },
  ): Promise<unknown>;
  get(chave: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

/**
 * Recebe a foto do equipamento de um registro já sincronizado: valida
 * JPEG/tamanho, guarda no R2 e liga a chave ao registro (a fila de
 * aprovação passa a mostrar "Ver foto").
 */
export async function receberFotoCampo(
  db: D1Database,
  photos: FotosPort,
  identidade: Identidade | null,
  entrada: { clientUuid: string; bytes: ArrayBuffer },
): Promise<{ ok: true; chave: string } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (!/^[A-Za-z0-9-]{8,80}$/.test(entrada.clientUuid)) {
    return falha(400, "clientUuid inválido.");
  }
  if (entrada.bytes.byteLength === 0) return falha(400, "Foto vazia.");
  if (entrada.bytes.byteLength > MAX_FOTO_BYTES) {
    return falha(400, "Foto muito grande. Tire outra foto (ela é reduzida automaticamente).");
  }
  if (!ehJpeg(new Uint8Array(entrada.bytes))) {
    return falha(400, "Foto inválida: esperado JPEG.");
  }
  const registro = await buscarRegistroPorClientUuid(db, identidade.tenantId, entrada.clientUuid);
  if (!registro) {
    return falha(404, "Registro ainda não sincronizado. Sincronize o registro antes da foto.");
  }
  const chave = `campo/${identidade.tenantId}/${entrada.clientUuid}.jpg`;
  try {
    await photos.put(chave, entrada.bytes, {
      httpMetadata: { contentType: "image/jpeg" },
    });
  } catch {
    return falha(500, "Não foi possível guardar a foto. Tente sincronizar de novo.");
  }
  await anexarFotoRegistro(db, identidade.tenantId, entrada.clientUuid, chave);
  return { ok: true, chave };
}

/** Bytes da foto de um registro (para o atendente conferir na aprovação). */
export async function obterFotoCampo(
  db: D1Database,
  photos: FotosPort,
  identidade: Identidade | null,
  registroId: number,
): Promise<{ ok: true; bytes: ArrayBuffer } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  const registro = await buscarRegistroCampo(db, registroId, identidade.tenantId);
  if (!registro) return falha(404, "Registro não encontrado.");
  if (!registro.foto_r2_key) return falha(404, "Este registro não tem foto.");
  const objeto = await photos.get(registro.foto_r2_key).catch(() => null);
  if (!objeto) return falha(404, "Foto não encontrada no armazenamento.");
  return { ok: true, bytes: await objeto.arrayBuffer() };
}
