import { describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import {
  ErroAsaas,
  configAsaasDoEnv,
  criarAssinaturaAsaas,
  criarClienteAsaas,
  listarCobrancasDaAssinatura,
} from "./asaas-client";

function fetchQue(resposta: unknown, status = 200) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const impl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    chamadas.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(resposta), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { impl, chamadas };
}

const CFG = (impl: typeof fetch) => ({
  apiKey: "chave-teste",
  baseUrl: "https://asaas.ex/v3",
  fetchImpl: impl,
});

describe("configAsaasDoEnv", () => {
  it("sem API key desliga; com key usa produção por padrão e normaliza a URL", () => {
    expect(configAsaasDoEnv({} as Env)).toBeNull();
    expect(configAsaasDoEnv({ ASAAS_API_KEY: "k" } as Env)).toEqual({
      apiKey: "k",
      baseUrl: "https://api.asaas.com/v3",
    });
    expect(
      configAsaasDoEnv({
        ASAAS_API_KEY: "k",
        ASAAS_API_URL: "https://api-sandbox.asaas.com/v3/",
      } as Env),
    ).toEqual({ apiKey: "k", baseUrl: "https://api-sandbox.asaas.com/v3" });
  });
});

describe("cliente Asaas", () => {
  it("cria cliente e assinatura mensal com externalReference do tenant", async () => {
    const { impl, chamadas } = fetchQue({ id: "cus_1" });
    const cliente = await criarClienteAsaas(CFG(impl), {
      nome: "Provedor X",
      email: "cli@ex.com",
      cpfCnpj: "12345678909",
      externalReference: "tenant:7",
    });
    expect(cliente.id).toBe("cus_1");
    expect(chamadas[0].url).toBe("https://asaas.ex/v3/customers");
    const headers = chamadas[0].init.headers as Record<string, string>;
    expect(headers.access_token).toBe("chave-teste");
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
      name: "Provedor X",
      email: "cli@ex.com",
      cpfCnpj: "12345678909",
      externalReference: "tenant:7",
    });

    const { impl: impl2, chamadas: chamadas2 } = fetchQue({ id: "sub_1" });
    await criarAssinaturaAsaas(CFG(impl2), {
      customer: "cus_1",
      valor: 199,
      vencimento: "2026-12-10",
      formaPagamento: "PIX",
      descricao: "NetLens Provedor X",
      externalReference: "tenant:7",
    });
    expect(chamadas2[0].url).toBe("https://asaas.ex/v3/subscriptions");
    expect(JSON.parse(String(chamadas2[0].init.body))).toMatchObject({
      customer: "cus_1",
      billingType: "PIX",
      value: 199,
      nextDueDate: "2026-12-10",
      cycle: "MONTHLY",
    });
  });

  it("lista cobranças da assinatura (GET com subscription codificada)", async () => {
    const { impl, chamadas } = fetchQue({
      data: [{ id: "pay_1", status: "PENDING", dueDate: "2026-12-10", invoiceUrl: "https://x/1" }],
    });
    const lista = await listarCobrancasDaAssinatura(CFG(impl), "sub_1");
    expect(lista).toHaveLength(1);
    expect(chamadas[0].url).toBe("https://asaas.ex/v3/payments?subscription=sub_1");
    expect(chamadas[0].init.method).toBe("GET");
  });

  it("erro da API vira ErroAsaas com a descrição do Asaas", async () => {
    const { impl } = fetchQue({ errors: [{ description: "CPF/CNPJ inválido" }] }, 400);
    await expect(
      criarClienteAsaas(CFG(impl), { nome: "X", email: "x@y", externalReference: "tenant:1" }),
    ).rejects.toMatchObject({ name: "ErroAsaas", status: 400, message: "Asaas: CPF/CNPJ inválido" });
    await expect(
      criarClienteAsaas(CFG(impl), { nome: "X", email: "x@y", externalReference: "tenant:1" }),
    ).rejects.toBeInstanceOf(ErroAsaas);
  });
});
