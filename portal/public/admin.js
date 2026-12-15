// Portal de administração da plataforma: dashboard, provedores,
// cobrança/bloqueios, usuários dos provedores e saúde. Separado do
// painel operacional do tenant de propósito.

const $ = (id) => document.getElementById(id);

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

// ---- menu ----
document.querySelectorAll("[data-alvo]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#sec-dashboard,#sec-provedores,#sec-cobranca,#sec-usuarios,#sec-saude")
      .forEach((s) => { s.hidden = s.id !== btn.dataset.alvo; });
    erroAdmin(""); okAdmin("");
  });
});

// ---- saúde ----
async function carregarSaude() {
  try {
    const d = await lerJson(await fetch("/api/admin/saude"));
    $("admin-saude").textContent =
      `Banco: ${d.db} · tenants ativos: ${d.tenantsAtivos} · gerado em ${new Date(d.geradoEm).toLocaleString("pt-BR")}`;
  } catch (e) {
    if (e.message) $("admin-saude").textContent = `Saúde indisponível: ${e.message}`;
  }
}

// ---- dashboard ----
async function carregarDashboard() {
  try {
    const d = await lerJson(await fetch("/api/admin/dashboard"));
    const kpis = [
      ["Provedores", d.totalProvedores],
      ["Ativos", d.ativos],
      ["Em dia", d.emDia],
      ["Em atraso", d.emAtraso],
      ["Bloqueados", d.bloqueados],
      ["Em trial", d.emTrial],
      ["Chamados", d.totalChamados],
      ["Usuários", d.totalUsuarios],
      ["Fotos", `${d.totalFotos} (${formatarBytes(d.bytesFotos)})`],
    ];
    $("kpis").innerHTML = "";
    for (const [rotulo, valor] of kpis) {
      const p = document.createElement("p");
      p.className = "chamado-meta";
      p.textContent = `${rotulo}: `;
      const strong = document.createElement("strong");
      strong.textContent = String(valor);
      p.appendChild(strong);
      $("kpis").appendChild(p);
    }
    const ul = $("dash-provedores");
    ul.innerHTML = "";
    for (const t of d.provedores || []) {
      const li = document.createElement("li");
      li.textContent =
        `${t.nome} · ASN ${t.asn} · plano ${t.plano || "—"} · ${t.assinaturaStatus}` +
        ` · chamados ${t.uso.chamados} · usuários ${t.uso.usuarios} · fotos ${t.uso.fotos} (${formatarBytes(t.uso.bytesFotos)}) · coletas ${t.uso.coletas}`;
      const linkExport = document.createElement("a");
      linkExport.href = `/api/admin/tenants/${t.id}/exportar`;
      linkExport.textContent = " Exportar dados (JSON)";
      li.appendChild(linkExport);
      ul.appendChild(li);
    }
    preencherSelects(d.provedores || []);
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

let tenantsCache = [];
function preencherSelects(lista) {
  tenantsCache = lista;
  for (const id of ["cob-provedor", "usr-provedor"]) {
    const sel = $(id);
    const atual = sel.value;
    sel.innerHTML = "";
    for (const t of lista) {
      const opt = document.createElement("option");
      opt.value = String(t.id);
      opt.textContent = `${t.nome} (${t.assinaturaStatus})`;
      sel.appendChild(opt);
    }
    if (atual) sel.value = atual;
  }
  sincronizarCobranca();
}

// ---- lista de provedores (seção Provedores) ----
async function carregarTenants() {
  const ul = $("admin-lista-tenants");
  try {
    const dados = await lerJson(await fetch("/api/admin/tenants"));
    ul.innerHTML = "";
    for (const tnt of dados.tenants || []) {
      const li = document.createElement("li");
      const rot = document.createElement("span");
      rot.textContent = `${tnt.nome} · ASN ${tnt.asn} · ${tnt.assinaturaStatus} `;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secundario";
      btn.textContent = "Configurar";
      btn.addEventListener("click", () => abrirConfig(tnt));
      const linkExport = document.createElement("a");
      linkExport.href = `/api/admin/tenants/${tnt.id}/exportar`;
      linkExport.textContent = " Exportar dados (JSON)";
      li.append(rot, btn, linkExport);
      ul.appendChild(li);
    }
    if (!tenantsCache.length) preencherSelects(dados.tenants || []);
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

function abrirConfig(tnt) {
  $("adm-id").value = String(tnt.id);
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
  $("form-tenant-config").hidden = false;
  $("adm-nome").focus();
}

$("admin-sair").addEventListener("click", async () => {
  try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* ignora */ }
  window.location.href = "/login";
});
$("btn-saude").addEventListener("click", carregarSaude);
$("btn-dashboard").addEventListener("click", carregarDashboard);

$("form-tenant-config").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const segredoValor = $("adm-segredo").value.trim();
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
      }),
    }));
    okAdmin("Configuração salva.");
    $("adm-segredo").value = "";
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
    await carregarTenants();
    await carregarDashboard();
  } catch (e) { erroAdmin(e.message); }
});

