(function () {
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(window.location.search);

  function mostrar(viewId) {
    ["view-login", "view-primeiro", "view-recuperar", "view-redefinir"].forEach(function (id) {
      $(id).hidden = id !== viewId;
    });
    var cartao = document.querySelector(".login-cartao");
    if (cartao) cartao.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  function limparAlertas() {
    $("login-alerta").hidden = true;
    $("login-alerta").textContent = "";
    $("login-sucesso").hidden = true;
    $("login-sucesso").textContent = "";
  }
  function erro(msg) {
    limparAlertas();
    var el = $("login-alerta");
    el.hidden = false;
    el.textContent = msg;
    el.scrollIntoView({ block: "nearest" });
  }
  function sucesso(msg) {
    limparAlertas();
    var el = $("login-sucesso");
    el.hidden = false;
    el.textContent = msg;
    el.scrollIntoView({ block: "nearest" });
  }
  async function lerJson(resposta) {
    var corpo = await resposta.json().catch(function () { return {}; });
    if (!resposta.ok) throw new Error(corpo.erro || "Erro " + resposta.status);
    return corpo;
  }
  function ocupado(botao, ocupadoFlag, textoOcupado) {
    if (ocupadoFlag) {
      botao.dataset.texto = botao.textContent;
      botao.disabled = true;
      botao.textContent = textoOcupado;
    } else {
      botao.disabled = false;
      botao.textContent = botao.dataset.texto || botao.textContent;
    }
  }

  // Olho de mostrar/ocultar senha
  document.querySelectorAll("[data-olho]").forEach(function (botao) {
    botao.addEventListener("click", function () {
      var entrada = $(botao.dataset.olho);
      var mostrarSenha = entrada.type === "password";
      entrada.type = mostrarSenha ? "text" : "password";
      botao.setAttribute("aria-pressed", String(mostrarSenha));
      botao.setAttribute("aria-label", mostrarSenha ? "Ocultar senha" : "Mostrar senha");
    });
  });

  // Mensagens vindas da URL (Google, senha alterada)
  var mensagensGoogle = {
    google_cancelado: "Login com Google cancelado.",
    google_falhou: "Não foi possível concluir o login com Google. Tente de novo.",
    google_token_invalido: "Resposta inválida do Google. Tente de novo.",
    google_nao_configurado: "Login com Google ainda não foi configurado neste provedor. Entre com e-mail e senha.",
    google_nao_cadastrado: "Esta conta Google ainda não foi cadastrada. Peça ao administrador para cadastrar seu e-mail ou entre com e-mail e senha.",
    conta_desativada: "Esta conta está desativada. Fale com o administrador.",
    login_invalido: "E-mail ou senha incorretos.",
    usuario_inativo: "Esta conta está desativada. Fale com o administrador.",
    rate_limit: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  };
  var codigoErro = params.get("erro");
  if (codigoErro && mensagensGoogle[codigoErro]) erro(mensagensGoogle[codigoErro]);
  if (params.get("ok") === "senha_alterada") {
    sucesso("Senha alterada com sucesso. Entre com a nova senha.");
  }

  // Modo redefinir (link do e-mail) tem prioridade; senão, só um aviso
  // discreto quando não existe nenhum usuário (sem trocar a tela sozinho).
  var tokenRedefinir = params.get("redefinir");
  if (tokenRedefinir) {
    mostrar("view-redefinir");
    $("red-nova").required = true;
    $("red-confirmar").required = true;
  } else {
    (async function () {
      try {
        var estado = await lerJson(await fetch("/api/auth/estado"));
        if (!estado.temUsuarios) $("aviso-primeiro").hidden = false;
      } catch (e) { /* mantém a tela de entrar; o envio mostra o erro */ }
    })();
  }

  // Navegação entre as telas
  $("btn-criar-primeiro").addEventListener("click", function () {
    limparAlertas();
    mostrar("view-primeiro");
    $("pri-nome").focus();
  });
  $("btn-esqueci").addEventListener("click", function () {
    var email = $("login-email").value.trim();
    if (email) $("rec-email").value = email;
    limparAlertas();
    mostrar("view-recuperar");
    $("rec-email").focus();
  });
  document.querySelectorAll("[data-voltar-login]").forEach(function (b) {
    b.addEventListener("click", function () {
      limparAlertas();
      mostrar("view-login");
      $("login-email").focus();
    });
  });

  // Entrar
  $("form-login").addEventListener("submit", async function (evento) {
    evento.preventDefault();
    limparAlertas();
    var botao = $("btn-login");
    ocupado(botao, true, "Entrando…");
    try {
      await lerJson(
        await fetch("/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: $("login-email").value.trim(),
            senha: $("login-senha").value,
          }),
        }),
      );
      window.location.href = "/";
    } catch (e) {
      erro(e instanceof Error ? e.message : "Não consegui entrar.");
      ocupado(botao, false);
      $("login-senha").select();
    }
  });

  // Primeiro acesso: criar administrador
  $("form-primeiro").addEventListener("submit", async function (evento) {
    evento.preventDefault();
    limparAlertas();
    if ($("pri-senha").value !== $("pri-confirmar").value) {
      erro("A confirmação não confere com a senha.");
      $("pri-confirmar").focus();
      return;
    }
    var botao = $("btn-primeiro");
    ocupado(botao, true, "Criando…");
    try {
      await lerJson(
        await fetch("/api/auth/primeiro-admin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            nome: $("pri-nome").value.trim(),
            email: $("pri-email").value.trim(),
            senha: $("pri-senha").value,
          }),
        }),
      );
      window.location.href = "/";
    } catch (e) {
      erro(e instanceof Error ? e.message : "Não consegui criar o administrador.");
      ocupado(botao, false);
    }
  });

  // Recuperar: enviar link (resposta sempre genérica)
  $("form-recuperar").addEventListener("submit", async function (evento) {
    evento.preventDefault();
    limparAlertas();
    var botao = $("btn-recuperar");
    ocupado(botao, true, "Enviando…");
    try {
      await fetch("/api/auth/recuperar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: $("rec-email").value.trim() }),
      });
      sucesso("Se o e-mail estiver cadastrado, enviamos um link de redefinição (válido por 1 hora).");
    } catch (e) {
      erro("Não consegui enviar o pedido agora. Tente de novo.");
    } finally {
      ocupado(botao, false);
    }
  });

  // Redefinir: salvar nova senha
  $("form-redefinir").addEventListener("submit", async function (evento) {
    evento.preventDefault();
    limparAlertas();
    if ($("red-nova").value !== $("red-confirmar").value) {
      erro("A confirmação não confere com a nova senha.");
      $("red-confirmar").focus();
      return;
    }
    var botao = $("btn-redefinir");
    ocupado(botao, true, "Salvando…");
    try {
      await lerJson(
        await fetch("/api/auth/redefinir-senha", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            token: tokenRedefinir,
            novaSenha: $("red-nova").value,
          }),
        }),
      );
      window.location.href = "/login?ok=senha_alterada";
    } catch (e) {
      erro(e instanceof Error ? e.message : "Não consegui salvar a nova senha.");
      ocupado(botao, false);
    }
  });
})();
