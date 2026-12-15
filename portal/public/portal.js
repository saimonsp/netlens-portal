// Portal do cliente por contrato (Sprint 4): link mágico -> lista os
// chamados do contrato e abre problema novo reaproveitando a triagem.

const token = decodeURIComponent(location.pathname.split("/portal/")[1] || "");
const $ = (id) => document.getElementById(id);

async function lerJson(resp) {
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(corpo.erro || `Erro ${resp.status}`);
  return corpo;
}

async function carregar() {
  try {
    const dados = await lerJson(await fetch(`/api/portal/${encodeURIComponent(token)}`));
    $("portal-contrato").textContent = `Contrato ${dados.codigoContrato}`;
    const ul = $("portal-lista");
    ul.innerHTML = "";
    $("portal-lista-vazia").hidden = (dados.chamados || []).length > 0;
    for (const c of dados.chamados || []) {
      const li = document.createElement("li");
      li.textContent =
        `${c.protocolo} · ${c.status} · ${c.sintoma || "sem detalhes"}` +
        (c.diagnosticoCodigo ? ` · diagnóstico ${c.diagnosticoCodigo}` : "") +
        ` · ${new Date(c.criadoEm).toLocaleString("pt-BR")}`;
      ul.appendChild(li);
    }
  } catch (e) {
    $("portal-erro").hidden = false;
    $("portal-erro").textContent = e.message;
  }
}

$("form-portal").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const msg = $("portal-msg");
  msg.textContent = "";
  try {
    const corpo = await lerJson(
      await fetch(`/api/portal/${encodeURIComponent(token)}/chamados`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tecnologia: $("portal-tecnologia").value,
          sintoma: $("portal-sintoma").value,
          desdeQuando: $("portal-desde").value,
          horario: $("portal-horario").value,
          afetaTodos: $("portal-afeta").value,
          jaReiniciou: $("portal-reiniciou").value,
          luzVermelhaLos: $("portal-los").value,
        }),
      }),
    );
    msg.textContent = `Problema aberto (${corpo.protocolo})${corpo.diagnosticoCodigo ? ` — diagnóstico inicial ${corpo.diagnosticoCodigo}` : ""}.`;
    await carregar();
  } catch (e) {
    msg.textContent = e.message;
  }
});

async function carregarKb(busca) {
  const lista = $("portal-kb-lista");
  lista.innerHTML = "";
  try {
    const dados = await lerJson(
      await fetch(`/api/portal/${encodeURIComponent(token)}/kb?busca=${encodeURIComponent(busca || "")}`),
    );
    if (!dados.artigos || !dados.artigos.length) {
      const pVazio = document.createElement("p");
      pVazio.className = "chamado-meta";
      pVazio.textContent = "Nenhum artigo para essa busca.";
      lista.appendChild(pVazio);
    }
    for (const art of dados.artigos || []) {
      const det = document.createElement("details");
      const sum = document.createElement("summary");
      sum.textContent = art.titulo;
      const corpo = document.createElement("p");
      corpo.textContent = art.conteudo;
      det.append(sum, corpo);
      lista.appendChild(det);
    }
  } catch {
    // KB é complementar à lista de chamados
  }
}

$("portal-kb-btn").addEventListener("click", () => carregarKb($("portal-kb-busca").value));
$("portal-kb-busca").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    carregarKb($("portal-kb-busca").value);
  }
});

carregar();
carregarKb("");
