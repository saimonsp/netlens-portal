import type { TenantRow } from "../infra/tenant-repository";

/**
 * SLA em horário comercial por tenant (Sprint 3): conta só os minutos
 * dentro da janela configurada (ex.: 08:00–18:00, seg–sex). Fusos
 * suportados: "UTC", "America/Sao_Paulo" (-03:00, sem DST desde 2019) e
 * offsets fixos "UTC±HH:MM". Qualquer config ausente/inválida cai no
 * comportamento anterior (horas corridas por prioridade).
 */

export interface ConfigSla {
  inicioMin: number;
  fimMin: number;
  dias: Set<number>;
  offsetMin: number;
}

function minutosDeHoraMinuto(valor: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(valor.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function offsetDoFuso(fuso: string): number | null {
  const f = fuso.trim();
  if (f === "UTC") return 0;
  if (f === "America/Sao_Paulo") return -180;
  const m = /^UTC([+-])(\d{1,2})(?::([0-5]\d))?$/.exec(f);
  if (!m) return null;
  const sinal = m[1] === "-" ? -1 : 1;
  return sinal * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

export function configSlaDoTenant(
  tenant:
    | Pick<TenantRow, "sla_horario_inicio" | "sla_horario_fim" | "sla_dias" | "sla_fuso">
    | null
    | undefined,
): ConfigSla | null {
  if (!tenant?.sla_horario_inicio || !tenant?.sla_horario_fim || !tenant?.sla_dias) return null;
  const inicioMin = minutosDeHoraMinuto(tenant.sla_horario_inicio);
  const fimMin = minutosDeHoraMinuto(tenant.sla_horario_fim);
  if (inicioMin === null || fimMin === null || fimMin <= inicioMin) return null;
  const dias = new Set<number>();
  for (const parte of tenant.sla_dias.split(",")) {
    const texto = parte.trim();
    if (!/^[0-6]$/.test(texto)) return null;
    dias.add(Number(texto));
  }
  if (dias.size === 0) return null;
  const offsetMin = offsetDoFuso(tenant.sla_fuso?.trim() || "America/Sao_Paulo");
  if (offsetMin === null) return null;
  return { inicioMin, fimMin, dias, offsetMin };
}

/** Soma `horas` de prazo contando apenas minutos dentro da janela comercial. */
export function prazoComHorarioComercial(inicioIso: string, horas: number, cfg: ConfigSla): string {
  let t = new Date(inicioIso).getTime();
  let restantes = Math.round(horas * 60);
  let guardas = 0;
  while (restantes > 0 && guardas++ < 60 * 24 * 400) {
    const local = new Date(t + cfg.offsetMin * 60000);
    const dentro =
      cfg.dias.has(local.getUTCDay()) &&
      local.getUTCHours() * 60 + local.getUTCMinutes() >= cfg.inicioMin &&
      local.getUTCHours() * 60 + local.getUTCMinutes() < cfg.fimMin;
    if (dentro) restantes--;
    t += 60000;
    if (restantes <= 0) break;
  }
  return new Date(t).toISOString();
}
