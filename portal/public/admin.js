// Portal de administração da plataforma: mesmo layout do painel
// (menu lateral + barra superior de status), com Dashboard, Provedores,
// Cobrança, Usuários admin e Saúde. As telas de cadastro mostram primeiro
// a lista do que já existe; o formulário só abre ao clicar em "Novo"
// (ou em "Configurar"/"Gerenciar" num item da lista).

const $ = (id) => document.getElementById(id);

// Mensagens de validação nativas do navegador em pt-BR.
document
  .querySelectorAll("input[required], select[required], textarea[required]")
  .forEach((el) => {
    el.addEventListener("invalid", () => {
      el.setCustomValidity(
        el.validity.valueMissing
          ? "Preencha este campo."
          : el.validity.typeMismatch
            ? "Valor inválido para este campo."
            : "Valor inválido.",
      );
    });
    el.addEventListener("input", () => el.setCustomValidity(""));
    el.addEventListener("change", () => el.setCustomValidity(""));
  });

async function lerJson(resp) {
  const corpo = await resp.json().catch(() => ({}));
  if (resp.status === 401) window.location.href = "/login";
  if (!resp.ok) throw new Error(corpo.erro || `Erro ${resp.status}`);
  return corpo;
}

function erroAdmin(texto) {
  $("admin-erro").textContent = texto;
  $("admin-ok").textContent = "";
}
function okAdmin(texto) {
  $("admin-ok").textContent = texto;
  $("admin-erro").textContent = "";
}

function formatarBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1)} MB`;
}

function iniciais(nome) {
  const partes = String(nome || "?").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

const STATUS_LABEL = {
  ativa: "Em dia",
  past_due: "Em atraso",
  bloqueada: "Bloqueado",
  cancelada: "Cancelado",
  trial: "Trial",
};

function badgeAssinatura(status) {
  const span = document.createElement("span");
  span.className = `badge badge-admin-${status || "trial"}`;
  span.textContent = STATUS_LABEL[status] || status || "—";
  return span;
}

function avatar(nome) {
  const span = document.createElement("span");
  span.className = "usuario-avatar usuario-avatar-mini";
  span.setAttribute("aria-hidden", "true");
  span.textContent = iniciais(nome);
  return span;
}

function botaoSecundario(texto, aoClicar) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "secundario";
  btn.textContent = texto;
  btn.addEventListener("click", aoClicar);
  return btn;
}

function itemVazio(texto) {
  const li = document.createElement("li");
  li.className = "admin-item";
  const p = document.createElement("p");
  p.className = "chamado-meta";
  p.style.margin = "0";
  p.textContent = texto;
  li.appendChild(p);
  return li;
}

// ---- menu lateral + drawer (celular) ----
function fecharDrawer() {
  $("sidebar").classList.remove("aberta");
  $("app-overlay").hidden = true;
  $("btn-menu").setAttribute("aria-expanded", "false");
}

function mostrarSecao(alvo) {
  document.querySelectorAll("#sec-dashboard,#sec-provedores,#sec-cobranca,#sec-integracoes,#sec-usuarios,#sec-saude")
    .forEach((s) => { s.hidden = s.id !== alvo; });
  if (alvo === "sec-integracoes") carregarIntegracoes();
  if (alvo === "sec-cobranca") {
    renderizarCobranca();
    carregarEventosGateway();
  }
  document.querySelectorAll("[data-alvo]").forEach((btn) => {
    const ativa = btn.dataset.alvo === alvo;
    btn.classList.toggle("ativa", ativa);
    if (ativa) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  const btn = document.querySelector(`[data-alvo="${alvo}"]`);
  if (btn && btn.dataset.titulo) $("titulo-tela").textContent = btn.dataset.titulo;
  fecharDrawer();
  erroAdmin(""); okAdmin("");
}

document.querySelectorAll("[data-alvo]").forEach((btn) => {
  btn.addEventListener("click", () => mostrarSecao(btn.dataset.alvo));
});

$("btn-menu").addEventListener("click", () => {
  const aberta = !$("sidebar").classList.contains("aberta");
  $("sidebar").classList.toggle("aberta", aberta);
  $("app-overlay").hidden = !aberta;
  $("btn-menu").setAttribute("aria-expanded", String(aberta));
});
$("btn-sidebar-fechar").addEventListener("click", fecharDrawer);
$("app-overlay").addEventListener("click", fecharDrawer);

$("admin-sair").addEventListener("click", async () => {
  try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* ignora */ }
  window.location.href = "/login";
});
$("btn-atualizar").addEventListener("click", async () => {
  await Promise.all([carregarSaude(), carregarDashboard(), carregarTenants()]);
});

// ---- usuário atual (rodapé da lateral) ----
async function carregarUsuarioAtual() {
  try {
    const corpo = await lerJson(await fetch("/api/auth/eu"));
    const u = corpo.usuario;
    $("usuario-nome").textContent = u.nome || u.email;
    $("usuario-iniciais").textContent = iniciais(u.nome || u.email);
    $("usuario-atual").hidden = false;
  } catch { /* sem usuário: o guard de rota já redirecionou */ }
}

// ---- saúde + barra de status ----
function badgeEstado(estado) {
  const span = document.createElement("span");
  span.className = `badge ${estado === "ok" ? "badge-admin-ativa" : estado === "aviso" ? "badge-admin-trial" : "badge-admin-bloqueada"}`;
  span.textContent = estado === "ok" ? "OK" : estado === "aviso" ? "Aviso" : "Erro";
  return span;
}

async function carregarSaude() {
  const ul = $("saude-servicos");
  try {
    const resp = await fetch("/api/admin/saude");
    if (resp.status === 401) { window.location.href = "/login"; return; }
    const d = await resp.json().catch(() => ({}));
    ul.innerHTML = "";
    for (const s of d.servicos || []) {
      const li = document.createElement("li");
      li.className = `saude-card ${s.estado}`;
      const topo = document.createElement("div");
      topo.className = "saude-card-topo";
      const nome = document.createElement("span");
      nome.textContent = s.nome;
      topo.append(nome, badgeEstado(s.estado));
      const det = document.createElement("p");
      det.textContent = s.detalhe;
      li.append(topo, det);
      ul.appendChild(li);
    }
    $("admin-saude").textContent = `Gerado em ${new Date(d.geradoEm).toLocaleString("pt-BR")}`;
    const banco = (d.servicos || []).find((s) => s.id === "banco");
    const badge = $("status-db");
    badge.textContent = `Banco ${banco && banco.estado === "ok" ? "ok" : "erro"}`;
    badge.className = `badge ${banco && banco.estado === "ok" ? "badge-admin-ativa" : "badge-admin-bloqueada"}`;

    // Alerta no dashboard: erro em qualquer serviço ou aviso em serviço essencial
    // (integrações opcionais não configuradas não devem virar alerta fixo).
    const ESSENCIAIS = ["worker", "banco", "r2", "assets", "asaas", "cron"];
    const problemas = (d.servicos || []).filter(
      (s) => s.estado === "erro" || (s.estado === "aviso" && ESSENCIAIS.includes(s.id)),
    );
    const alerta = $("alerta-saude");
    if (problemas.length) {
      const temErro = problemas.some((s) => s.estado === "erro");
      alerta.hidden = false;
      alerta.className = `alerta-saude ${temErro ? "erro" : "aviso"}`;
      $("alerta-saude-texto").textContent =
        `${problemas.length} serviço(s) com atenção: ` +
        problemas.map((s) => `${s.nome} (${s.estado === "erro" ? "erro" : "aviso"})`).join(", ") + ".";
    } else {
      alerta.hidden = true;
    }
    const badgeSaude = $("badge-saude");
    badgeSaude.hidden = !problemas.length;
    badgeSaude.textContent = String(problemas.length);

    // card de serviços no dashboard (saudáveis × não saudáveis no mesmo card)
    const servicos = d.servicos || [];
    const saudaveis = servicos.filter((s) => s.estado === "ok");
    const naoSaudaveis = servicos.filter((s) => s.estado !== "ok");
    const numServicos = $("kpi-servicos-ok");
    numServicos.textContent = String(saudaveis.length);
    numServicos.className = `metrica-numero ${
      naoSaudaveis.some((s) => s.estado === "erro") ? "erro" : naoSaudaveis.length ? "aviso" : "ok"
    }`;
    const textoServicos = naoSaudaveis.length
      ? `${naoSaudaveis.length} com atenção: ${naoSaudaveis.map((s) => s.nome).join(", ")}`
      : "todos os serviços respondendo";
    $("kpi-servicos-ruins").textContent = textoServicos;
    $("kpi-servicos-ruins").title = textoServicos;
  } catch (e) {
    $("admin-saude").textContent = `Saúde indisponível: ${e.message || ""}`;
    const badge = $("status-db");
    badge.textContent = "Banco erro";
    badge.className = "badge badge-admin-bloqueada";
    $("alerta-saude").hidden = true;
    $("badge-saude").hidden = true;
  }
}
$("btn-saude").addEventListener("click", carregarSaude);
$("alerta-saude").addEventListener("click", () => mostrarSecao("sec-saude"));

// ---- integrações (Asaas etc.) ----
async function carregarIntegracoes() {
  try {
    const d = await lerJson(await fetch("/api/admin/integracoes"));
    const a = d.asaas;
    const amb = $("int-asaas-ambiente");
    amb.textContent = a.ambiente === "sandbox" ? "Sandbox" : "Produção";
    amb.className = `badge ${a.ambiente === "sandbox" ? "badge-admin-past_due" : "badge-admin-ativa"}`;
    const origem = (c) => c.configurado ? `${c.final} (${c.origem === "painel" ? "painel" : "ambiente"})` : "não configurada";
    $("int-asaas-resumo").textContent =
      `Chave: ${origem(a.apiKey)} · Webhook: ${origem(a.webhookToken)} · ${a.tenantsComAssinatura} provedor(es) com assinatura · ${a.eventosRecebidos} evento(s) recebido(s)` +
      (a.ultimoEventoEm ? ` · último em ${new Date(a.ultimoEventoEm).toLocaleString("pt-BR")}` : "");
    $("int-webhook-url").textContent = a.webhookUrl;
    $("int-api-url").value = a.apiUrl;
    $("int-plano-valor").value = a.planoValorMensal ?? "";
  } catch (e) { erroAdmin(`Integrações indisponíveis: ${e.message || ""}`); }
}

$("btn-integracoes").addEventListener("click", carregarIntegracoes);

$("form-integracoes").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const corpo = { apiUrl: $("int-api-url").value.trim() };
  const chave = $("int-api-key").value.trim();
  if (chave) corpo.apiKey = chave;
  const token = $("int-webhook-token").value.trim();
  if (token) corpo.webhookToken = token;
  corpo.planoValorMensal = $("int-plano-valor").value.trim() === "" ? null : Number($("int-plano-valor").value);
  if ($("int-limpar").checked) corpo.limpar = ["ASAAS_API_KEY", "ASAAS_API_URL", "ASAAS_WEBHOOK_TOKEN"];
  try {
    await lerJson(await fetch("/api/admin/integracoes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    }));
    $("int-api-key").value = "";
    $("int-webhook-token").value = "";
    $("int-limpar").checked = false;
    okAdmin("Integração salva.");
    await carregarIntegracoes();
    await carregarSaude();
  } catch (e) { erroAdmin(e.message); }
});

$("int-testar").addEventListener("click", async () => {
  erroAdmin("");
  try {
    const d = await lerJson(await fetch("/api/admin/integracoes/asaas/testar", { method: "POST" }));
    okAdmin(`Conexão com o Asaas OK (${d.ambiente}).`);
  } catch (e) { erroAdmin(e.message); }
});

// ---- Catálogo de planos (Integrações) ----

let planosCache = [];
let planoEditandoId = null;

function cancelarEdicaoPlano() {
  planoEditandoId = null;
  $("plano-id").value = "";
  $("form-plano").reset();
  $("plano-codigo").disabled = false;
  $("plano-ativo-linha").hidden = true;
  $("btn-salvar-plano").textContent = "Adicionar plano";
  $("btn-cancelar-plano").hidden = true;
}

function editarPlano(pl) {
  planoEditandoId = pl.id;
  $("plano-id").value = String(pl.id);
  $("plano-codigo").value = pl.codigo;
  $("plano-codigo").disabled = true;
  $("plano-nome").value = pl.nome;
  $("plano-valor").value = pl.valorMensal ?? "";
  $("plano-ordem").value = String(pl.ordem ?? 0);
  $("plano-descricao").value = pl.descricao || "";
  $("plano-ativo").checked = !!pl.ativo;
  $("plano-ativo-linha").hidden = false;
  $("btn-salvar-plano").textContent = "Salvar plano";
  $("btn-cancelar-plano").hidden = false;
  $("plano-erro").textContent = "";
  $("plano-ok").textContent = "";
  $("plano-nome").focus();
}

function popularDatalistPlanos() {
  const dl = $("planos-datalist");
  if (!dl) return;
  dl.replaceChildren();
  for (const pl of planosCache.filter((x) => x.ativo)) {
    const opt = document.createElement("option");
    opt.value = pl.codigo;
    opt.label = pl.nome;
    dl.appendChild(opt);
  }
}

async function carregarPlanos() {
  const ul = $("lista-planos-admin");
  try {
    const d = await lerJson(await fetch("/api/admin/planos"));
    planosCache = d.planos || [];
    popularDatalistPlanos();
    if (!ul) return;
    ul.replaceChildren();
    if (!planosCache.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhum plano no catálogo ainda.";
      ul.appendChild(li);
      return;
    }
    for (const pl of planosCache) {
      const li = document.createElement("li");
      const rotulo = document.createElement("span");
      const valor = pl.valorMensal > 0
        ? `R$ ${pl.valorMensal.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
        : "valor único";
      rotulo.textContent = `${pl.codigo} · ${pl.nome} · ${valor}${pl.descricao ? ` · ${pl.descricao}` : ""}${pl.ativo ? "" : " (inativo)"}`;
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "secundario";
      editar.textContent = "Editar";
      editar.addEventListener("click", () => editarPlano(pl));
      const excluir = document.createElement("button");
      excluir.type = "button";
      excluir.className = "secundario";
      excluir.textContent = "Excluir";
      excluir.addEventListener("click", async () => {
        if (!window.confirm(`Excluir o plano "${pl.nome}" (${pl.codigo})?`)) return;
        try {
          await lerJson(
            await fetch(`/api/admin/planos/${pl.id}/excluir`, { method: "POST" }),
          );
          if (planoEditandoId === pl.id) cancelarEdicaoPlano();
          $("plano-ok").textContent = "Plano excluído.";
          await carregarPlanos();
        } catch (e) {
          $("plano-erro").textContent = e.message;
        }
      });
      li.append(rotulo, " ", editar, " ", excluir);
      ul.appendChild(li);
    }
  } catch (e) {
    if (ul) ul.textContent = `Catálogo indisponível: ${e.message}`;
  }
}

