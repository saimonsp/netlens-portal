import { describe, expect, it } from "vitest";
import {
  decodificarPayloadJwt,
  montarUrlAutorizacaoGoogle,
  validarClaimsGoogle,
} from "./http/auth";

describe("Google OAuth — URL de autorização", () => {
  it("monta client_id, redirect, escopo e state", () => {
    const url = new URL(
      montarUrlAutorizacaoGoogle({
        authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        clientId: "cliente.apps.googleusercontent.com",
        redirectUri: "http://localhost:8899/api/auth/google/callback",
        state: "estado-xyz",
      }),
    );
    expect(url.searchParams.get("client_id")).toBe("cliente.apps.googleusercontent.com");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toContain("openid");
    expect(url.searchParams.get("scope")).toContain("email");
    expect(url.searchParams.get("state")).toBe("estado-xyz");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:8899/api/auth/google/callback",
    );
  });
});

describe("Google OAuth — claims do id_token", () => {
  const base = {
    iss: "https://accounts.google.com",
    aud: "cliente.apps.googleusercontent.com",
    exp: 2_000_000_000,
    email: "pessoa@exemplo.com",
    email_verified: true,
    sub: "123",
    name: "Pessoa Teste",
  };

  it("claims válidas passam", () => {
    expect(
      validarClaimsGoogle(base, "cliente.apps.googleusercontent.com", 1_700_000_000),
    ).toBe(true);
  });

  it("audiência errada, expirado ou e-mail não verificado falham", () => {
    expect(validarClaimsGoogle(base, "outro-cliente", 1_700_000_000)).toBe(false);
    expect(
      validarClaimsGoogle(base, "cliente.apps.googleusercontent.com", 2_000_000_001),
    ).toBe(false);
    expect(
      validarClaimsGoogle(
        { ...base, email_verified: false },
        "cliente.apps.googleusercontent.com",
        1_700_000_000,
      ),
    ).toBe(false);
    expect(
      validarClaimsGoogle({ ...base, iss: "https://malicioso.exemplo" }, "cliente.apps.googleusercontent.com", 1_700_000_000),
    ).toBe(false);
  });

  it("decodifica o payload do JWT e rejeita formato inválido", () => {
    const b64 = (obj: unknown) =>
      btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const token = `${b64({ alg: "RS256" })}.${b64(base)}.assinatura`;
    expect(decodificarPayloadJwt(token)).toMatchObject({ email: "pessoa@exemplo.com" });
    expect(decodificarPayloadJwt("nao-e-jwt")).toBeNull();
  });
});
