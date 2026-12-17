import type { Env } from "../env";
import {
  apagarConfiguracao,
  buscarConfiguracoes,
  listarUltimosEventosGateway,
  resumoEventosGateway,
  salvarConfiguracao,
  type EventoGateway,
} from "../infra/config-repository";
import {
  CHAVES_ASAAS,
  ErroAsaas,
  carregarConfigAsaas,
  resolverConfigAsaas,
  testarConexaoAsaas,
} from "../infra/asaas-client";
import { contarTenantsComGateway } from "../infra/tenant-repository";
import { valorMensalDoPlano } from "./cobranca-asaas";
import type { Identidade } from "./identidade";
import { negarSeNaoAdminDaPlataforma } from "./tenants";
import { agoraIso } from "../util";

/**
 * Integrações da plataforma no painel /admin: mostra a saúde do Asaas
 * (o que está configurado, de onde vem, últimos eventos) e permite salvar
 * API key/token/URL no D1 (config_plataforma), com precedência sobre o env.
 * Segredos nunca voltam inteiros: só os 4 últimos caracteres.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

export interface CampoIntegracao {
  configurado: boolean;
  origem: "painel" | "ambiente" | null;
  /** Mascarado: "••••1234" (nunca o valor inteiro). */
  final: string | null;
}

export interface IntegracoesPlataforma {
  asaas: {
    ambiente: "sandbox" | "producao";
    apiUrl: string;
    apiKey: CampoIntegracao;
    webhookToken: CampoIntegracao;
    webhookUrl: string;
    /** Valor mensal do plano (R$) usado no checkout self-service. */
    planoValorMensal: number | null;
    tenantsComAssinatura: number;
    eventosRecebidos: number;
    ultimoEventoEm: string | null;
    eventos: EventoGateway[];
  };
}

function mascarar(valor: string | undefined): string | null {
  if (!valor) return null;
  return valor.length <= 4 ? "••••" : `••••${valor.slice(-4)}`;
}

function campo(dbValor: string | undefined, envValor: string | undefined): CampoIntegracao {
  const valor = dbValor || envValor;
  return {
    configurado: !!valor,
    origem: dbValor ? "painel" : envValor ? "ambiente" : null,
    final: mascarar(valor),
  };
}

async function montarIntegracoes(
  env: Env,
  origemUrl: string,
): Promise<IntegracoesPlataforma> {
  const config = await carregarConfigAsaas(env.DB);
  const apiUrl = (
    config.ASAAS_API_URL ||
    env.ASAAS_API_URL ||
    "https://api.asaas.com/v3"
  )
    .trim()
    .replace(/\/+$/, "");
  const eventos = await resumoEventosGateway(env.DB).catch(() => ({
    total: 0,
    ultimoRecebidoEm: null,
  }));
  return {
    asaas: {
      ambiente: apiUrl.includes("sandbox") ? "sandbox" : "producao",
      apiUrl,
      apiKey: campo(config.ASAAS_API_KEY, env.ASAAS_API_KEY),
      webhookToken: campo(config.ASAAS_WEBHOOK_TOKEN, env.ASAAS_WEBHOOK_TOKEN),
      webhookUrl: `${origemUrl.replace(/\/+$/, "")}/api/assinaturas/webhook/asaas`,
      planoValorMensal: await valorMensalDoPlano(env.DB),
      tenantsComAssinatura: await contarTenantsComGateway(env.DB).catch(() => 0),
      eventosRecebidos: eventos.total,
      ultimoEventoEm: eventos.ultimoRecebidoEm,
      eventos: await listarUltimosEventosGateway(env.DB).catch(() => []),
    },
  };
}

export async function obterIntegracoesPlataforma(
  env: Env,
  identidade: Identidade | null,
  origemUrl: string,
): Promise<{ ok: true; integracoes: IntegracoesPlataforma } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(env.DB, identidade);
  if (negado) return negado;
  return { ok: true, integracoes: await montarIntegracoes(env, origemUrl) };
}

export interface EntradaIntegracoes {
  corpoValido: boolean;
  corpo?: Record<string, unknown>;
}

export async function salvarIntegracoesPlataforma(
  env: Env,
  identidade: Identidade | null,
  origemUrl: string,
  entrada: EntradaIntegracoes,
): Promise<{ ok: true; integracoes: IntegracoesPlataforma } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(env.DB, identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo ?? {};
  const agora = agoraIso();

  const url = corpo.apiUrl;
  if (url !== undefined) {
    if (typeof url !== "string") return falha(400, "URL da API inválida.");
    const limpa = url.trim().replace(/\/+$/, "");
    if (limpa && !/^https:\/\/[^\s]+$/i.test(limpa)) {
      return falha(400, "URL da API deve começar com https://");
    }
    if (limpa) await salvarConfiguracao(env.DB, "ASAAS_API_URL", limpa, agora);
    else await apagarConfiguracao(env.DB, "ASAAS_API_URL");
  }

  const segredos: Array<[string, unknown]> = [
    ["ASAAS_API_KEY", corpo.apiKey],
    ["ASAAS_WEBHOOK_TOKEN", corpo.webhookToken],
  ];
  for (const [chave, valor] of segredos) {
    if (valor === undefined) continue;
    if (typeof valor !== "string") return falha(400, "Valor inválido.");
    const limpo = valor.trim();
    if (!limpo) continue; // vazio = mantém o atual
    if (limpo.length > 200) return falha(400, "Valor longo demais.");
    await salvarConfiguracao(env.DB, chave, limpo, agora);
  }

  if (corpo.planoValorMensal !== undefined) {
    const bruto = corpo.planoValorMensal;
    if (bruto === null || bruto === "") {
      await apagarConfiguracao(env.DB, "PLANO_VALOR_MENSAL");
    } else {
      const n = Number(bruto);
      if (!Number.isFinite(n) || n <= 0 || n > 100_000) {
        return falha(400, "Valor mensal do plano inválido.");
      }
      await salvarConfiguracao(env.DB, "PLANO_VALOR_MENSAL", String(Math.round(n * 100) / 100), agora);
    }
  }

  const limpar = Array.isArray(corpo.limpar) ? corpo.limpar : [];
  for (const chave of limpar) {
    if ((CHAVES_ASAAS as readonly string[]).includes(String(chave))) {
      await apagarConfiguracao(env.DB, String(chave));
    }
  }

  return { ok: true, integracoes: await montarIntegracoes(env, origemUrl) };
}

export async function testarConexaoAsaasPlataforma(
  env: Env,
  identidade: Identidade | null,
): Promise<{ ok: true; ambiente: "sandbox" | "producao" } | Falha> {
  const negado = await negarSeNaoAdminDaPlataforma(env.DB, identidade);
  if (negado) return negado;
  const cfg = await resolverConfigAsaas(env);
  if (!cfg) return falha(503, "Asaas não configurado (API key ausente).");
  try {
    await testarConexaoAsaas(cfg);
    return {
      ok: true,
      ambiente: cfg.baseUrl.includes("sandbox") ? "sandbox" : "producao",
    };
  } catch (e) {
    if (e instanceof ErroAsaas) return falha(502, e.message);
    return falha(502, "Falha ao falar com o Asaas.");
  }
}