$("form-plano").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("plano-erro").textContent = "";
  $("plano-ok").textContent = "";
  const corpo = {
    codigo: $("plano-codigo").value.trim().toLowerCase(),
    nome: $("plano-nome").value.trim(),
    valorMensal: $("plano-valor").value.trim() === "" ? 0 : Number($("plano-valor").value),
    ordem: $("plano-ordem").value.trim() === "" ? 0 : Number($("plano-ordem").value),
    descricao: $("plano-descricao").value.trim(),
  };
  if (planoEditandoId !== null) {
    corpo.id = planoEditandoId;
    corpo.ativo = $("plano-ativo").checked;
  }
  try {
    await lerJson(
      await fetch("/api/admin/planos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      }),
    );
    $("plano-ok").textContent = planoEditandoId !== null ? "Plano atualizado." : "Plano criado.";
    cancelarEdicaoPlano();
    await carregarPlanos();
  } catch (e) {
    $("plano-erro").textContent = e.message;
  }
});

$("btn-cancelar-plano").addEventListener("click", cancelarEdicaoPlano);

void carregarPlanos();

// ---- dashboard ----
async function carregarDashboard() {
  try {
    const d = await lerJson(await fetch("/api/admin/dashboard"));
    $("kpi-total").textContent = d.totalProvedores;
    $("kpi-ativos-sub").textContent = `${d.ativos} ativos agora`;
    $("kpi-emdia").textContent = d.emDia;
    $("kpi-atraso").textContent = d.emAtraso;
    $("kpi-bloqueados").textContent = d.bloqueados;
    $("kpi-trial").textContent = d.emTrial;
    $("kpi-chamados").textContent = d.totalChamados;
    $("kpi-chamados-sub").textContent = "em todos os provedores";
    $("kpi-usuarios").textContent = d.totalUsuarios;
    $("kpi-usuarios-sub").textContent =
      `${d.usuariosAtivos ?? 0} ativos · ${d.usuariosInativos ?? 0} inativos`;
    $("kpi-fotos").textContent = d.totalFotos;
    $("kpi-fotos-sub").textContent = formatarBytes(d.bytesFotos);

    // barra de status + badges do menu
    $("status-resumo").textContent =
      `${d.totalProvedores} provedores · ${d.emAtraso} em atraso · ${d.bloqueados} bloqueados`;
    const bProv = $("badge-provedores");
    bProv.textContent = String(d.totalProvedores);
    bProv.hidden = d.totalProvedores === 0;
    const bCob = $("badge-cobranca");
    bCob.textContent = String(d.emAtraso);
    bCob.hidden = d.emAtraso === 0;

    const ul = $("dash-provedores");
    ul.innerHTML = "";
    if (!(d.provedores || []).length) {
      ul.appendChild(itemVazio("Nenhum provedor cadastrado ainda. Use Provedores → Novo provedor."));
    }
    for (const t of d.provedores || []) {
      const li = document.createElement("li");
      li.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const titulo = document.createElement("div");
      titulo.className = "admin-item-titulo";
      const nomeSpan = document.createElement("span");
      nomeSpan.textContent = t.nome;
      titulo.append(nomeSpan, badgeAssinatura(t.assinaturaStatus));
      if (t.plano) {
        const plano = document.createElement("span");
        plano.className = "badge";
        plano.textContent = t.plano;
        titulo.appendChild(plano);
      }
      const meta = document.createElement("div");
      meta.className = "admin-item-meta";
      meta.textContent =
        `ASN ${t.asn} · chamados ${t.uso.chamados} · usuários ${t.uso.usuarios}` +
        ` · fotos ${t.uso.fotos} (${formatarBytes(t.uso.bytesFotos)}) · coletas ${t.uso.coletas}` +
        (t.assinaturaExpiraEm ? ` · expira ${new Date(t.assinaturaExpiraEm).toLocaleDateString("pt-BR")}` : "");
      main.append(titulo, meta);
      const acoes = document.createElement("div");
      acoes.className = "admin-item-acoes";
      const linkExport = document.createElement("a");
      linkExport.className = "secundario";
      linkExport.href = `/api/admin/tenants/${t.id}/exportar`;
      linkExport.textContent = "Exportar dados";
      acoes.appendChild(linkExport);
      li.append(avatar(t.nome), main, acoes);
      ul.appendChild(li);
    }
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

// ---- provedores: lista primeiro, formulário ao clicar ----
let tenantsCache = [];

function preencherSelectUsuarios() {
  const sel = $("usr-provedor");
  const atual = sel.value;
  sel.innerHTML = "";
  for (const t of tenantsCache) {
    const opt = document.createElement("option");
    opt.value = String(t.id);
    opt.textContent = `${t.nome} (${STATUS_LABEL[t.assinaturaStatus] || t.assinaturaStatus})`;
    sel.appendChild(opt);
  }
  if (atual && tenantsCache.some((t) => String(t.id) === atual)) sel.value = atual;
}

async function carregarTenants() {
  const ul = $("admin-lista-tenants");
  try {
    const dados = await lerJson(await fetch("/api/admin/tenants"));
    tenantsCache = dados.tenants || [];
    $("provedores-meta").textContent = tenantsCache.length
      ? `${tenantsCache.length} provedor(es) cadastrado(s).`
      : "Nenhum provedor ainda — clique em Novo provedor.";
    ul.innerHTML = "";
    if (!tenantsCache.length) {
      ul.appendChild(itemVazio("Nenhum provedor cadastrado ainda."));
    }
    for (const tnt of tenantsCache) {
      const li = document.createElement("li");
      li.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const titulo = document.createElement("div");
      titulo.className = "admin-item-titulo";
      const nomeSpan = document.createElement("span");
      nomeSpan.textContent = tnt.nome;
      titulo.append(nomeSpan, badgeAssinatura(tnt.assinaturaStatus));
      if (tnt.plano) {
        const plano = document.createElement("span");
        plano.className = "badge";
        plano.textContent = tnt.plano;
        titulo.appendChild(plano);
      }
      const meta = document.createElement("div");
      meta.className = "admin-item-meta";
      meta.textContent =
        `ASN ${tnt.asn} · desde ${new Date(tnt.criadoEm).toLocaleDateString("pt-BR")}` +
        (tnt.whatsappNumber ? ` · WhatsApp ${tnt.whatsappNumber}` : "");
      main.append(titulo, meta);
      const acoes = document.createElement("div");
      acoes.className = "admin-item-acoes";
      acoes.appendChild(botaoSecundario("Configurar", () => abrirConfig(tnt)));
      const linkExport = document.createElement("a");
      linkExport.className = "secundario";
      linkExport.href = `/api/admin/tenants/${tnt.id}/exportar`;
      linkExport.textContent = "Exportar dados";
      acoes.appendChild(linkExport);
      li.append(avatar(tnt.nome), main, acoes);
      ul.appendChild(li);
    }
    preencherSelectUsuarios();
    renderizarCobranca();
    await carregarUsuariosDoProvedor();
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

function abrirConfig(tnt) {
  $("adm-id").value = String(tnt.id);
  $("cfg-titulo").textContent = `Configurar — ${tnt.nome}`;
  $("adm-nome").value = tnt.nome || "";
  $("adm-asn").value = tnt.asn || "";
  $("adm-whatsapp").value = tnt.whatsappNumber || "";
  $("adm-webhook").value = tnt.webhookUrl || "";
  $("adm-medicao").value = tnt.medicaoUrl || "";
  $("adm-alerta-email").value = tnt.alertaEmailPara || "";
  $("adm-alerta-whats").value = tnt.alertaWhatsappPara || "";
  $("adm-sla-inicio").value = tnt.slaHorarioInicio || "";
  $("adm-sla-fim").value = tnt.slaHorarioFim || "";
  $("adm-sla-dias").value = tnt.slaDias || "";
  $("adm-sla-fuso").value = tnt.slaFuso || "America/Sao_Paulo";
  $("adm-access").checked = !!tnt.accessAtivo;
  $("adm-google").checked = !!tnt.googlePermitirCadastro;
  $("adm-segredo").value = "";
  $("adm-webhook-secret").value = "";
  void carregarEntregasWebhook(tnt.id);
  $("cob-plano").value = tnt.plano || "";
  $("cob-status").value = tnt.assinaturaStatus || "trial";
  $("cob-expira").value = tnt.assinaturaExpiraEm ? tnt.assinaturaExpiraEm.slice(0, 16) : "";
  $("cob-gateway").textContent = tnt.gatewayAssinaturaId
    ? `Assinatura no gateway: ${tnt.gatewayAssinaturaId}`
    : "Sem assinatura no gateway ainda.";
  $("asaas-resultado").hidden = true;
  $("wrap-tenant-config").hidden = false;
  $("wrap-tenant-novo").hidden = true;
  $("adm-nome").focus();
}

const ENTREGA_ROTULO = { entregue: "Entregue", pendente: "Pendente", falhou: "Falhou" };

async function carregarEntregasWebhook(tenantId) {
  const ul = $("adm-entregas");
  ul.innerHTML = "";
  try {
    const dados = await lerJson(await fetch(`/api/admin/tenants/${tenantId}/webhook-entregas`));
    const lista = dados.entregas || [];
    $("adm-entregas-vazia").hidden = lista.length > 0;
    for (const e of lista) {
      const li = document.createElement("li");
      li.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const titulo = document.createElement("div");
      titulo.className = "admin-item-titulo";
      const nome = document.createElement("span");
      nome.textContent = e.tipo;
      const badge = document.createElement("span");
      badge.className = `badge ${e.status === "entregue" ? "badge-admin-ativa" : e.status === "falhou" ? "badge-admin-bloqueada" : "badge-admin-trial"}`;
      badge.textContent = `${ENTREGA_ROTULO[e.status] || e.status}${e.respostaStatus ? ` · HTTP ${e.respostaStatus}` : ""}`;
      titulo.append(nome, badge);
      const meta = document.createElement("div");
      meta.className = "admin-item-meta";
      meta.textContent =
        `${new Date(e.criadoEm).toLocaleString("pt-BR")} · ${e.tentativas} tentativa(s)` +
        (e.erro ? ` · ${e.erro}` : "");
      main.append(titulo, meta);
      li.appendChild(main);
      if (e.status !== "entregue") {
        const acoes = document.createElement("div");
        acoes.className = "admin-item-acoes";
        acoes.appendChild(botaoSecundario("Reenviar", async () => {
          try {
            await lerJson(await fetch(`/api/admin/tenants/${tenantId}/webhook-entregas/${e.id}/reenviar`, { method: "POST" }));
            okAdmin("Entrega reenfileirada.");
            await carregarEntregasWebhook(tenantId);
          } catch (err) { erroAdmin(err.message); }
        }));
        li.appendChild(acoes);
      }
      ul.appendChild(li);
    }
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

$("btn-novo-provedor").addEventListener("click", () => {
  $("wrap-tenant-novo").hidden = false;
  $("wrap-tenant-config").hidden = true;
  $("tn-nome").focus();
});
$("btn-cancelar-novo-provedor").addEventListener("click", () => {
  $("wrap-tenant-novo").hidden = true;
});
$("btn-cancelar-config").addEventListener("click", () => {
  $("wrap-tenant-config").hidden = true;
});

$("form-tenant-config").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const segredoValor = $("adm-segredo").value.trim();
  const webhookSecretValor = $("adm-webhook-secret").value.trim();
  try {
    await lerJson(await fetch(`/api/admin/tenants/${$("adm-id").value}/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nome: $("adm-nome").value,
        asn: $("adm-asn").value,
        whatsappNumber: $("adm-whatsapp").value.trim() || null,
        webhookUrl: $("adm-webhook").value.trim() || null,
        medicaoUrl: $("adm-medicao").value.trim() || null,
        alertaEmailTo: $("adm-alerta-email").value.trim() || null,
        alertaWhatsappTo: $("adm-alerta-whats").value.trim() || null,
        slaHorarioInicio: $("adm-sla-inicio").value || null,
        slaHorarioFim: $("adm-sla-fim").value || null,
        slaDias: $("adm-sla-dias").value.trim() || null,
        slaFuso: $("adm-sla-fuso").value,
        accessAtivo: $("adm-access").checked,
        googlePermitirCadastro: $("adm-google").checked,
        ...(segredoValor ? { equipamentosSecret: segredoValor } : {}),
        ...(webhookSecretValor ? { webhookSecret: webhookSecretValor } : {}),
      }),
    }));
    okAdmin("Configuração salva.");
    $("adm-segredo").value = "";
    $("wrap-tenant-config").hidden = true;
    await carregarTenants();
    await carregarDashboard();
  } catch (e) { erroAdmin(e.message); }
});

$("form-tenant-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  try {
    await lerJson(await fetch("/api/admin/tenants", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nome: $("tn-nome").value,
        asn: $("tn-asn").value.trim() || "0",
        whatsappNumber: $("tn-whats").value.trim() || null,
        primeiroAdmin: {
          nome: $("tn-admin-nome").value,
          email: $("tn-admin-email").value,
          senha: $("tn-admin-senha").value,
        },
      }),
    }));
    okAdmin("Provedor criado com o primeiro administrador.");
    $("form-tenant-novo").reset();
    $("wrap-tenant-novo").hidden = true;
    await carregarTenants();
    await carregarDashboard();
  } catch (e) { erroAdmin(e.message); }
});

// ---- cobrança: visão de pagamentos (quem está em dia × em atraso) ----
function itemCobranca(t) {
  const li = document.createElement("li");
  li.className = "admin-item";
  const main = document.createElement("div");
  main.className = "admin-item-main";
  const titulo = document.createElement("div");
  titulo.className = "admin-item-titulo";
  const nome = document.createElement("span");
  nome.textContent = t.nome;
  titulo.append(nome, badgeAssinatura(t.assinaturaStatus));
  if (t.plano) {
    const plano = document.createElement("span");
    plano.className = "badge";
    plano.textContent = t.plano;
    titulo.appendChild(plano);
  }
  const meta = document.createElement("div");
  meta.className = "admin-item-meta";
  meta.textContent =
    (t.assinaturaExpiraEm
      ? `Vence ${new Date(t.assinaturaExpiraEm).toLocaleString("pt-BR")}`
      : "Sem expiração") +
    (t.gatewayAssinaturaId ? ` · Gateway ${t.gatewayAssinaturaId}` : " · sem assinatura no gateway") +
    (t.trialTerminaEm ? ` · trial até ${new Date(t.trialTerminaEm).toLocaleDateString("pt-BR")}` : "");
  main.append(titulo, meta);
  const acoes = document.createElement("div");
  acoes.className = "admin-item-acoes";
  acoes.appendChild(botaoSecundario("Histórico", () => abrirHistorico(t)));
  acoes.appendChild(botaoSecundario("Configurar", () => {
    mostrarSecao("sec-provedores");
    abrirConfig(t);
  }));
  li.append(avatar(t.nome), main, acoes);
  return li;
}

// ---- histórico de pagamentos de UM provedor ----
function itemHistorico(tituloTexto, dados, badge) {
  const li = document.createElement("li");
  li.className = "admin-item";
  const main = document.createElement("div");
  main.className = "admin-item-main";
  const titulo = document.createElement("div");
  titulo.className = "admin-item-titulo";
  const nome = document.createElement("span");
  nome.textContent = tituloTexto;
  titulo.appendChild(nome);
  if (badge) {
    const b = document.createElement("span");
    b.className = "badge";
    b.textContent = badge;
    titulo.appendChild(b);
  }
  main.appendChild(titulo);
  for (const linha of dados) {
    const meta = document.createElement("div");
    meta.className = "admin-item-meta";
    meta.textContent = linha;
    main.appendChild(meta);
  }
  li.appendChild(main);
  return li;
}

const dataCurta = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");

async function abrirHistorico(t) {
  const wrap = $("wrap-historico");
  wrap.hidden = false;
  $("hist-titulo").textContent = `Histórico de pagamentos — ${t.nome}`;
  $("hist-resumo").textContent = "Carregando…";
  $("hist-cobrancas").innerHTML = "";
  $("hist-eventos").innerHTML = "";
  wrap.scrollIntoView({ behavior: "smooth", block: "start" });
  try {
    const d = await lerJson(await fetch(`/api/admin/tenants/${t.id}/historico`));
    $("hist-resumo").textContent =
      `Plano ${d.tenant.plano || "—"} · status ${d.tenant.status}` +
      (d.tenant.expiraEm ? ` · expira ${new Date(d.tenant.expiraEm).toLocaleString("pt-BR")}` : " · sem expiração") +
      (d.tenant.trialTerminaEm ? ` · trial até ${dataCurta(d.tenant.trialTerminaEm.slice(0, 10))}` : "") +
      (d.tenant.gatewayAssinaturaId ? ` · gateway ${d.tenant.gatewayAssinaturaId}` : " · sem gateway");

    const ulP = $("hist-cobrancas");
    if (d.cobrancasErro) ulP.appendChild(itemVazio(d.cobrancasErro));
    else if (!(d.cobrancas || []).length) ulP.appendChild(itemVazio("Nenhuma cobrança no Asaas."));
    for (const c of d.cobrancas || []) {
      const valor = c.value !== undefined ? ` · R$ ${Number(c.value).toFixed(2)}` : "";
      const li = itemHistorico(
        `Venc. ${dataCurta(c.dueDate)}${valor}`,
        [c.paymentDate ? `Pago em ${dataCurta(c.paymentDate)}` : "Em aberto / atraso"],
        c.status,
      );
      if (c.invoiceUrl) {
        const a = document.createElement("a");
        a.className = "secundario";
        a.href = c.invoiceUrl;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = "Fatura";
        li.appendChild(a);
      }
      ulP.appendChild(li);
    }

    const ulE = $("hist-eventos");
    if (!(d.eventos || []).length) {
      ulE.appendChild(itemVazio("Nenhum evento recebido para este provedor."));
    }
    for (const ev of d.eventos || []) {
      ulE.appendChild(
        itemHistorico(ev.eventId, [new Date(ev.recebidoEm).toLocaleString("pt-BR")], ev.gateway),
      );
    }
  } catch (e) {
    $("hist-resumo").textContent = `Histórico indisponível: ${e.message || ""}`;
  }
}

$("btn-fechar-historico").addEventListener("click", () => {
  $("wrap-historico").hidden = true;
});

function preencherListaCobranca(idUl, itens, vazio) {
  const ul = $(idUl);
  ul.innerHTML = "";
  if (!itens.length) ul.appendChild(itemVazio(vazio));
  for (const t of itens) ul.appendChild(itemCobranca(t));
}

let filtroCobranca = "todos";

// Cada card-resumo é um atalho de filtro: clicar mostra só os provedores daquela situação.
const FILTROS_COBRANCA = {
  todos: { rotulo: "Todos os provedores", casa: () => true },
  ativa: { rotulo: "Em dia", casa: (t) => t.assinaturaStatus === "ativa" },
  past_due: { rotulo: "Em atraso", casa: (t) => t.assinaturaStatus === "past_due" },
  bloqueados: {
    rotulo: "Bloqueados / cancelados",
    casa: (t) => t.assinaturaStatus === "bloqueada" || t.assinaturaStatus === "cancelada",
  },
  trial: { rotulo: "Em trial", casa: (t) => t.assinaturaStatus === "trial" },
};

function renderizarCobranca() {
  $("cob-n-todos").textContent = String(tenantsCache.length);
  $("cob-n-emdia").textContent = String(tenantsCache.filter(FILTROS_COBRANCA.ativa.casa).length);
  $("cob-n-atraso").textContent = String(tenantsCache.filter(FILTROS_COBRANCA.past_due.casa).length);
  $("cob-n-bloq").textContent = String(tenantsCache.filter(FILTROS_COBRANCA.bloqueados.casa).length);
  $("cob-n-trial").textContent = String(tenantsCache.filter(FILTROS_COBRANCA.trial.casa).length);

  const filtro = FILTROS_COBRANCA[filtroCobranca] || FILTROS_COBRANCA.todos;
  document.querySelectorAll(".cob-filtro").forEach((botao) => {
    const ativo = botao.dataset.filtro === filtroCobranca;
    botao.classList.toggle("ativo", ativo);
    if (ativo) botao.setAttribute("aria-pressed", "true");
    else botao.removeAttribute("aria-pressed");
  });
  $("cob-lista-titulo").textContent = filtro.rotulo;
  preencherListaCobranca(
    "cob-lista-filtrada",
    tenantsCache.filter(filtro.casa),
    "Nenhum provedor nesta situação.",
  );

  const atrasados = tenantsCache.filter(FILTROS_COBRANCA.past_due.casa);
  const badge = $("badge-cobranca");
  badge.hidden = !atrasados.length;
  badge.textContent = String(atrasados.length);
}

document.querySelectorAll(".cob-filtro").forEach((botao) => {
  botao.addEventListener("click", () => {
    filtroCobranca = botao.dataset.filtro || "todos";
    renderizarCobranca();
  });
});

// ---- cards do dashboard levam aos dados que mostram ----
function tornarCardClicavel(el, aoClicar) {
  if (!el) return;
  el.classList.add("metrica-clicavel");
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  el.addEventListener("click", aoClicar);
  el.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" || evento.key === " ") {
      evento.preventDefault();
      aoClicar();
    }
  });
}

function irParaCobranca(filtro) {
  filtroCobranca = filtro;
  // mostrarSecao already renders the Cobrança screen with the chosen filter.
  mostrarSecao("sec-cobranca");
}

tornarCardClicavel($("kpi-total").closest(".metrica"), () => mostrarSecao("sec-provedores"));
tornarCardClicavel($("kpi-emdia").closest(".metrica"), () => irParaCobranca("ativa"));
tornarCardClicavel($("kpi-atraso").closest(".metrica"), () => irParaCobranca("past_due"));
tornarCardClicavel($("kpi-bloqueados").closest(".metrica"), () => irParaCobranca("bloqueados"));
tornarCardClicavel($("kpi-trial").closest(".metrica"), () => irParaCobranca("trial"));
tornarCardClicavel($("kpi-chamados").closest(".metrica"), () => mostrarSecao("sec-provedores"));
tornarCardClicavel($("kpi-usuarios").closest(".metrica"), () => mostrarSecao("sec-usuarios"));
tornarCardClicavel($("kpi-fotos").closest(".metrica"), () => mostrarSecao("sec-provedores"));
tornarCardClicavel($("kpi-servicos-ok").closest(".metrica"), () => mostrarSecao("sec-saude"));

async function carregarEventosGateway() {
  const ul = $("cob-eventos");
  try {
    const d = await lerJson(await fetch("/api/admin/integracoes"));
    ul.innerHTML = "";
    const eventos = d.asaas.eventos || [];
    if (!eventos.length) {
      ul.appendChild(itemVazio("Nenhum evento de gateway recebido ainda."));
      return;
    }
    for (const ev of eventos) {
      const li = document.createElement("li");
      li.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const titulo = document.createElement("div");
      titulo.className = "admin-item-titulo";
      const nome = document.createElement("span");
      nome.textContent = ev.eventId;
      const g = document.createElement("span");
      g.className = "badge";
      g.textContent = ev.gateway;
      titulo.append(nome, g);
      const meta = document.createElement("div");
      meta.className = "admin-item-meta";
      meta.textContent =
        new Date(ev.recebidoEm).toLocaleString("pt-BR") +
        (ev.tenantId ? ` · provedor ${ev.tenantId}` : "");
      main.append(titulo, meta);
      li.appendChild(main);
      ul.appendChild(li);
    }
  } catch (e) {
    ul.innerHTML = "";
    ul.appendChild(itemVazio(`Eventos indisponíveis: ${e.message || ""}`));
  }
}

$("btn-cobranca").addEventListener("click", async () => {
  await carregarTenants();
  await carregarEventosGateway();
});

// ---- ações de cobrança dentro da configuração do provedor ----
async function acaoCobranca(url, corpo, mensagem) {
  erroAdmin("");
  const id = $("adm-id").value;
  try {
    await lerJson(await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo || {}),
    }));
    okAdmin(mensagem);
    await carregarTenants();
    await carregarDashboard();
    const t = tenantsCache.find((x) => String(x.id) === id);
    if (t) abrirConfig(t);
  } catch (e) { erroAdmin(e.message); }
}

$("cob-salvar").addEventListener("click", () => {
  const expira = $("cob-expira").value;
  acaoCobranca(`/api/admin/tenants/${$("adm-id").value}/cobranca`, {
    plano: $("cob-plano").value.trim(),
    status: $("cob-status").value,
    expiraEm: expira ? new Date(expira).toISOString() : null,
  }, "Cobrança salva.");
});
$("cob-bloquear").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("adm-id").value}/bloquear`, {}, "Acesso bloqueado."));
$("cob-desbloquear").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("adm-id").value}/desbloquear`, {}, "Acesso desbloqueado."));
$("cob-trial").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("adm-id").value}/trial`, { dias: 14 }, "Trial de 14 dias aberto."));

$("asaas-criar").addEventListener("click", async () => {
  const id = $("adm-id").value;
  erroAdmin("");
  try {
    const dados = await lerJson(await fetch(`/api/admin/tenants/${id}/assinatura`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        valor: Number($("asaas-valor").value),
        vencimento: $("asaas-vencimento").value,
        formaPagamento: $("asaas-forma").value,
        email: $("asaas-email").value.trim(),
        cpfCnpj: $("asaas-documento").value.trim(),
      }),
    }));
    okAdmin("Assinatura criada no Asaas.");
    await carregarTenants();
    const t = tenantsCache.find((x) => String(x.id) === id);
    if (t) abrirConfig(t);
    const p = $("asaas-resultado");
    p.hidden = false;
    p.textContent = `Assinatura criada: ${dados.gatewayAssinaturaId}. `;
    if (dados.linkPagamento) {
      const a = document.createElement("a");
      a.href = dados.linkPagamento;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "Abrir link de pagamento";
      p.appendChild(a);
    }
  } catch (e) { erroAdmin(e.message); }
});

// ---- usuários dos provedores: lista primeiro, formulário ao clicar ----
async function carregarUsuariosDoProvedor() {
  const ul = $("usr-lista");
  const id = $("usr-provedor").value;
  ul.innerHTML = "";
  if (!id) {
    $("usuarios-meta").textContent = "Nenhum provedor para listar usuários.";
    ul.appendChild(itemVazio("Cadastre um provedor primeiro (aba Provedores)."));
    return;
  }
  const provedor = tenantsCache.find((t) => String(t.id) === id);
  try {
    const dados = await lerJson(await fetch(`/api/admin/tenants/${id}/usuarios`));
    const lista = dados.usuarios || [];
    $("usuarios-meta").textContent =
      `${lista.length} usuário(s)${provedor ? ` em ${provedor.nome}` : ""}.`;
    if (!lista.length) {
      ul.appendChild(itemVazio("Nenhum usuário neste provedor ainda."));
    }
    for (const u of lista) {
      const li = document.createElement("li");
      li.className = "admin-item";
      const main = document.createElement("div");
      main.className = "admin-item-main";
      const titulo = document.createElement("div");
      titulo.className = "admin-item-titulo";
      const nomeSpan = document.createElement("span");
      nomeSpan.textContent = u.nome;
      titulo.appendChild(nomeSpan);
      const papel = document.createElement("span");
      papel.className = "badge";
      papel.textContent = u.funcao ? `${u.papel}/${u.funcao}` : u.papel;
      titulo.appendChild(papel);
      const ativoBadge = document.createElement("span");
      ativoBadge.className = `badge ${u.ativo ? "badge-admin-ativa" : "badge-admin-bloqueada"}`;
      ativoBadge.textContent = u.ativo ? "Ativo" : "Inativo";
      titulo.appendChild(ativoBadge);
      const meta = document.createElement("div");
      meta.className = "admin-item-meta";
      meta.textContent = `${u.email}${u.grupoId ? ` · grupo ${u.grupoId}` : ""}`;
      main.append(titulo, meta);
      const acoes = document.createElement("div");
      acoes.className = "admin-item-acoes";
      acoes.appendChild(botaoSecundario(u.ativo ? "Desativar" : "Ativar", async () => {
        erroAdmin("");
        try {
          await lerJson(await fetch(
            `/api/admin/tenants/${id}/usuarios/${u.id}/${u.ativo ? "desativar" : "ativar"}`,
            { method: "POST" },
          ));
          okAdmin(u.ativo ? "Usuário desativado." : "Usuário ativado.");
          await carregarUsuariosDoProvedor();
        } catch (e) { erroAdmin(e.message); }
      }));
      li.append(avatar(u.nome), main, acoes);
      ul.appendChild(li);
    }
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}
$("usr-provedor").addEventListener("change", carregarUsuariosDoProvedor);

$("btn-novo-usuario").addEventListener("click", () => {
  const sel = $("usr-provedor");
  const provedor = tenantsCache.find((t) => String(t.id) === sel.value);
  $("usr-form-titulo").textContent = provedor
    ? `Novo usuário — ${provedor.nome}`
    : "Novo usuário neste provedor";
  $("wrap-usuario-novo").hidden = false;
  $("usr-nome").focus();
});
$("btn-cancelar-novo-usuario").addEventListener("click", () => {
  $("wrap-usuario-novo").hidden = true;
});

$("form-usuario-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const id = $("usr-provedor").value;
  if (!id) {
    erroAdmin("Selecione um provedor antes de criar o usuário.");
    return;
  }
  const grupoValor = $("usr-grupo").value.trim();
  try {
    await lerJson(await fetch(`/api/admin/tenants/${id}/usuarios`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nome: $("usr-nome").value,
        email: $("usr-email").value,
        senha: $("usr-senha").value,
        papel: $("usr-papel").value,
        funcao: $("usr-funcao").value,
        ...(grupoValor ? { grupoId: Number(grupoValor) } : {}),
      }),
    }));
    okAdmin("Usuário criado neste provedor.");
    $("form-usuario-novo").reset();
    $("usr-papel").value = "atendente";
    $("wrap-usuario-novo").hidden = true;
    await carregarUsuariosDoProvedor();
    await carregarDashboard();
  } catch (e) { erroAdmin(e.message); }
});

carregarUsuarioAtual();
carregarSaude();
carregarDashboard();
carregarTenants();
