import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import {
  obterIntegracoesPlataforma,
  salvarIntegracoesPlataforma,
  testarConexaoAsaasPlataforma,
} from "./integracoes-plataforma";
import type { Identidade } from "./identidade";

const ADMIN: Identidade = {
  usuarioId: 1,
  email: "admin@ex.com",
  nome: "Admin",
  papel: "admin",
  tenantId: 1,
  funcao: "",
  grupoId: null,
};

const BASE = "https://netlens.ex";

function envFalso(opts: { config?: Record<string, string>; env?: Partial<Env> } = {}) {
  const stmts: { sql: string; binds: unknown[] }[] = [];
  const config = opts.config ?? {};
  const executar = (sql: string) => ({
    first: async () => {
      if (sql.includes("FROM tenants WHERE ativo")) return { id: 1 };
      if (sql.includes("COUNT(*)") && sql.includes("FROM tenants")) return { n: 2 };
      if (sql.includes("eventos_gateway")) return { total: 5, ultimo: "2026-12-17T10:00:00.000Z" };
      return null;
    },
    all: async () => {
      if (sql.includes("config_plataforma")) {
        return {
          results: Object.entries(config).map(([chave, valor]) => ({ chave, valor })),
        };
      }
      return { results: [] };
    },
    run: async () => ({ success: true, meta: { last_row_id: 1, changes: 1 } }),
  });
  const db = {
    prepare: (sql: string) => ({
      ...executar(sql),
      bind: (...binds: unknown[]) => {
        stmts.push({ sql, binds });
        return { ...executar(sql) };
      },
    }),
  } as unknown as D1Database;
  const env = {
    DB: db,
    ...opts.env,
  } as unknown as Env;
  return { env, stmts };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("obterIntegracoesPlataforma", () => {
  it("mascara segredos e mostra a saúde do Asaas", async () => {
    const { env } = envFalso({
      config: { ASAAS_API_KEY: "chave-secreta-1234", ASAAS_API_URL: "https://api-sandbox.asaas.com/v3" },
      env: { ASAAS_WEBHOOK_TOKEN: "token-do-ambiente" },
    });
    const r = await obterIntegracoesPlataforma(env, ADMIN, BASE);
    if (!r.ok) throw new Error(r.erro);
    expect(r.integracoes.asaas).toMatchObject({
      ambiente: "sandbox",
      apiUrl: "https://api-sandbox.asaas.com/v3",
      apiKey: { configurado: true, origem: "painel", final: "••••1234" },
      webhookToken: { configurado: true, origem: "ambiente", final: "••••ente" },
      webhookUrl: `${BASE}/api/assinaturas/webhook/asaas`,
      tenantsComAssinatura: 2,
      eventosRecebidos: 5,
      ultimoEventoEm: "2026-12-17T10:00:00.000Z",
    });
    expect(JSON.stringify(r.integracoes)).not.toContain("chave-secreta-1234");
  });

  it("403 para quem não é admin da plataforma", async () => {
    const { env } = envFalso();
    expect(
      await obterIntegracoesPlataforma(env, { ...ADMIN, papel: "atendente" }, BASE),
    ).toMatchObject({ ok: false, status: 403 });
  });
});

describe("salvarIntegracoesPlataforma", () => {
  it("grava só o que foi enviado (segredo vazio mantém) e valida a URL", async () => {
    const { env, stmts } = envFalso();
    const r = await salvarIntegracoesPlataforma(env, ADMIN, BASE, {
      corpoValido: true,
      corpo: { apiUrl: "https://api.asaas.com/v3/", apiKey: "nova-chave", webhookToken: "" },
    });
    expect(r.ok).toBe(true);
    const gravadas = stmts
      .filter((s) => s.sql.includes("INSERT INTO config_plataforma"))
      .map((s) => s.binds[0]);
    expect(gravadas).toEqual(["ASAAS_API_URL", "ASAAS_API_KEY"]);

    expect(
      await salvarIntegracoesPlataforma(env, ADMIN, BASE, {
        corpoValido: true,
        corpo: { apiUrl: "http://inseguro" },
      }),
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("limpar apaga as chaves salvas no painel", async () => {
    const { env, stmts } = envFalso();
    const r = await salvarIntegracoesPlataforma(env, ADMIN, BASE, {
      corpoValido: true,
      corpo: { limpar: ["ASAAS_API_KEY", "ASAAS_WEBHOOK_TOKEN", "outra"] },
    });
    expect(r.ok).toBe(true);
    const apagadas = stmts
      .filter((s) => s.sql.includes("DELETE FROM config_plataforma"))
      .map((s) => s.binds[0]);
    expect(apagadas).toEqual(["ASAAS_API_KEY", "ASAAS_WEBHOOK_TOKEN"]);
  });
});

describe("testarConexaoAsaasPlataforma", () => {
  it("503 sem chave configurada", async () => {
    const { env } = envFalso();
    expect(await testarConexaoAsaasPlataforma(env, ADMIN)).toMatchObject({
      ok: false,
      status: 503,
    });
  });

  it("ok quando o Asaas responde; 502 com erro da API", async () => {
    const { env } = envFalso({ config: { ASAAS_API_KEY: "k" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    expect(await testarConexaoAsaasPlataforma(env, ADMIN)).toEqual({
      ok: true,
      ambiente: "producao",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ errors: [{ description: "chave inválida" }] }), {
            status: 401,
          }),
      ),
    );
    expect(await testarConexaoAsaasPlataforma(env, ADMIN)).toMatchObject({
      ok: false,
      status: 502,
      erro: "Asaas: chave inválida",
    });
  });
});
