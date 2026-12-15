// Portal de administração da plataforma (Sprint 5): provedores,
// administradores deles, exportação LGPD e saúde. Separado do painel
// operacional do tenant de propósito.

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

async function carregarSaude() {
  try {
    const d = await lerJson(await fetch("/api/admin/saude"));
    $("admin-saude").textContent =
      `Banco: ${d.db} · tenants ativos: ${d.tenantsAtivos} · gerado em ${new Date(d.geradoEm).toLocaleString("pt-BR")}`;
  } catch (e) {
    if (e.message) $("admin-saude").textContent = `Saúde indisponível: ${e.message}`;
  }
}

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
      btn.addEventListener("click", () => {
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
      });
      const linkExport = document.createElement("a");
      linkExport.href = `/api/admin/tenants/${tnt.id}/exportar`;
      linkExport.textContent = "Exportar dados (JSON)";
      li.append(rot, btn, " ", linkExport);
      ul.appendChild(li);
    }
  } catch (e) {
    if (e.message) erroAdmin(e.message);
  }
}

$("btn-saude").addEventListener("click", carregarSaude);
$("admin-sair").addEventListener("click", async () => {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // limpa cookie localmente de qualquer forma
  }
  window.location.href = "/login";
});

$("form-tenant-config").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  const segredoValor = $("adm-segredo").value.trim();
  try {
    await lerJson(
      await fetch(`/api/admin/tenants/${$("adm-id").value}/config`, {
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
      }),
    );
    okAdmin("Configuração salva.");
    $("adm-segredo").value = "";
    await carregarTenants();
  } catch (e) {
    erroAdmin(e.message);
  }
});

$("form-tenant-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  erroAdmin("");
  try {
    await lerJson(
      await fetch("/api/admin/tenants", {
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
      }),
    );
    okAdmin("Provedor criado com o primeiro administrador.");
    $("form-tenant-novo").reset();
    await carregarTenants();
  } catch (e) {
    erroAdmin(e.message);
  }
});

carregarSaude();
carregarTenants();
