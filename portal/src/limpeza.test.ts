import { describe, expect, it } from "vitest";
import { dataDeCorte } from "./limpeza";

describe("dataDeCorte", () => {
  it("subtrai os dias corretamente", () => {
    const agora = new Date("2026-12-31T12:00:00.000Z");
    expect(dataDeCorte(30, agora)).toBe("2026-12-01T12:00:00.000Z");
    expect(dataDeCorte(0, agora)).toBe("2026-12-31T12:00:00.000Z");
  });
});
