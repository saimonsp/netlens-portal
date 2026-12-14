import { describe, expect, it } from "vitest";
import {
  gerarProtocolo,
  gerarToken,
  hashSenha,
  hashToken,
  horasPorPrioridade,
  prazoSlaIso,
  verificarSenha,
} from "./util";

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

describe("senha (PBKDF2)", () => {
  it("hash tem formato pbkdf2 e não contém a senha", async () => {
    const hash = await hashSenha("senha-super-secreta");
    expect(hash.startsWith("pbkdf2$100000$")).toBe(true);
    expect(hash).not.toContain("senha-super-secreta");
  });

  it("verifica a senha certa e rejeita a errada", async () => {
    const hash = await hashSenha("outra-senha-123");
    expect(await verificarSenha("outra-senha-123", hash)).toBe(true);
    expect(await verificarSenha("errada", hash)).toBe(false);
    expect(await verificarSenha("outra-senha-123", "formato-invalido")).toBe(false);
  });

  it("dois hashes da mesma senha diferem (sal aleatório)", async () => {
    const a = await hashSenha("mesma-senha");
    const b = await hashSenha("mesma-senha");
    expect(a).not.toBe(b);
  });
});

describe("SLA por prioridade", () => {
  it("urgente 4h, alta 8h, normal 24h, baixa 48h", () => {
    expect(horasPorPrioridade("urgente")).toBe(4);
    expect(horasPorPrioridade("alta")).toBe(8);
    expect(horasPorPrioridade("normal")).toBe(24);
    expect(horasPorPrioridade("baixa")).toBe(48);
    expect(horasPorPrioridade("desconhecida")).toBe(24);
  });

  it("prazo soma as horas à criação", () => {
    expect(prazoSlaIso("2026-01-01T00:00:00.000Z", "alta")).toBe(
      "2026-01-01T08:00:00.000Z",
    );
  });
});
