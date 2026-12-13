import type { Env } from "./env";
import {
  buscarPorToken,
  criarChamado,
  detalharChamado,
  exigirAtendente,
  exportarCsv,
  listarChamados,
  obterFotoDoChamado,
  salvarFechamento,
} from "./atendimento";
import { limparChamadosAntigos } from "./limpeza";
import {
  contextoRede,
  responderDownload,
  responderUpload,
} from "./medicao";
import { contextoPublico, enviarSubmissao } from "./submissao";
import { erro } from "./util";

function paginaLinkInvalido(): Response {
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // ---- API do atendente (protegida pelo Cloudflare Access em produção) ----
    if (pathname.startsWith("/atendimento/api/")) {
      const naoAutorizado = exigirAtendente(request, env);
      if (naoAutorizado) return naoAutorizado;

      if (pathname === "/atendimento/api/chamados" && request.method === "POST") {
        return criarChamado(request, env);
      }
      if (pathname === "/atendimento/api/chamados" && request.method === "GET") {
        return listarChamados(env);
      }
      if (pathname === "/atendimento/api/exportar.csv" && request.method === "GET") {
        return exportarCsv(env);
      }
      const fechar = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/fechar$/,
      );
      if (fechar && request.method === "POST") {
        return salvarFechamento(request, env, Number(fechar[1]));
      }
      const detalhe = pathname.match(/^\/atendimento\/api\/chamados\/(\d+)$/);
      if (detalhe && request.method === "GET") {
        return detalharChamado(env, Number(detalhe[1]));
      }
      const foto = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/fotos\/(\d+)$/,
      );
      if (foto && request.method === "GET") {
        return obterFotoDoChamado(env, Number(foto[1]), Number(foto[2]));
      }
      return erro(404, "Rota não encontrada.");
    }

    // ---- Alvos de medição do teste de velocidade (mesma origem) ----
    if (pathname === "/__down") {
      if (request.method !== "GET") return erro(405, "Método não permitido.");
      return responderDownload(request);
    }
    if (pathname === "/__up") {
      if (request.method !== "POST") return erro(405, "Método não permitido.");
      return responderUpload(request);
    }

    // ---- API pública do cliente (token no caminho; consentimento no corpo) ----
    const publica = pathname.match(
      /^\/api\/public\/([^/]+)\/(contexto|enviar|rede)$/,
    );
    if (publica) {
      const token = decodeURIComponent(publica[1]);
      if (publica[2] === "contexto" && request.method === "GET") {
        return contextoPublico(env, token);
      }
      if (publica[2] === "rede" && request.method === "GET") {
        return contextoRede(request, env, token);
      }
      if (publica[2] === "enviar" && request.method === "POST") {
        return enviarSubmissao(request, env, token);
      }
      return erro(405, "Método não permitido.");
    }

    // ---- Página do atendente ----
    if (pathname === "/atendimento" || pathname === "/atendimento/") {
      return env.ASSETS.fetch(new URL("/atendimento/", url.origin));
    }

    // ---- Link único do cliente ----
    const cliente = pathname.match(/^\/c\/([^/]+)$/);
    if (cliente) {
      const chamado = await buscarPorToken(env, decodeURIComponent(cliente[1]));
      if (!chamado) return paginaLinkInvalido();
      return env.ASSETS.fetch(new URL("/cliente.html", url.origin));
    }

    // ---- Demais arquivos estáticos ----
    return env.ASSETS.fetch(request);
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ) {
    try {
      const resultado = await limparChamadosAntigos(env);
      console.log(
        `cron limpeza: ${resultado.chamadosRemovidos} chamado(s), ${resultado.fotosRemovidas} foto(s) removidos`,
      );
    } catch (e) {
      console.error("cron limpeza: erro", e);
    }
  },
} satisfies ExportedHandler<Env>;
