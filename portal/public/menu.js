// Definições centralizadas dos menus das sidebars (admin e painel).
const MENU_BLOCKS = {
 "admin-nav": [
  "<span class=\"sidebar-titulo\">Plataforma</span>",
  "<button type=\"button\" class=\"menu-item ativa\" data-alvo=\"sec-dashboard\" data-titulo=\"Dashboard\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 14a8 8 0 0 1 16 0\"/><path d=\"M12 14l4-5\"/><circle cx=\"12\" cy=\"14\" r=\"1.6\" fill=\"currentColor\"/><path d=\"M2 20h20\"/></svg>\n          <span>Dashboard</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-alvo=\"sec-provedores\" data-titulo=\"Provedores\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"2\"/><path d=\"M9 21v-4h6v4M8 7h2M8 11h2M14 7h2M14 11h2\"/></svg>\n          <span>Provedores</span><span class=\"aba-badge\" id=\"badge-provedores\" hidden>0</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-alvo=\"sec-cobranca\" data-titulo=\"Cobrança\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"2\" y=\"5\" width=\"20\" height=\"14\" rx=\"2\"/><path d=\"M2 10h20\"/></svg>\n          <span>Cobrança</span><span class=\"aba-badge\" id=\"badge-cobranca\" hidden>0</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-alvo=\"sec-integracoes\" data-titulo=\"Integrações\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3\"/><path d=\"M7 7h10v5a5 5 0 0 1-5 5 5 5 0 0 1-5-5z\"/><path d=\"M12 17v4\"/></svg>\n          <span>Integrações</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-alvo=\"sec-usuarios\" data-titulo=\"Usuários admin\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/></svg>\n          <span>Usuários admin</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-alvo=\"sec-saude\" data-titulo=\"Saúde\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M22 12h-4l-3 9L9 3l-3 9H2\"/></svg>\n          <span>Saúde</span><span class=\"aba-badge\" id=\"badge-saude\" hidden>0</span>\n        </button>"
 ],
 "admin-conta": [
  "<span class=\"sidebar-titulo\">Conta</span>",
  "<a class=\"menu-item\" href=\"/\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 14a8 8 0 0 1 16 0\"/><path d=\"M12 14l4-5\"/><circle cx=\"12\" cy=\"14\" r=\"1.6\" fill=\"currentColor\"/><path d=\"M2 20h20\"/></svg>\n          <span>Painel do provedor</span>\n        </a>"
 ],
 "painel-nav": [
  "<span class=\"sidebar-titulo\">Menu</span>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/\" aria-current=\"page\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 14a8 8 0 0 1 16 0\"/><path d=\"M12 14l4-5\"/><circle cx=\"12\" cy=\"14\" r=\"1.6\" fill=\"currentColor\"/><path d=\"M2 20h20\"/></svg>\n          <span>Visão geral</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/chamados\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 9h18M8 14h5M8 17h8\"/></svg>\n          <span>Chamados</span><span class=\"aba-badge\" id=\"aba-badge-chamados\" hidden>0</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/novo\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 8v8M8 12h8\"/></svg>\n          <span>Novo chamado</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/agenda\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M16 2v4M8 2v4M3 10h18\"/></svg>\n          <span>Agenda</span><span class=\"aba-badge\" id=\"aba-badge-agenda\" hidden>0</span>\n        </button>",
  "<a class=\"menu-item\" href=\"/campo\" style=\"text-decoration:none\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.6\"/></svg>\n          <span>Registro de campo</span>\n        </a>"
 ],
 "painel-admin": [
  "<span class=\"sidebar-titulo\">Configurações (admin)</span>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/assinatura\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"2\" y=\"5\" width=\"20\" height=\"14\" rx=\"2\"/><path d=\"M2 10h20\"/></svg>\n          <span>Minha assinatura</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/usuarios\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/></svg>\n          <span>Usuários</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/grupos\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2\"/><circle cx=\"17\" cy=\"7\" r=\"3\"/><path d=\"M21 21v-2a3 3 0 0 0-2-2.8\"/></svg>\n          <span>Grupos/filas</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/categorias\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\"1.2\" fill=\"currentColor\"/></svg>\n          <span>Categorias</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/kb\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 19.5A2.5 2.5 0 0 1 6.5 17H20\"/><path d=\"M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z\"/></svg>\n          <span>Base de conhecimento</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/automacoes\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13 2L3 14h7l-1 8 10-12h-7l1-8z\"/></svg>\n          <span>Automações</span>\n        </button>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/tokens\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4\"/></svg>\n          <span>Tokens de API</span>\n        </button>"
 ],
 "painel-conta": [
  "<span class=\"sidebar-titulo\">Conta</span>",
  "<button type=\"button\" class=\"menu-item\" data-rota=\"/conta\">\n          <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"4\" y=\"10\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\"/></svg>\n          <span>Alterar senha</span>\n        </button>"
 ]
};

function initMenus() {
  document.querySelectorAll("[data-menu-container]").forEach(function (el) {
    var key = el.getAttribute("data-menu-container");
    if (MENU_BLOCKS[key]) el.innerHTML = MENU_BLOCKS[key].join("\n");
  });
}
// O script é carregado no fim do body: se os contêineres já existem, injeta
// AGORA (antes dos scripts seguintes ligarem os cliques nos itens).
if (document.querySelector("[data-menu-container]") || document.readyState !== "loading") {
  initMenus();
} else {
  document.addEventListener("DOMContentLoaded", initMenus);
}
