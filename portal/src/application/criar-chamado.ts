import {
  buscarChamadoAbertoPorContrato,
  inserirChamado,
  type ChamadoAbertoResumo,
} from "../infra/chamado-write-repository";
import {
  PRIORIDADES,
  agoraIso,
  horasPorPrioridade,
  gerarProtocolo,
  gerarToken,
  hashToken,
  isoDaquiPorHoras,
  prazoSlaIso,
} from "../util";
import {
  CODIGO_CONTRATO_REGEX,
  TIPOS_CHAMADO,
  TOKEN_VALIDADE_HORAS,
  lerTextoOpcional,
  normalizarTags,
} from "./validacao";
import { listarCategorias } from "../infra/categoria-repository";
import { prazoComHorarioComercial, type ConfigSla } from "./sla";

/**
 * Caso de uso: criar chamado (link do cliente).
 *
 * Validação e a política de retry de protocolo moram aqui; o handler HTTP
 * só traduz Request/Response, resolve a identidade (via `resolverEmail`,
 * chamado no mesmo ponto em que o código original consultava a sessão)
 * e registra a auditoria depois do sucesso.
 */

export type ResultadoCriarChamado =
  | {
      ok: true;
      id: number;
      protocolo: string;
      codigoContrato: string;
      tecnologia: string;
      planoDownloadMbps: number | null;
      bairro: string | null;
      responsavel: string | null;
      prioridade: string;
      prazoAtendimentoEm: string;
      criadoEm: string;
      token: string;
      avisoDuplicidade: ChamadoAbertoResumo | null;
      tipo: string;
      categoria: string | null;
      subcategoria: string | null;
      tags: string[];
    }
  | { ok: false; status: 400 | 500; erro: string };

function falha(status: 400 | 500, erro: string): ResultadoCriarChamado {
  return { ok: false, status, erro };
}

export async function criarChamado(
  db: D1Database,
  entrada: unknown,
  resolverEmailResponsavel: () => Promise<string | null>,
  tenantId: number,
  slaConfig: ConfigSla | null = null,
): Promise<ResultadoCriarChamado> {
  const dados = entrada as Record<string, unknown>;
  const codigoContrato = String(dados.codigoContrato ?? "").trim();
  const tecnologia = String(dados.tecnologia ?? "").trim();
  const planoBruto = dados.planoDownloadMbps;

  if (!CODIGO_CONTRATO_REGEX.test(codigoContrato)) {
    return falha(
      400,
      "Código do contrato inválido (use letras, números, ponto, hífen ou underscore; até 64 caracteres).",
    );
  }
  if (tecnologia !== "fibra" && tecnologia !== "radio") {
    return falha(400, "Tecnologia deve ser 'fibra' ou 'radio'.");
  }

  let planoDownloadMbps: number | null = null;
  if (planoBruto !== undefined && planoBruto !== null && planoBruto !== "") {
    const n = Number(planoBruto);
    if (!Number.isInteger(n) || n < 1 || n > 10000) {
      return falha(400, "Velocidade do plano deve ser um inteiro entre 1 e 10000 Mbps.");
    }
    planoDownloadMbps = n;
  }

  // Bairro é opcional, mas quando informado vira a chave geográfica dos
  // problemas (bolsões de LOS/queda). Texto curto, sem caracteres de controle.
  let bairro: string | null = null;
  const bairroBruto = dados.bairro;
  if (bairroBruto !== undefined && bairroBruto !== null && bairroBruto !== "") {
    if (typeof bairroBruto !== "string") {
      return falha(400, "Bairro inválido.");
    }
    const limpo = bairroBruto.trim();
    if (limpo.length < 1 || limpo.length > 80 || /[\u0000-\u001F\u007F]/.test(limpo)) {
      return falha(400, "Bairro inválido (até 80 caracteres).");
    }
    bairro = limpo;
  }

  const responsavelLido = lerTextoOpcional(dados.responsavel);
  if (responsavelLido === undefined) {
    return falha(400, "Responsável inválido (até 80 caracteres).");
  }
  const responsavel = responsavelLido ?? (await resolverEmailResponsavel());

  let prioridade: string = "normal";
  const prioridadeBruta = dados.prioridade;
  if (prioridadeBruta !== undefined && prioridadeBruta !== null && prioridadeBruta !== "") {
    if (
      typeof prioridadeBruta !== "string" ||
      !(PRIORIDADES as readonly string[]).includes(prioridadeBruta)
    ) {
      return falha(400, "Prioridade deve ser baixa, normal, alta ou urgente.");
    }
    prioridade = prioridadeBruta;
  }

  const tipoBrutoClass = dados.tipo === undefined || dados.tipo === "" ? "incidente" : dados.tipo;
  if (!(TIPOS_CHAMADO as readonly string[]).includes(tipoBrutoClass as string)) {
    return falha(400, "Tipo de chamado inválido (incidente, requisicao ou informacao).");
  }
  const tipo = tipoBrutoClass as string;
  const categoria = lerTextoOpcional(dados.categoria, 80);
  if (categoria === undefined) return falha(400, "Categoria inválida (até 80 caracteres).");
  const subcategoria = lerTextoOpcional(dados.subcategoria, 80);
  if (subcategoria === undefined) return falha(400, "Subcategoria inválida (até 80 caracteres).");
  const tags = normalizarTags(dados.tags);
  if (tags === undefined) return falha(400, "Tags inválidas (máx. 10, até 30 caracteres cada).");
  if (categoria) {
    const configuradas = await listarCategorias(db, tenantId).catch(() => []);
    if (
      configuradas.length > 0 &&
      !configuradas.some(
        (c) => c.categoria === categoria && c.subcategoria === (subcategoria ?? ""),
      )
    ) {
      return falha(400, "Categoria não cadastrada para este tenant.");
    }
  }

  const aberto = await buscarChamadoAbertoPorContrato(db, tenantId, codigoContrato).catch(
    () => null,
  );

  const token = gerarToken();
  const tokenHash = await hashToken(token);
  const agora = agoraIso();

  // Protocolo aleatório: em colisão (raríssima), tenta de novo.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const protocolo = gerarProtocolo();
    const prazoAtendimentoEm = slaConfig
      ? prazoComHorarioComercial(agora, horasPorPrioridade(prioridade), slaConfig)
      : prazoSlaIso(agora, prioridade);
    const idNovo = await inserirChamado(db, {
      tenantId,
      tipo,
      categoria,
      subcategoria,
      tagsJson: JSON.stringify(tags),
      protocolo,
      codigoContrato,
      tecnologia,
      planoDownloadMbps,
      bairro,
      responsavel,
      prioridade,
      prazoAtendimentoEm,
      tokenHash,
      tokenExpiraEm: isoDaquiPorHoras(TOKEN_VALIDADE_HORAS),
      agora,
    });
    if (idNovo !== null) {
      return {
        ok: true,
        id: idNovo,
        protocolo,
        codigoContrato,
        tecnologia,
        planoDownloadMbps,
        bairro,
        responsavel,
        prioridade,
        prazoAtendimentoEm,
        criadoEm: agora,
        token,
        avisoDuplicidade: aberto,
        tipo,
        categoria,
        subcategoria,
        tags,
      };
    }
  }
  return falha(500, "Não foi possível criar o chamado. Tente novamente.");
}
