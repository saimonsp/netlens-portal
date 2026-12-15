import { buscarChamadoPorId } from "../infra/chamado-repository";
import {
  chamadoExiste,
  salvarFechamento as salvarFechamentoRepo,
} from "../infra/chamado-write-repository";
import { agoraIso } from "../util";

const CAUSAS_REAIS = [
  "FIBRA-01",
  "APAR-01",
  "ENTR-01",
  "WIFI-01",
  "WIFI-02",
  "RADIO-01",
  "INC-01",
  "outra",
  "nao_identificada",
] as const;
const RESUMO_AJUDOU = ["sim", "parcial", "nao"] as const;

/** Caso de uso: fechar (ou atualizar o fechamento de) um chamado. */
export type ResultadoFecharChamado =
  | {
      ok: true;
      chamadoId: number;
      causaReal: string;
      numeroMensagens: number;
      resumoAjudou: string;
      fechadoEm: string;
      confirmacaoDoCliente: boolean;
      finalizacaoMotivo: string | null;
    }
  | { ok: false; status: number; erro: string };

function falha(status: number, erro: string): ResultadoFecharChamado {
  return { ok: false, status, erro };
}

/**
 * `corpoValido=false` quando o handler não conseguiu ler o JSON: a
 * existência do chamado continua sendo checada antes (ordem histórica),
 * e só então o erro de corpo é devolvido. `resolverEmail` é chamado no
 * mesmo ponto em que o código original consultava a sessão (após a
 * validação, antes de gravar) — quem fechou vira o responsável.
 */
export async function fecharChamado(
  db: D1Database,
  chamadoId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
  resolverEmail: () => Promise<string | null>,
  tenantId: number,
): Promise<ResultadoFecharChamado> {
  if (!(await chamadoExiste(db, chamadoId, tenantId))) {
    return falha(404, "Chamado não encontrado.");
  }
  if (!entrada.corpoValido) {
    return falha(400, "Corpo inválido: esperado JSON.");
  }
  const corpoJson = entrada.corpo as Record<string, unknown>;

  const causaReal = String(corpoJson.causaReal ?? "");
  if (!(CAUSAS_REAIS as readonly string[]).includes(causaReal)) {
    return falha(400, "Causa real inválida.");
  }
  const numeroMensagens = Number(corpoJson.numeroMensagens);
  if (!Number.isInteger(numeroMensagens) || numeroMensagens < 0 || numeroMensagens > 100000) {
    return falha(400, "Número de mensagens deve ser um inteiro entre 0 e 100000.");
  }
  const resumoAjudou = String(corpoJson.resumoAjudou ?? "");
  if (!(RESUMO_AJUDOU as readonly string[]).includes(resumoAjudou)) {
    return falha(400, "Informe se o resumo ajudou: sim, parcial ou nao.");
  }

  // Finalizar exige a confirmação de resolução do cliente — ou
  // justificativa registrada do atendente para finalizar sem ela.
  const chamadoAtual = await buscarChamadoPorId(db, chamadoId, tenantId);
  const confirmado = chamadoAtual?.confirmacaoResolvido === true;
  const forcar = corpoJson.finalizarSemConfirmacao === true;
  const motivo =
    typeof corpoJson.motivoFinalizacao === "string" ? corpoJson.motivoFinalizacao.trim() : "";
  if (!confirmado && !(forcar && motivo.length >= 10)) {
    return falha(
      409,
      "Aguarde a confirmação do cliente de que o problema foi resolvido ou finalize com justificativa registrada (mín. 10 caracteres).",
    );
  }

  const agora = agoraIso();
  try {
    const email = await resolverEmail();
    await salvarFechamentoRepo(db, chamadoId, {
      tenantId,
      finalizacaoMotivo: confirmado ? null : motivo,
      causaReal,
      numeroMensagens,
      resumoAjudou,
      fechadoEm: agora,
      responsavel: email,
    });
  } catch {
    return falha(500, "Não foi possível salvar o fechamento.");
  }

  return {
    ok: true,
    chamadoId,
    causaReal,
    numeroMensagens,
    resumoAjudou,
    fechadoEm: agora,
    confirmacaoDoCliente: confirmado,
    finalizacaoMotivo: confirmado ? null : motivo,
  };
}
