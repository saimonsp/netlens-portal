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
    if (!token) throw new Error("Link do portal inválido ou expirado. Peça um novo link ao provedor.");
    const dados = await lerJson(await fetch(`/api/portal/${encodeURIComponent(token)}`));
    $("portal-contrato").textContent = `Contrato ${dados.codigoContrato}`;
    const ul = $("portal-lista");
    ul.innerHTML = "";
    $("portal-lista-vazia").hidden = (dados.chamados || []).length > 0;
    for (const c of dados.chamados || []) {
      const li = document.createElement("li");
      const rot = document.createElement("span");
      rot.textContent =
        `${c.protocolo} · ${c.status} · ${c.sintoma || "sem detalhes"}` +
        (c.diagnosticoCodigo ? ` · diagnóstico ${c.diagnosticoCodigo}` : "") +
        ` · ${new Date(c.criadoEm).toLocaleString("pt-BR")}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secundario";
      btn.textContent = "Ver";
      btn.addEventListener("click", () => abrirDetalhePortal(c.protocolo));
      li.append(rot, " ", btn);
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

function rotuloStatusPortal(d) {
  if (d.status === "fechado") return "Encerrado";
  if (d.status === "aguardando") return "Aguardando suas respostas";
  if (d.confirmacao?.solicitada && d.confirmacao?.resolvido === null) return "Aguardando sua confirmação";
  return "Em atendimento";
}

let protocoloAberto = null;

async function abrirDetalhePortal(protocolo) {
  protocoloAberto = protocolo;
  $("det-erro").textContent = "";
  $("det-ok").textContent = "";
  try {
    const dados = await lerJson(
      await fetch(`/api/portal/${encodeURIComponent(token)}/chamados/${encodeURIComponent(protocolo)}`),
    );
    const d = dados.detalhe;
    $("det-protocolo").textContent = `Chamado ${d.protocolo}`;
    $("det-resumo").textContent =
      `${rotuloStatusPortal(d)} · tecnologia ${d.tecnologia}` +
      (d.sintoma ? ` · sintoma: ${d.sintoma}` : "") +
      (d.diagnosticoCodigo ? ` · diagnóstico inicial ${d.diagnosticoCodigo}` : "") +
      (d.prazoAtendimentoEm ? ` · prazo de atendimento ${new Date(d.prazoAtendimentoEm).toLocaleString("pt-BR")}` : "");

    const divVisitas = $("det-visitas");
    divVisitas.innerHTML = "";
    if (d.visitas && d.visitas.length) {
      const p = document.createElement("p");
      p.className = "chamado-meta";
      const v = d.visitas[0];
      p.textContent =
        `Próxima visita: ${new Date(v.janelaInicio).toLocaleString("pt-BR")} → ${new Date(v.janelaFim).toLocaleString("pt-BR")} · técnico ${v.tecnico}`;
      divVisitas.appendChild(p);
    }

    const conf = d.confirmacao || {};
    const mostrarForm = d.status === "enviado" && conf.solicitada && conf.resolvido === null;
    $("form-portal-confirmar").hidden = !mostrarForm;
    const infoConf = $("det-confirmacao-info");
    if (!mostrarForm && conf.resolvido === true) {
      infoConf.hidden = false;
      infoConf.textContent = "Você confirmou que o problema foi resolvido. Obrigado!";
    } else if (!mostrarForm && conf.resolvido === false) {
      infoConf.hidden = false;
      infoConf.textContent = "Você informou que o problema ainda não foi resolvido — a equipe segue no atendimento.";
    } else if (d.status === "fechado") {
      infoConf.hidden = false;
      infoConf.textContent = "Este chamado já foi encerrado. Se o problema voltar, abra um problema novo abaixo.";
    } else {
      infoConf.hidden = true;
    }

    const ul = $("det-timeline");
    ul.innerHTML = "";
    if (!d.timeline || !d.timeline.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhuma conversa ainda — envie uma mensagem abaixo.";
      ul.appendChild(li);
    }
    for (const ev of d.timeline || []) {
      const li = document.createElement("li");
      const quem = ev.tipo === "mensagem_cliente" ? "Você" : ev.autor === "cliente" ? "Você" : "Equipe";
      li.textContent = `${new Date(ev.criadoEm).toLocaleString("pt-BR")} · ${quem}: ${ev.texto}`;
      ul.appendChild(li);
    }
    $("portal-detalhe").hidden = false;
    $("portal-detalhe").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    $("portal-erro").hidden = false;
    $("portal-erro").textContent = e.message;
  }
}

$("portal-voltar").addEventListener("click", () => {
  $("portal-detalhe").hidden = true;
  protocoloAberto = null;
});

$("form-portal-msg").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (!protocoloAberto) return;
  $("det-erro").textContent = "";
  $("det-ok").textContent = "";
  try {
    await lerJson(
      await fetch(
        `/api/portal/${encodeURIComponent(token)}/chamados/${encodeURIComponent(protocoloAberto)}/mensagens`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ texto: $("det-msg-texto").value }),
        },
      ),
    );
    $("det-msg-texto").value = "";
    $("det-ok").textContent = "Mensagem enviada.";
    await abrirDetalhePortal(protocoloAberto);
  } catch (e) {
    $("det-erro").textContent = e.message;
  }
});

$("form-portal-confirmar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (!protocoloAberto) return;
  $("det-erro").textContent = "";
  $("det-ok").textContent = "";
  const resolvido =
    document.querySelector('input[name="det-resolvido"]:checked')?.value === "sim";
  try {
    await lerJson(
      await fetch(
        `/api/portal/${encodeURIComponent(token)}/chamados/${encodeURIComponent(protocoloAberto)}/confirmar`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            resolvido,
            comentario: $("det-comentario").value.trim() || null,
            ...(resolvido ? { notaSatisfacao: Number($("det-nota").value) } : {}),
          }),
        },
      ),
    );
    $("det-ok").textContent = resolvido
      ? "Obrigado pela confirmação!"
      : "Registrado — a equipe continua no atendimento.";
    await abrirDetalhePortal(protocoloAberto);
    await carregar();
  } catch (e) {
    $("det-erro").textContent = e.message;
  }
});

carregar();
carregarKb("");
