import { describe, expect, it } from "vitest";
import type { Env } from "../env";
import { webhookAssinatura } from "./assinatura";

function envParcial(valores: Record<string, unknown>): Env {
  return valores as unknown as Env;
}

function req(headers: Record<string, string> = {}, corpo = "{}"): Request {
  return new Request("http://localhost/api/assinaturas/webhook", {
    method: "POST",
    headers,
    body: corpo,
  });
}

describe("webhookAssinatura (gates)", () => {
  it("sem segredo configurado -> 503 (fail-closed)", async () => {
    const r = await webhookAssinatura(req(), envParcial({}));
    expect(r.status).toBe(503);
  });

  it("segredo errado -> 401", async () => {
    const r = await webhookAssinatura(
      req({ "x-assinatura-secret": "errado" }),
      envParcial({ ASSINATURA_WEBHOOK_SECRET: "segreto" }),
    );
    expect(r.status).toBe(401);
  });

  it("segredo certo + corpo inválido -> 400 do handler", async () => {
    const r = await webhookAssinatura(
      req({ "x-assinatura-secret": "segreto" }, "nao-json"),
      envParcial({ ASSINATURA_WEBHOOK_SECRET: "segreto" }),
    );
    expect(r.status).toBe(400);
  });
});
