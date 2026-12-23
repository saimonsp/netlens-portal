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
  adicionarMensagemAtendente,
  adicionarNotaInterna,
  reabrirChamado,
  salvarFechamento,
  solicitarConfirmacaoDoChamado,
  sugerirContrato,
} from "./http/atendimento";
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
} from "./http/auth";
import { executarCron } from "./infra/cron";
import {
  contextoRede,
  responderDownload,
  responderUpload,
} from "./http/medicao";
import {
  adicionarMensagemClientePublica,
  confirmarResolucaoPublica,
  contextoPublico,
  enviarSubmissao,
  statusPublico,
} from "./http/submissao";
import { erro, json } from "./util";
import { paginaLinkInvalido, servirAsset } from "./http/assets";
import {
  atualizarConfigTenant,
  atualizarCobranca,
  criarAssinaturaNoAsaas,
  criarTenant,
  historicoPagamentos,
  obterIntegracoes,
  salvarIntegracoes,
  listarPlanos,
  salvarPlano,
  excluirPlano,
  testarIntegracaoAsaas,
  criarUsuarioDoTenant,
  dashboardPlataforma,
  definirAtivoUsuario,
  definirBloqueio,
  exportarTenant,
  listarTenants,
  listarEntregasWebhook,
  listarUsuariosDoTenant,
  paginaAdmin,
  reenviarEntregaWebhook,
  saudeDetalhada,
  trialDoTenant,
} from "./http/admin";
import {
  cadastrarEquipamento,
  coletorConcluir,
  coletorPendentes,
  listarColetasDoChamado,
  listarEquipamentos,
  atualizarEquipamento,
  excluirEquipamento,
  solicitarColeta,
} from "./http/equipamentos";
import {
  agendarVisita,
  anexarArquivo,
  atualizarVisita,
  reagendarVisita,
  baixarAnexo,
  criarArtigo,
  atualizarCategoria,
  criarCategoria,
  excluirCategoria,
  atualizarArtigo,
  atualizarGrupo,
  atualizarProblema,
  excluirAnexo,
  excluirProblema,
  excluirToken,
  atualizarRegra,
  criarGrupo,
  excluirArtigo,
  excluirGrupo,
  excluirRegra,
  criarProblema,
  guardarFuncao,
  listarAgenda,
  listarAnexosDoChamado,
  minhaAssinatura,
  assinarMinhaAssinatura,
  cancelarAssinaturaDoProvedor,
  atualizarDadosCobranca,
  pixDaMinhaCobranca,
  listarArtigos,
  listarCategorias,
  listarGrupos,
  listarProblemas,
  listarVisitasDoChamado,
  resolverProblema,
  vincularProblema,
  criarRegra,
  criarToken,
  gerarPortalLink,
  listarRegras,
  listarTokens,
  coletorTelemetria,
  revogarToken,
} from "./http/servicedesk";
import {
  confirmarPortal,
  criarChamadoPortal,
  detalhePortal,
  listarKbPortal,
  obterPortal,
  responderPortal,
} from "./http/portal";
import { webhookAssinatura } from "./http/assinatura";
import { webhookAsaas } from "./http/assinatura-asaas";
import {
  contextoContrato,
  decidirCampo,
  fotoDoRegistro,
  listarContratosCampo,
  listarPendentes,
  receberFoto,
  registrarCampo,
} from "./http/campo";
import { bloquearSeAssinaturaVencida, tenantBloqueado } from "./http/bloqueio";
import { limitarRotaPublica } from "./http/limite";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // ---- Rate-limit dos endpoints públicos (link, portal, webhook) ----
    const limiteExcedido = await limitarRotaPublica(request, env);
    if (limiteExcedido) return limiteExcedido;

    // ---- API do atendente (sessão de login; Access cadastrado também vale) ----
    if (pathname.startsWith("/atendimento/api/")) {
      const naoAutorizado = await exigirAtendente(request, env);
      if (naoAutorizado) return naoAutorizado;
      // Minha assinatura fica acessível mesmo bloqueado: é por onde o
      // provedor paga para se regularizar.
      const rotaAssinatura = pathname.startsWith("/atendimento/api/minha-assinatura");
      if (!rotaAssinatura && (await tenantBloqueado(request, env))) {
        return erro(403, "Assinatura bloqueada. Regularize o pagamento para continuar.");
      }
      const negadoFuncao = await guardarFuncao(request, env);
      if (negadoFuncao) return negadoFuncao;
      const identidadeToken = await identidadeAtendente(request, env).catch(() => null);
      if (identidadeToken?.viaApiToken) {
        const escopos = identidadeToken.escoposApi ?? [];
        const ehCriar =
          request.method === "POST" && pathname === "/atendimento/api/chamados";
        const permitido = ehCriar
          ? escopos.includes("chamados:criar")
          : request.method === "GET" && escopos.includes("chamados:ler");
        if (!permitido) {
          return erro(403, "Token de API sem permissão para esta operação.");
        }
      }

      const acaoChamado = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/(mensagens|notas|reabrir)$/,
      );
      if (acaoChamado && request.method === "POST") {
        const idAcao = Number(acaoChamado[1]);
        if (acaoChamado[2] === "mensagens") return adicionarMensagemAtendente(request, env, idAcao);
        if (acaoChamado[2] === "notas") return adicionarNotaInterna(request, env, idAcao);
        return reabrirChamado(request, env, idAcao);
      }
      const solicitarConf = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/solicitar-confirmacao$/,
      );
      if (solicitarConf && request.method === "POST") {
        return solicitarConfirmacaoDoChamado(request, env, Number(solicitarConf[1]));
      }
      if (pathname === "/atendimento/api/equipamentos" && request.method === "GET") {
        return listarEquipamentos(request, env);
      }
      if (pathname === "/atendimento/api/equipamentos" && request.method === "POST") {
        return cadastrarEquipamento(request, env);
      }
      const equipamentoMatch = pathname.match(
        /^\/atendimento\/api\/equipamentos\/(\d+)\/(atualizar|excluir)$/,
      );
      if (equipamentoMatch && request.method === "POST") {
        const equipamentoId = Number(equipamentoMatch[1]);
        return equipamentoMatch[2] === "atualizar"
          ? atualizarEquipamento(request, env, equipamentoId)
          : excluirEquipamento(request, env, equipamentoId);
      }
      const coletasDoChamado = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/coletas$/,
      );
      if (coletasDoChamado && request.method === "GET") {
        return listarColetasDoChamado(request, env, Number(coletasDoChamado[1]));
      }
      if (coletasDoChamado && request.method === "POST") {
        return solicitarColeta(request, env, Number(coletasDoChamado[1]));
      }
      if (pathname === "/atendimento/api/grupos" && request.method === "GET") {
        return listarGrupos(request, env);
      }
      if (pathname === "/atendimento/api/grupos" && request.method === "POST") {
        return criarGrupo(request, env);
      }
      const grupoMatch = pathname.match(/^\/atendimento\/api\/grupos\/(\d+)\/(atualizar|excluir)$/);
      if (grupoMatch && request.method === "POST") {
        const grupoId = Number(grupoMatch[1]);
        return grupoMatch[2] === "atualizar"
          ? atualizarGrupo(request, env, grupoId)
          : excluirGrupo(request, env, grupoId);
      }
      if (pathname === "/atendimento/api/problemas" && request.method === "GET") {
        return listarProblemas(request, env);
      }
      if (pathname === "/atendimento/api/problemas" && request.method === "POST") {
        return criarProblema(request, env);
      }
      const problemaMatch = pathname.match(
        /^\/atendimento\/api\/problemas\/(\d+)\/(atualizar|excluir)$/,
      );
      if (problemaMatch && request.method === "POST") {
        const problemaId = Number(problemaMatch[1]);
        return problemaMatch[2] === "atualizar"
          ? atualizarProblema(request, env, problemaId)
          : excluirProblema(request, env, problemaId);
      }
      const resolverProblemaMatch = pathname.match(
        /^\/atendimento\/api\/problemas\/(\d+)\/resolver$/,
      );
      if (resolverProblemaMatch && request.method === "POST") {
        return resolverProblema(request, env, Number(resolverProblemaMatch[1]));
      }
      const vincularProblemaMatch = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/problema$/,
      );
      if (vincularProblemaMatch && request.method === "POST") {
        return vincularProblema(request, env, Number(vincularProblemaMatch[1]));
      }
      const anexoExcluir = pathname.match(/^\/atendimento\/api\/anexos\/(\d+)\/excluir$/);
      if (anexoExcluir && request.method === "POST") {
        return excluirAnexo(request, env, Number(anexoExcluir[1]));
      }
      const anexosChamado = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/anexos(?:\/(\d+))?$/,
      );
      if (anexosChamado && request.method === "POST" && !anexosChamado[2]) {
        return anexarArquivo(request, env, Number(anexosChamado[1]));
      }
      if (anexosChamado && request.method === "GET") {
        return anexosChamado[2]
          ? baixarAnexo(request, env, Number(anexosChamado[1]), Number(anexosChamado[2]))
          : listarAnexosDoChamado(request, env, Number(anexosChamado[1]));
      }
      if (pathname === "/atendimento/api/regras-automacao" && request.method === "GET") {
        return listarRegras(request, env);
      }
      if (pathname === "/atendimento/api/regras-automacao" && request.method === "POST") {
        return criarRegra(request, env);
      }
      const regraMatch = pathname.match(
        /^\/atendimento\/api\/regras-automacao\/(\d+)\/(atualizar|excluir)$/,
      );
      if (regraMatch && request.method === "POST") {
        const regraId = Number(regraMatch[1]);
        return regraMatch[2] === "atualizar"
          ? atualizarRegra(request, env, regraId)
          : excluirRegra(request, env, regraId);
      }
      if (pathname === "/atendimento/api/api-tokens" && request.method === "GET") {
        return listarTokens(request, env);
      }
      if (pathname === "/atendimento/api/api-tokens" && request.method === "POST") {
        return criarToken(request, env);
      }
      const revogarTokenMatch = pathname.match(
        /^\/atendimento\/api\/api-tokens\/(\d+)\/revogar$/,
      );
      const excluirTokenMatch = pathname.match(
        /^\/atendimento\/api\/api-tokens\/(\d+)\/excluir$/,
      );
      if (excluirTokenMatch && request.method === "POST") {
        return excluirToken(request, env, Number(excluirTokenMatch[1]));
      }
      if (revogarTokenMatch && request.method === "POST") {
        return revogarToken(request, env, Number(revogarTokenMatch[1]));
      }
      const portalLinkMatch = pathname.match(
        /^\/atendimento\/api\/contratos\/([^/]+)\/portal-link$/,
      );
      if (portalLinkMatch && request.method === "POST") {
        return gerarPortalLink(request, env, decodeURIComponent(portalLinkMatch[1]));
      }
      if (pathname === "/atendimento/api/categorias" && request.method === "GET") {
        return listarCategorias(request, env);
      }
      if (pathname === "/atendimento/api/categorias" && request.method === "POST") {
        return criarCategoria(request, env);
      }
      const categoriaMatch = pathname.match(
        /^\/atendimento\/api\/categorias\/(\d+)\/(atualizar|excluir)$/,
      );
      if (categoriaMatch && request.method === "POST") {
        const categoriaId = Number(categoriaMatch[1]);
        return categoriaMatch[2] === "atualizar"
          ? atualizarCategoria(request, env, categoriaId)
          : excluirCategoria(request, env, categoriaId);
      }
      if (pathname === "/atendimento/api/kb" && request.method === "GET") {
        return listarArtigos(request, env);
      }
      if (pathname === "/atendimento/api/kb" && request.method === "POST") {
        return criarArtigo(request, env);
      }
      const artigoMatch = pathname.match(/^\/atendimento\/api\/kb\/(\d+)\/(atualizar|excluir)$/);
      if (artigoMatch && request.method === "POST") {
        const artigoId = Number(artigoMatch[1]);
        return artigoMatch[2] === "atualizar"
          ? atualizarArtigo(request, env, artigoId)
          : excluirArtigo(request, env, artigoId);
      }
      if (pathname === "/atendimento/api/minha-assinatura" && request.method === "GET") {
        return minhaAssinatura(request, env);
      }
      if (pathname === "/atendimento/api/minha-assinatura/assinar" && request.method === "POST") {
        return assinarMinhaAssinatura(request, env);
      }
      if (pathname === "/atendimento/api/minha-assinatura/cancelar" && request.method === "POST") {
        return cancelarAssinaturaDoProvedor(request, env);
      }
      if (pathname === "/atendimento/api/minha-assinatura/dados-cobranca" && request.method === "POST") {
        return atualizarDadosCobranca(request, env);
      }
      if (pathname === "/atendimento/api/minha-assinatura/pix" && request.method === "GET") {
        return pixDaMinhaCobranca(request, env);
      }
      if (pathname === "/atendimento/api/agenda" && request.method === "GET") {
        return listarAgenda(request, env);
      }
      const reagendarMatch = pathname.match(
        /^\/atendimento\/api\/visitas\/(\d+)\/reagendar$/,
      );
      if (reagendarMatch && request.method === "POST") {
        return reagendarVisita(request, env, Number(reagendarMatch[1]));
      }
      const acaoVisita = pathname.match(
        /^\/atendimento\/api\/visitas\/(\d+)\/(concluir|cancelar)$/,
      );
      if (acaoVisita && request.method === "POST") {
        return atualizarVisita(
          request,
          env,
          Number(acaoVisita[1]),
          acaoVisita[2] as "concluir" | "cancelar",
        );
      }
      const visitasChamado = pathname.match(
        /^\/atendimento\/api\/chamados\/(\d+)\/visitas$/,
      );
      if (visitasChamado && request.method === "GET") {
        return listarVisitasDoChamado(request, env, Number(visitasChamado[1]));
      }
      if (visitasChamado && request.method === "POST") {
        return agendarVisita(request, env, Number(visitasChamado[1]));
      }
      if (pathname === "/atendimento/api/chamados" && request.method === "POST") {
        return criarChamado(request, env);
      }
      if (pathname === "/atendimento/api/chamados" && request.method === "GET") {
        return listarChamados(request, env, url);
      }
      if (pathname === "/atendimento/api/exportar.csv" && request.method === "GET") {
        return exportarCsv(request, env);
      }
      if (pathname === "/atendimento/api/analytics" && request.method === "GET") {
        return exportarAnalytics(request, env);
      }
      if (pathname === "/atendimento/api/campo/contexto" && request.method === "GET") {
        return contextoContrato(request, env);
      }
      if (pathname === "/atendimento/api/campo/contratos" && request.method === "GET") {
        return listarContratosCampo(request, env);
      }
      const fotoCampoMatch = pathname.match(/^\/atendimento\/api\/campo\/(\d+)\/foto$/);
      if (fotoCampoMatch && request.method === "GET") {
        return fotoDoRegistro(request, env, Number(fotoCampoMatch[1]));
      }
      if (pathname === "/atendimento/api/campo/pendentes" && request.method === "GET") {
        return listarPendentes(request, env);
      }
      const decisaoCampo = pathname.match(
        /^\/atendimento\/api\/campo\/(\d+)\/(aprovar|rejeitar)$/,
      );
      if (decisaoCampo && request.method === "POST") {
        return decidirCampo(
          request,
          env,
          Number(decisaoCampo[1]),
          decisaoCampo[2] as "aprovar" | "rejeitar",
        );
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
        return sugerirContrato(request, env, decodeURIComponent(sugerir[1]));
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

    // ---- Administração de tenants (só admin do tenant padrão) ----
    if (pathname === "/admin") {
      return paginaAdmin(request, env);
    }
    if (pathname === "/api/admin/saude" && request.method === "GET") {
      return saudeDetalhada(request, env);
    }
    const exportarMatch = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/exportar$/);
    if (exportarMatch && request.method === "GET") {
      return exportarTenant(request, env, Number(exportarMatch[1]));
    }
    if (pathname === "/api/admin/tenants" && request.method === "GET") {
      return listarTenants(request, env);
    }
    if (pathname === "/api/admin/tenants" && request.method === "POST") {
      return criarTenant(request, env);
    }
    if (pathname === "/api/admin/dashboard" && request.method === "GET") {
      return dashboardPlataforma(request, env);
    }
    const cobrancaMatch = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/cobranca$/);
    if (cobrancaMatch && request.method === "POST") {
      return atualizarCobranca(request, env, Number(cobrancaMatch[1]));
    }
    const historicoTenantMatch = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/historico$/);
    if (historicoTenantMatch && request.method === "GET") {
      return historicoPagamentos(request, env, Number(historicoTenantMatch[1]));
    }
    const assinaturaTenantMatch = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/assinatura$/);
    if (assinaturaTenantMatch && request.method === "POST") {
      return criarAssinaturaNoAsaas(request, env, Number(assinaturaTenantMatch[1]));
    }
    if (pathname === "/api/admin/integracoes" && request.method === "GET") {
      return obterIntegracoes(request, env);
    }
    if (pathname === "/api/admin/integracoes" && request.method === "POST") {
      return salvarIntegracoes(request, env);
    }
    if (pathname === "/api/admin/planos" && request.method === "GET") {
      return listarPlanos(request, env);
    }
    if (pathname === "/api/admin/planos" && request.method === "POST") {
      return salvarPlano(request, env);
    }
    const planoAdminMatch = pathname.match(/^\/api\/admin\/planos\/(\d+)\/excluir$/);
    if (planoAdminMatch && request.method === "POST") {
      return excluirPlano(request, env, Number(planoAdminMatch[1]));
    }
    if (pathname === "/api/admin/integracoes/asaas/testar" && request.method === "POST") {
      return testarIntegracaoAsaas(request, env);
    }
    const bloqueioMatch = pathname.match(
      /^\/api\/admin\/tenants\/(\d+)\/(bloquear|desbloquear)$/,
    );
    if (bloqueioMatch && request.method === "POST") {
      return definirBloqueio(
        request,
        env,
        Number(bloqueioMatch[1]),
        bloqueioMatch[2] as "bloquear" | "desbloquear",
      );
    }
    const trialMatch = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/trial$/);
    if (trialMatch && request.method === "POST") {
      return trialDoTenant(request, env, Number(trialMatch[1]));
    }
    const usuariosTenantMatch = pathname.match(
      /^\/api\/admin\/tenants\/(\d+)\/usuarios$/,
    );
    if (usuariosTenantMatch && request.method === "GET") {
      return listarUsuariosDoTenant(request, env, Number(usuariosTenantMatch[1]));
    }
    if (usuariosTenantMatch && request.method === "POST") {
      return criarUsuarioDoTenant(request, env, Number(usuariosTenantMatch[1]));
    }
    const ativoUsuarioMatch = pathname.match(
      /^\/api\/admin\/tenants\/(\d+)\/usuarios\/(\d+)\/(ativar|desativar)$/,
    );
    if (ativoUsuarioMatch && request.method === "POST") {
      return definirAtivoUsuario(
        request,
        env,
        Number(ativoUsuarioMatch[1]),
        Number(ativoUsuarioMatch[2]),
        ativoUsuarioMatch[3] as "ativar" | "desativar",
      );
    }
    const entregasWebhookMatch = pathname.match(
      /^\/api\/admin\/tenants\/(\d+)\/webhook-entregas$/,
    );
    if (entregasWebhookMatch && request.method === "GET") {
      return listarEntregasWebhook(request, env, Number(entregasWebhookMatch[1]));
    }
    const reenviarEntregaMatch = pathname.match(
      /^\/api\/admin\/tenants\/(\d+)\/webhook-entregas\/(\d+)\/reenviar$/,
    );
    if (reenviarEntregaMatch && request.method === "POST") {
      return reenviarEntregaWebhook(
        request,
        env,
        Number(reenviarEntregaMatch[1]),
        Number(reenviarEntregaMatch[2]),
      );
    }
    const configTenant = pathname.match(/^\/api\/admin\/tenants\/(\d+)\/config$/);
    if (configTenant && request.method === "POST") {
      return atualizarConfigTenant(request, env, Number(configTenant[1]));
    }

    // ---- Campo offline-first: sincronização (sessão do técnico) ----
    if (pathname === "/api/campo/fotos" && request.method === "POST") {
      return receberFoto(request, env);
    }
    if (pathname === "/api/campo/registros" && request.method === "POST") {
      if (await tenantBloqueado(request, env)) {
        return erro(403, "Assinatura bloqueada. Regularize o pagamento para continuar.");
      }
      return registrarCampo(request, env);
    }

    // ---- Portal do cliente por contrato (link mágico) ----
    const paginaPortal = pathname.match(/^\/portal\/([^/]+)$/);
    if (paginaPortal) {
      return servirAsset(env, new URL("/portal.html", url.origin));
    }
    const portalDetalhe = pathname.match(/^\/api\/portal\/([^/]+)\/chamados\/([^/]+)$/);
    if (portalDetalhe && request.method === "GET") {
      return detalhePortal(
        request,
        env,
        decodeURIComponent(portalDetalhe[1]),
        decodeURIComponent(portalDetalhe[2]),
      );
    }
    const portalMensagem = pathname.match(
      /^\/api\/portal\/([^/]+)\/chamados\/([^/]+)\/(mensagens|confirmar)$/,
    );
    if (portalMensagem && request.method === "POST") {
      const args = [
        request,
        env,
        decodeURIComponent(portalMensagem[1]),
        decodeURIComponent(portalMensagem[2]),
      ] as const;
      return portalMensagem[3] === "confirmar" ? confirmarPortal(...args) : responderPortal(...args);
    }
    const portalKb = pathname.match(/^\/api\/portal\/([^/]+)\/kb$/);
    if (portalKb && request.method === "GET") {
      return listarKbPortal(request, env, decodeURIComponent(portalKb[1]));
    }
    const portalApi = pathname.match(/^\/api\/portal\/([^/]+)(?:\/chamados)?$/);
    if (portalApi && request.method === "GET") {
      return obterPortal(request, env, decodeURIComponent(portalApi[1]));
    }
    if (portalApi && request.method === "POST") {
      return criarChamadoPortal(request, env, decodeURIComponent(portalApi[1]), ctx);
    }
    if (pathname === "/api/coletor/telemetria" && request.method === "POST") {
      return coletorTelemetria(request, env);
    }

    // ---- Coletor na rede do provedor (segredo do tenant/global) ----
    if (pathname === "/api/coletor/coletas/pendentes" && request.method === "GET") {
      return coletorPendentes(request, env);
    }
    const concluirColeta = pathname.match(/^\/api\/coletor\/coletas\/(\d+)\/resultado$/);
    if (concluirColeta && request.method === "POST") {
      return coletorConcluir(request, env, Number(concluirColeta[1]));
    }

    // ---- Webhook de assinaturas (gateway; segredo próprio) ----
    if (pathname === "/api/assinaturas/webhook" && request.method === "POST") {
      return webhookAssinatura(request, env);
    }
    if (pathname === "/api/assinaturas/webhook/asaas" && request.method === "POST") {
      return webhookAsaas(request, env);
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
      /^\/api\/public\/([^/]+)\/(contexto|enviar|rede|status|confirmar|mensagens)$/,
    );
    if (publica) {
      const token = decodeURIComponent(publica[1]);
      if (publica[2] === "contexto" && request.method === "GET") {
        return contextoPublico(env, token);
      }
      if (publica[2] === "status" && request.method === "GET") {
        return statusPublico(env, token);
      }
      if (publica[2] === "confirmar" && request.method === "POST") {
        return confirmarResolucaoPublica(request, env, token);
      }
      if (publica[2] === "mensagens" && request.method === "POST") {
        return adicionarMensagemClientePublica(request, env, token);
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
      if (await bloquearSeAssinaturaVencida(env.DB, identidade)) {
        return servirAsset(env, new URL("/bloqueado.html", url.origin));
      }
      return servirAsset(env, new URL("/atendimento/", url.origin));
    }

    // ---- Página de pagamento da assinatura (acessível mesmo bloqueado) ----
    if (pathname === "/assinatura") {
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
      if (await bloquearSeAssinaturaVencida(env.DB, identidade)) {
        return servirAsset(env, new URL("/bloqueado.html", url.origin));
      }
      return servirAsset(env, new URL("/atendimento/", url.origin));
    }

    // ---- Página de registro de campo (offline-first) ----
    if (pathname === "/campo") {
      const identidade = await identidadeAtendente(request, env);
      if (!identidade) {
        return Response.redirect(new URL("/login", url.origin).toString(), 302);
      }
      if (await bloquearSeAssinaturaVencida(env.DB, identidade)) {
        return servirAsset(env, new URL("/bloqueado.html", url.origin));
      }
      return servirAsset(env, new URL("/campo.html", url.origin));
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
    await executarCron(env, new Date());
  },
} satisfies ExportedHandler<Env>;
