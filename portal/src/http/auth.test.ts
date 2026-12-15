import { describe, expect, it } from "vitest";
import { exigirAtendente } from "./auth";
import type { Env } from "../env";

function envParcial(valores: Record<string, unknown>): Env {
  return valores as unknown as Env;
}

function requisicao(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/atendimento/api/chamados", { headers });
}

/** DB mínimo: prepare().bind().first() devolve a linha dada (ou null). */
function envComLinha(linha: Record<string, unknown> | null): Env {
  return envParcial({
    DB: {
      prepare: () => ({
        bind: () => ({
          first: async () => linha,
          run: async () => ({}),
        }),
      }),
    },
  });
}

describe("exigirAtendente (fail-closed)", () => {
  it("produção sem sessão, sem header do Access e sem DEV_MODE -> 401", async () => {
    const resposta = await exigirAtendente(requisicao(), envParcial({}));
    expect(resposta?.status).toBe(401);
    expect(await resposta?.json()).toMatchObject({
      erro: expect.stringContaining("Não autenticado"),
    });
  });

  it("Access com e-mail cadastrado e ativo -> libera", async () => {
    const resposta = await exigirAtendente(
      requisicao({ "CF-Access-Authenticated-User-Email": "atendente@provedor.exemplo" }),
      envComLinha({
        id: 1,
        nome: "Atendente Um",
        email: "atendente@provedor.exemplo",
        papel: "atendente",
      }),
    );
    expect(resposta).toBeNull();
  });

  it("Access com e-mail NÃO cadastrado -> 401", async () => {
    const resposta = await exigirAtendente(
      requisicao({ "CF-Access-Authenticated-User-Email": "desconhecido@provedor.exemplo" }),
      envComLinha(null),
    );
    expect(resposta?.status).toBe(401);
  });

  it("DEV_MODE=1 (só local) -> libera sem header", async () => {
    const resposta = await exigirAtendente(requisicao(), envParcial({ DEV_MODE: "1" }));
    expect(resposta).toBeNull();
  });
});
