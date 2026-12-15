import { describe, expect, it } from "vitest";
import { configSlaDoTenant, prazoComHorarioComercial } from "./sla";

const CFG = {
  sla_horario_inicio: "08:00",
  sla_horario_fim: "18:00",
  sla_dias: "1,2,3,4,5",
  sla_fuso: "America/Sao_Paulo",
};

describe("configSlaDoTenant", () => {
  it("parseia janela/dias/fuso; inválido ou ausente -> null (horas corridas)", () => {
    expect(configSlaDoTenant(CFG)).toMatchObject({ inicioMin: 480, fimMin: 1080, offsetMin: -180 });
    expect(configSlaDoTenant(null)).toBeNull();
    expect(configSlaDoTenant({ ...CFG, sla_horario_fim: "07:00" })).toBeNull();
    expect(configSlaDoTenant({ ...CFG, sla_dias: "1,9" })).toBeNull();
    expect(configSlaDoTenant({ ...CFG, sla_fuso: "Marte/Olympus" })).toBeNull();
    expect(configSlaDoTenant({ ...CFG, sla_fuso: "UTC-03:00" })?.offsetMin).toBe(-180);
  });
});

describe("prazoComHorarioComercial", () => {
  const cfg = configSlaDoTenant(CFG)!;

  it("segunda 16h (-03) + 4h úteis -> terça 10h (-03)", () => {
    // 2026-12-14 é segunda-feira
    const r = prazoComHorarioComercial("2026-12-14T19:00:00.000Z", 4, cfg);
    expect(r).toBe("2026-12-15T13:00:00.000Z");
  });

  it("sábado + 1h -> segunda 09h (-03)", () => {
    const r = prazoComHorarioComercial("2026-12-12T15:00:00.000Z", 1, cfg);
    expect(r).toBe("2026-12-14T12:00:00.000Z");
  });

  it("dentro do expediente soma direto", () => {
    const r = prazoComHorarioComercial("2026-12-14T13:00:00.000Z", 2, cfg);
    expect(r).toBe("2026-12-14T15:00:00.000Z");
  });
});
