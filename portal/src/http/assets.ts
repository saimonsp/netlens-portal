import type { Env } from "../env";
import { buscarTenantPadrao } from "../infra/tenant-repository";

/** Serve asset aplicando o nome do provedor (PROVIDER_NAME) no HTML. */
export async function servirAsset(env: Env, alvo: Request | URL): Promise<Response> {
  const resp = await env.ASSETS.fetch(alvo as Request);
  const ct = resp.headers.get("content-type") ?? "";
  if (!ct.includes("text/html")) return resp;
  const headers = new Headers(resp.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  const nomeEnv = env.PROVIDER_NAME?.trim();
  let nome = nomeEnv && nomeEnv !== "Provedor Teste" ? nomeEnv : "";
  if (!nome) {
    const tenant = await buscarTenantPadrao(env.DB).catch(() => null);
    nome = tenant?.nome?.trim() ?? "";
  }
  if (!nome || nome === "Provedor Teste") {
    return new Response(resp.body, { status: resp.status, headers });
  }
  const texto = (await resp.text()).split("Provedor Teste").join(nome);
  headers.delete("content-length");
  return new Response(texto, { status: resp.status, headers });
}

export function paginaLinkInvalido(): Response {
  // Mesma resposta para token inexistente, expirado ou malformado:
  // nada é revelado sobre quais links existem.
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link inválido</title><link rel="stylesheet" href="/style.css"></head>
<body><main class="container"><h1>Link inválido ou expirado</h1>
<p>Este link não está mais válido. Fale com o atendimento do provedor para receber um novo.</p>
</main></body></html>`,
    {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    },
  );
}
