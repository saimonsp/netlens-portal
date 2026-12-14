import type { Env } from "./env";
import {
  atribuirChamado,
  buscarPorToken,
  criarChamado,
  detalharChamado,
  exportarAnalytics,
  exportarCsv,
  gerarNovoLink,
  listarChamados,
  obterFotoDoChamado,
  receberSnapshotEquipamento,
  salvarFechamento,
  sugerirContrato,
} from "./atendimento";
import {
  atualizarUsuario,
  callbackGoogle,
  criarUsuario,
  entrar,
  estadoAuth,
  exigirAtendente,
  identidadeAtendente,
  iniciarGoogle,
  listarUsuarios,
  meuUsuario,
  primeiroAdmin,
  recuperarSenha,
  redefinirSenha,
  sair,
  trocarMinhaSenha,
} from "./auth";
import { limparChamadosAntigos, registrarMetricasDiarias } from "./limpeza";
import { enviarEmailTexto, montarTextoRelatorio } from "./notificacao";
import {
  contextoRede,
  responderDownload,
  responderUpload,
} from "./medicao";
import { contextoPublico, enviarSubmissao, statusPublico } from "./submissao";
import { erro, json } from "./util";

/** Serve asset aplicando o nome do provedor (PROVIDER_NAME) no HTML. */
async function servirAsset(env: Env, alvo: Request | URL): Promise<Response> {
  const resp = await env.ASSETS.fetch(alvo as Request);
  const ct = resp.headers.get("content-type") ?? "";
  if (!ct.includes("text/html")) return resp;
  const headers = new Headers(resp.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  const nome = env.PROVIDER_NAME?.trim();
  if (!nome || nome === "Provedor Teste") {
    return new Response(resp.body, { status: resp.status, headers });
  }
  const texto = (await resp.text()).split("Provedor Teste").join(nome);
  headers.delete("content-length");
  return new Response(texto, { status: resp.status, headers });
}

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
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // ---- API do atendente (sessão de login; Access cadastrado também vale) ----
    if (pathname.startsWith("/atendimento/api/")) {
      const naoAutorizado = await exigirAtendente(request, env);
      if (naoAutorizado) return naoAutorizado;

      if (pathname === "/atendimento/api/chamados" && request.method === "POST") {
        return criarChamado(request, env);
      }
      if (pathname === "/atendimento/api/chamados" && request.method === "GET") {
        return listarChamados(env, url);
      }
      if (pathname === "/atendimento/api/exportar.csv" && request.method === "GET") {
        return exportarCsv(request, env);
      }
      if (pathname === "/atendimento/api/analytics" && request.method === "GET") {
        return exportarAnalytics(env);
      }
      if (pathname === "/atendimento/api/usuarios" && request.method === "GET") {
        return listarUsuarios(request, env);
      }
      if (pathname === "/atendimento/api/usuarios" && request.method === "POST") {
        return criarUsuario(request, env);
      }
      const atualizarUsu = pathname.match(
        /^\/atendimento\/api\/usuarios\/(\d+)\/atualizar$/,
      );
      if (atualizarUsu && request.method === "POST") {
        return atualizarUsuario(request, env, Number(atualizarUsu[1]));
      }
      const novoLink = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/novo-link$/,
      );
      if (novoLink && request.method === "POST") {
        return gerarNovoLink(request, env, Number(novoLink[1]));
      }
      const sugerir = pathname.match(
        /^\/atendimento\/api\/contratos\/([^/]+)\/sugerir$/,
      );
      if (sugerir && request.method === "GET") {
        return sugerirContrato(env, decodeURIComponent(sugerir[1]));
      }
      const atribuir = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/atribuir$/,
      );
      if (atribuir && request.method === "POST") {
        return atribuirChamado(request, env, Number(atribuir[1]));
      }
      const fechar = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/fechar$/,
      );
      if (fechar && request.method === "POST") {
        return salvarFechamento(request, env, Number(fechar[1]));
      }
      const detalhe = pathname.match(/^\/atendimento\/api\/chamados\/(\d+)$/);
      if (detalhe && request.method === "GET") {
        return detalharChamado(request, env, Number(detalhe[1]));
      }
      const foto = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/fotos\/(\d+)$/,
      );
      if (foto && request.method === "GET") {
        return obterFotoDoChamado(request, env, Number(foto[1]), Number(foto[2]));
      }
      return erro(404, "Rota não encontrada.");
    }

    // ---- Login próprio (público; sessão por cookie HttpOnly) ----
    if (pathname === "/api/auth/estado" && request.method === "GET") {
      return estadoAuth(env);
    }
    if (pathname === "/api/auth/primeiro-admin" && request.method === "POST") {
      return primeiroAdmin(request, env);
    }
    if (pathname === "/api/auth/login" && request.method === "POST") {
      return entrar(request, env);
    }
    if (pathname === "/api/auth/logout" && request.method === "POST") {
      return sair(request, env);
    }
    if (pathname === "/api/auth/eu" && request.method === "GET") {
      return meuUsuario(request, env);
    }
    if (pathname === "/api/auth/recuperar" && request.method === "POST") {
      return recuperarSenha(request, env);
    }
    if (pathname === "/api/auth/redefinir-senha" && request.method === "POST") {
      return redefinirSenha(request, env);
    }
    if (pathname === "/api/auth/trocar-senha" && request.method === "POST") {
      return trocarMinhaSenha(request, env);
    }
    if (pathname === "/api/auth/google" && request.method === "GET") {
      return iniciarGoogle(request, env);
    }
    if (pathname === "/api/auth/google/callback" && request.method === "GET") {
      return callbackGoogle(request, env);
    }
    if (pathname === "/login") {
      const identidade = await identidadeAtendente(request, env);
      if (identidade && identidade.usuarioId !== null) {
        return Response.redirect(new URL("/", url.origin).toString(), 302);
      }
      return servirAsset(env, new URL("/login.html", url.origin));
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
      /^\/api\/public\/([^/]+)\/(contexto|enviar|rede|status)$/,
    );
    if (publica) {
      const token = decodeURIComponent(publica[1]);
      if (publica[2] === "contexto" && request.method === "GET") {
        return contextoPublico(env, token);
      }
      if (publica[2] === "status" && request.method === "GET") {
        return statusPublico(env, token);
      }
      if (publica[2] === "rede" && request.method === "GET") {
        return contextoRede(request, env, token);
      }
      if (publica[2] === "enviar" && request.method === "POST") {
        return enviarSubmissao(request, env, token, ctx);
      }
      return erro(405, "Método não permitido.");
    }

    // ---- Raiz: cai direto no dashboard (ou no login sem sessão) ----
    if (pathname === "/") {
      const identidade = await identidadeAtendente(request, env);
      if (!identidade) {
        return Response.redirect(new URL("/login", url.origin).toString(), 302);
      }
      return servirAsset(env, new URL("/atendimento/", url.origin));
    }

    // ---- Página do atendente (sem sessão válida, vai para o login) ----
    if (pathname === "/atendimento" || pathname === "/atendimento/") {
      const identidade = await identidadeAtendente(request, env);
      if (!identidade) {
        return Response.redirect(new URL("/login", url.origin).toString(), 302);
      }
      return servirAsset(env, new URL("/atendimento/", url.origin));
    }

    // ---- Link único do cliente ----
    const cliente = pathname.match(/^\/c\/([^/]+)$/);
    if (cliente) {
      const chamado = await buscarPorToken(env, decodeURIComponent(cliente[1]));
      if (!chamado) return paginaLinkInvalido();
      return servirAsset(env, new URL("/cliente.html", url.origin));
    }

    // ---- Healthcheck (monitoramento externo) ----
    if (pathname === "/saude") {
      return json({ ok: true, servico: "netlens-portal" });
    }

    // ---- Ingestão de equipamentos (coletor do provedor, autenticado) ----
    if (pathname === "/api/equipamentos/snapshot") {
      if (request.method !== "POST") return erro(405, "Método não permitido.");
      return receberSnapshotEquipamento(request, env);
    }

    // ---- Demais arquivos estáticos ----
    return servirAsset(env, request);
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ) {
    const agora = new Date();
    try {
      await env.DB.prepare("DELETE FROM sessoes WHERE expira_em < ?")
        .bind(agora.toISOString())
        .run();
      await env.DB.prepare(
        "DELETE FROM tokens_recuperacao WHERE expira_em < ? OR usado_em IS NOT NULL",
      )
        .bind(new Date(agora.getTime() - 7 * 86_400_000).toISOString())
        .run();
      console.log("cron sessoes: expiradas removidas");
    } catch (e) {
      console.error("cron sessoes: erro", e);
    }
    try {
      const dias = await registrarMetricasDiarias(env, agora);
      console.log(`cron metricas: ${dias} dia(s) agregados`);
    } catch (e) {
      console.error("cron metricas: erro", e);
    }
    try {
      const diasBruto = Number.parseInt(env.RETENCAO_DIAS ?? "", 10);
      const diasRetencao =
        Number.isInteger(diasBruto) && diasBruto >= 1 ? diasBruto : undefined;
      const resultado = await limparChamadosAntigos(env, agora, diasRetencao);
      console.log(
        `cron limpeza: ${resultado.chamadosRemovidos} chamado(s), ${resultado.fotosRemovidas} foto(s) removidos`,
      );
    } catch (e) {
      console.error("cron limpeza: erro", e);
    }
    // Relatório mensal por e-mail no dia 1º (só se o e-mail estiver configurado).
    if (agora.getUTCDate() === 1 && env.ALERTA_EMAIL_TO) {
      try {
        const { results } = await env.DB.prepare(
          "SELECT dia, payload FROM metricas_diarias ORDER BY dia DESC LIMIT 31",
        ).all<{ dia: string; payload: string }>();
        const linhas = results
          .map((r) => {
            try {
              const p = JSON.parse(r.payload) as { total?: number };
              return { dia: r.dia, total: p.total ?? 0 };
            } catch {
              return { dia: r.dia, total: 0 };
            }
          })
          .reverse();
        await enviarEmailTexto(
          env,
          "NetLens — relatório mensal de chamados",
          montarTextoRelatorio(linhas),
        );
        console.log("cron relatorio: e-mail mensal enviado");
      } catch (e) {
        console.error("cron relatorio: erro", e);
      }
    }
  },
} satisfies ExportedHandler<Env>;
