import {
  buscarRegistroCampo,
  buscarRegistroPorClientUuid,
  decidirRegistroCampo,
  inserirRegistroCampo,
  listarRegistrosPorStatus,
  type RegistroCampoRow,
} from "../infra/campo-repository";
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
  };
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
  return { ok: true, id, status };
}