// ---- cobrança ----
function tenantSelecionadoCob() {
  const id = Number($("cob-provedor").value);
  return tenantsCache.find((t) => t.id === id) || null;
}
function sincronizarCobranca() {
  const t = tenantSelecionadoCob();
  if (!t) return;
  $("cob-plano").value = t.plano || "";
  $("cob-status").value = t.assinaturaStatus || "trial";
  $("cob-expira").value = t.assinaturaExpiraEm ? t.assinaturaExpiraEm.slice(0, 16) : "";
  $("cob-resumo").textContent =
    `${t.nome}: plano ${t.plano || "—"}, status ${t.assinaturaStatus}` +
    (t.assinaturaExpiraEm ? `, expira ${new Date(t.assinaturaExpiraEm).toLocaleString("pt-BR")}` : ", sem expiração");
}
$("cob-provedor").addEventListener("change", sincronizarCobranca);

async function acaoCobranca(url, corpo, mensagem) {
  erroAdmin("");
  try {
    await lerJson(await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo || {}),
    }));
    okAdmin(mensagem);
    await carregarDashboard();
    await carregarTenants();
  } catch (e) { erroAdmin(e.message); }
}

$("form-cobranca").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const id = $("cob-provedor").value;
  const expira = $("cob-expira").value;
  await acaoCobranca(`/api/admin/tenants/${id}/cobranca`, {
    plano: $("cob-plano").value.trim(),
    status: $("cob-status").value,
    expiraEm: expira ? new Date(expira).toISOString() : null,
  }, "Cobrança salva.");
});
$("cob-bloquear").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("cob-provedor").value}/bloquear`, {}, "Acesso bloqueado."));
$("cob-desbloquear").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("cob-provedor").value}/desbloquear`, {}, "Acesso desbloqueado."));
$("cob-trial").addEventListener("click", () =>
  acaoCobranca(`/api/admin/tenants/${$("cob-provedor").value}/trial`, { dias: 14 }, "Trial de 14 dias aberto."));

// ---- usuários dos provedores ----
async function carregarUsuariosDoProvedor() {
  const ul = $("usr-lista");
  const id = $("usr-provedor").value;
  ul.innerHTML = "";
  if (!id) return;
  try {
    const dados = await lerJson(await fetch(`/api/admin/tenants/${id}/usuarios`));
    for (const u of dados.usuarios || []) {
      const li = document.createElement("li");
      li.textContent =
        `${u.nome} · ${u.email} · ${u.papel}${u.funcao ? `/${u.funcao}` : ""}` +
        `${u.grupoId ? ` · grupo ${u.grupoId}` : ""} · ${u.ativo ? "ativo" : "inativo"} `;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secundario";
      btn.textContent = u.ativo ? "Desativar" : "Ativar";
      btn.addEventListener("click", async () => {
        erroAdmin("");
        try {
          await lerJson(await fetch(
            `/api/admin/tenants/${id}/usuarios/${u.id}/${u.ativo ? "desativar" : "ativar"}`,
            { method: "POST" },
          ));
          okAdmin(u.ativo ? "Usuário desativado." : "Usuário ativado.");
          await carregarUsuariosDoProvedor();
        } catch (e) { erroAdmin(e.message); }
      });
      li.appendChild(btn);
      ul.appendChild(li);
    }
    if (!dados.usuarios || !dados.usuarios.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhum usuário neste provedor.";
      ul.appendChild(li);
    }
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}
$("usr-provedor").addEventListener("change", carregarUsuariosDoProvedor);

$("form-usuario-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const id = $("usr-provedor").value;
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
    await carregarUsuariosDoProvedor();
    await carregarDashboard();
  } catch (e) { erroAdmin(e.message); }
});

carregarSaude();
carregarDashboard();
carregarTenants();
carregarUsuariosDoProvedor();
