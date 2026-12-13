import { describe, expect, it } from "vitest";
import { gerarProtocolo, gerarToken, hashToken } from "./util";

describe("token do link", () => {
  it("é base64url sem padding e com alta entropia (43 caracteres)", () => {
    const token = gerarToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("dois tokens são diferentes", () => {
    expect(gerarToken()).not.toBe(gerarToken());
  });

  it("hash é hex de 64 caracteres, determinístico e distinto por token", async () => {
    const a = await hashToken("token-a");
    const b = await hashToken("token-b");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken("token-a")).toBe(a);
    expect(b).not.toBe(a);
  });
});

describe("protocolo", () => {
  it("segue NL-XXXXXXXX legível", () => {
    expect(gerarProtocolo()).toMatch(/^NL-[A-Z2-9]{8}$/);
  });
});
