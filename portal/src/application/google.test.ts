import { describe, expect, it } from "vitest";
import {
  decodificarPayloadJwt,
  montarUrlAutorizacaoGoogle,
  validarClaimsGoogle,
} from "./google";

function b64url(texto: string): string {
  const bin = String.fromCharCode(...new TextEncoder().encode(texto));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("montarUrlAutorizacaoGoogle", () => {
  it("inclui client/redirect/code/scope/state/prompt", () => {
    const u = new URL(
      montarUrlAutorizacaoGoogle({
        authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        clientId: "cid",
        redirectUri: "http://localhost:8899/api/auth/google/callback",
        state: "st1",
      }),
    );
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("redirect_uri")).toContain("/callback");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("scope")).toBe("openid email profile");
    expect(u.searchParams.get("state")).toBe("st1");
    expect(u.searchParams.get("prompt")).toBe("select_account");
  });
});

describe("decodificarPayloadJwt", () => {
  it("decodifica o payload; formato inválido -> null", () => {
    const token = `${b64url('{"alg":"RS256"}')}.${b64url('{"email":"a@b.ex"}')}.sig`;
    expect(decodificarPayloadJwt(token)).toEqual({ email: "a@b.ex" });
    expect(decodificarPayloadJwt("sem-pontos")).toBeNull();
    expect(decodificarPayloadJwt("a.!!!.c")).toBeNull();
  });
});

describe("validarClaimsGoogle", () => {
  const base = {
    iss: "https://accounts.google.com",
    aud: "cid",
    exp: 2000,
    email: "a@b.ex",
    email_verified: true,
  };

  it("válidas -> true; cada desvio -> false", () => {
    expect(validarClaimsGoogle(base, "cid", 1000)).toBe(true);
    expect(validarClaimsGoogle({ ...base, exp: 500 }, "cid", 1000)).toBe(false);
    expect(validarClaimsGoogle({ ...base, aud: "outro" }, "cid", 1000)).toBe(false);
    expect(validarClaimsGoogle({ ...base, iss: "http://x" }, "cid", 1000)).toBe(false);
    expect(validarClaimsGoogle({ ...base, email_verified: false }, "cid", 1000)).toBe(false);
    expect(validarClaimsGoogle({ ...base, email: 42 }, "cid", 1000)).toBe(false);
  });
});
