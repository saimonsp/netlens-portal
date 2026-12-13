import { describe, expect, it } from "vitest";
import { exigirAtendente } from "./atendimento";
import type { Env } from "./env";

function envParcial(valores: Record<string, unknown>): Env {
  return valores as unknown as Env;
}

function requisicao(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/atendimento/api/chamados", { headers });
}

describe("exigirAtendente (fail-closed)", () => {
  it("produção sem header do Access e sem DEV_MODE -> 401", async () => {
    const resposta = exigirAtendente(requisicao(), envParcial({}));
    expect(resposta?.status).toBe(401);
    expect(await resposta?.json()).toMatchObject({
      erro: expect.stringContaining("Não autenticado"),
    });
  });

  it("produção com header do Access -> libera", () => {
    const resposta = exigirAtendente(
      requisicao({ "CF-Access-Authenticated-User-Email": "atendente@provedor.exemplo" }),
      envParcial({}),
    );
    expect(resposta).toBeNull();
  });

  it("DEV_MODE=1 (só local) -> libera sem header", () => {
    expect(exigirAtendente(requisicao(), envParcial({ DEV_MODE: "1" }))).toBeNull();
  });
});
