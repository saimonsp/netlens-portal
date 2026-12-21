// Tema claro/escuro compartilhado por todas as telas: aplica o salvo (ou o
// do sistema) e liga qualquer botão com [data-tema-toggle] (rótulo opcional
// em [data-tema-rotulo]). Chave única: netlens-tema.
(function () {
  function temaAtual() {
    var t = document.documentElement.dataset.tema;
    if (t) return t;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "escuro"
      : "claro";
  }
  function sincronizarBotoes() {
    var escuro = temaAtual() === "escuro";
    document.querySelectorAll("[data-tema-toggle]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(escuro));
      b.title = escuro ? "Mudar para tema claro" : "Mudar para tema escuro";
      var rotulo = b.querySelector("[data-tema-rotulo]");
      if (rotulo) rotulo.textContent = escuro ? "Tema claro" : "Tema escuro";
      if (b.querySelector(".switch")) b.classList.toggle("ligado", escuro);
    });
  }
  function aplicar(tema) {
    if (tema) document.documentElement.dataset.tema = tema;
    sincronizarBotoes();
  }
  function alternar() {
    var novo = temaAtual() === "escuro" ? "claro" : "escuro";
    try { localStorage.setItem("netlens-tema", novo); } catch (e) {}
    aplicar(novo);
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-tema-toggle]")) alternar();
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { sincronizarBotoes(); });
  } else {
    sincronizarBotoes();
  }
})();
