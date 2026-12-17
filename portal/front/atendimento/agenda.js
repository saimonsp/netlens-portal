import { $, formatarData, lerJson } from "./ui.js";

// Agenda de visitas: calendário semanal, KPIs, precisa-reagendar e
// ações (concluir/cancelar/reagendar/agendar nova). Extraído do
// atendimento.js monolítico; o acesso ao detalhe do chamado entra por
// injeção em iniciarAgenda().

let abrirDetalheFn = () => {};

let agendaSemanaOffset = 0;
let agendaVisitaSelecionada = null;

const STATUS_VISITA_ROTULO = {
  agendada: "Agendada",
  concluida: "Realizada",
  cancelada: "Cancelada",
  reagendada: "Reagendada",
};
const STATUS_VISITA_CLASSE = {
  agendada: "badge-aguardando",
  concluida: "badge-fechado",
  cancelada: "badge-expirado",
  reagendada: "badge-enviado",
};

export function criarFormReagendar(visita, aoConcluir) {
  const wrap = document.createElement("div");
  const inpInicio = document.createElement("input");
  inpInicio.type = "datetime-local";
  inpInicio.value = (visita.janelaInicio || "").slice(0, 16);
  inpInicio.setAttribute("aria-label", "Nova janela: início");
  const inpFim = document.createElement("input");
  inpFim.type = "datetime-local";
  inpFim.value = (visita.janelaFim || "").slice(0, 16);
  inpFim.setAttribute("aria-label", "Nova janela: fim");
  const inpMotivo = document.createElement("input");
  inpMotivo.type = "text";
  inpMotivo.placeholder = "Motivo do reagendamento (opcional)";
  inpMotivo.maxLength = 500;
  const erro = document.createElement("p");
  erro.className = "mensagem-erro";
  erro.setAttribute("role", "alert");
  const btnConfirmar = document.createElement("button");
  btnConfirmar.type = "button";
  btnConfirmar.className = "botao-gradiente";
  btnConfirmar.textContent = "Confirmar reagendamento";
  btnConfirmar.addEventListener("click", async () => {
    erro.textContent = "";
    try {
      await lerJson(
        await fetch(`/atendimento/api/visitas/${visita.id}/reagendar`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            janelaInicio: new Date(inpInicio.value).toISOString(),
            janelaFim: new Date(inpFim.value).toISOString(),
            motivoReagendamento: inpMotivo.value.trim() || null,
          }),
        }),
      );
      await aoConcluir();
    } catch (e) {
      erro.textContent = e.message;
    }
  });
  const btnCancelar = document.createElement("button");
  btnCancelar.type = "button";
  btnCancelar.className = "secundario";
  btnCancelar.textContent = "Voltar";
  btnCancelar.addEventListener("click", () => wrap.remove());
  wrap.append(
    document.createTextNode("Nova janela: "),
    inpInicio, " ", inpFim, " ", inpMotivo, " ", btnConfirmar, " ", btnCancelar, erro,
  );
  return wrap;
}

export function criarFormAgendarNova(visitaAnterior, aoConcluir) {
  const wrap = document.createElement("div");
  const inpInicio = document.createElement("input");
  inpInicio.type = "datetime-local";
  inpInicio.setAttribute("aria-label", "Nova visita: início");
  const inpFim = document.createElement("input");
  inpFim.type = "datetime-local";
  inpFim.setAttribute("aria-label", "Nova visita: fim");
  const inpTecnico = document.createElement("input");
  inpTecnico.type = "text";
  inpTecnico.value = visitaAnterior.tecnico || "";
  inpTecnico.placeholder = "Técnico (e-mail)";
  inpTecnico.setAttribute("aria-label", "Técnico da nova visita");
  const erro = document.createElement("p");
  erro.className = "mensagem-erro";
  erro.setAttribute("role", "alert");
  const btnConfirmar = document.createElement("button");
  btnConfirmar.type = "button";
  btnConfirmar.className = "botao-gradiente";
  btnConfirmar.textContent = "Agendar nova visita";
  btnConfirmar.addEventListener("click", async () => {
    erro.textContent = "";
    try {
      await lerJson(
        await fetch(`/atendimento/api/chamados/${visitaAnterior.chamadoId}/visitas`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            janelaInicio: new Date(inpInicio.value).toISOString(),
            janelaFim: new Date(inpFim.value).toISOString(),
            tecnico: inpTecnico.value.trim() || null,
            reagendadaDeId: visitaAnterior.id,
          }),
        }),
      );
      await aoConcluir();
    } catch (e) {
      erro.textContent = e.message;
    }
  });
  const btnCancelar = document.createElement("button");
  btnCancelar.type = "button";
  btnCancelar.className = "secundario";
  btnCancelar.textContent = "Voltar";
  btnCancelar.addEventListener("click", () => wrap.remove());
  wrap.append(
    document.createTextNode("Nova janela: "),
    inpInicio, " ", inpFim, " ", inpTecnico, " ", btnConfirmar, " ", btnCancelar, erro,
  );
  return wrap;
}

export function botaoAcaoVisita(rotulo, aoClicar) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "secundario";
  b.textContent = rotulo;
  b.addEventListener("click", aoClicar);
  return b;
}

function montarItemVisita(v, aoAtualizar) {
  const li = document.createElement("li");
  const exibido = v.statusExibido || v.status;
  const rot = document.createElement("span");
  rot.textContent =
    `${formatarData(v.janelaInicio)} → ${formatarData(v.janelaFim)} · ${v.tecnico} · ${v.protocolo || ""} (${v.codigoContrato || ""})`;
  const badge = document.createElement("span");
  badge.className = `badge ${STATUS_VISITA_CLASSE[exibido] || ""}`;
  badge.textContent = STATUS_VISITA_ROTULO[exibido] || exibido;
  li.append(rot, " ", badge);
  if (v.reagendadaParaId) {
    const s = document.createElement("span");
    s.className = "chamado-meta";
    s.textContent = ` · reagendada para a visita #${v.reagendadaParaId}`;
    li.appendChild(s);
  }
  if (v.reagendadaDeId) {
    const s = document.createElement("span");
    s.className = "chamado-meta";
    s.textContent = ` · veio da visita #${v.reagendadaDeId}${v.motivoReagendamento ? ` (${v.motivoReagendamento})` : ""}`;
    li.appendChild(s);
  }
  if (v.statusExibido === "agendada" || v.status === "agendada") {
    for (const [rotuloBtn, acao] of [["Concluir visita", "concluir"], ["Cancelar", "cancelar"]]) {
      li.append(
        document.createTextNode(" "),
        botaoAcaoVisita(rotuloBtn, async () => {
          try {
            await lerJson(await fetch(`/atendimento/api/visitas/${v.id}/${acao}`, { method: "POST" }));
            await aoAtualizar();
          } catch { /* erro silencioso: a lista recarrega no próximo abrir */ }
        }),
      );
    }
    li.append(
      document.createTextNode(" "),
      botaoAcaoVisita("Reagendar", () => {
        li.appendChild(criarFormReagendar(v, aoAtualizar));
      }),
    );
  } else if ((v.motivoPrecisa || v.status === "cancelada") && !v.reagendadaParaId) {
    li.append(
      document.createTextNode(" "),
      botaoAcaoVisita("Agendar nova visita", () => {
        li.appendChild(criarFormAgendarNova(v, aoAtualizar));
      }),
    );
  }
  return li;
}

function segundaFeira(data) {
  const d = new Date(data);
  const desloc = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - desloc);
  d.setHours(0, 0, 0, 0);
  return d;
}

function chaveDia(data) {
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${data.getFullYear()}-${mes}-${dia}`;
}

function rotuloDia(data) {
  return data.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
}

function horaCurta(iso) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export async function carregarAgenda() {
  const grade = $("agenda-grade");
  if (!grade) return;
  const inicioSemana = segundaFeira(new Date());
  inicioSemana.setDate(inicioSemana.getDate() + agendaSemanaOffset * 7);
  const fimSemana = new Date(inicioSemana);
  fimSemana.setDate(fimSemana.getDate() + 7);
  const rotulo = $("agenda-semana-rotulo");
  if (rotulo) {
    const ultimo = new Date(fimSemana);
    ultimo.setDate(ultimo.getDate() - 1);
    const fmt = (d) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
    rotulo.textContent = `Semana de ${fmt(inicioSemana)} a ${fmt(ultimo)}`;
  }
  try {
    const dados = await lerJson(
      await fetch(
        `/atendimento/api/agenda?de=${encodeURIComponent(inicioSemana.toISOString())}&ate=${encodeURIComponent(fimSemana.toISOString())}`,
      ),
    );
    const resumo = dados.resumo || {};
    $("agenda-kpi-hoje").textContent = resumo.hoje ?? "—";
    $("agenda-kpi-atrasadas").textContent = resumo.atrasadas ?? "—";
    $("agenda-kpi-precisa").textContent = resumo.precisaReagendar ?? "—";
    $("agenda-kpi-realizadas").textContent = resumo.realizadas30d ?? "—";
    const badgeAgenda = $("aba-badge-agenda");
    if (badgeAgenda) {
      badgeAgenda.textContent = String(resumo.atrasadas ?? 0);
      badgeAgenda.hidden = !resumo.atrasadas;
    }

    const precisa = dados.precisaReagendar || [];
    $("agenda-precisa-count").textContent = String(precisa.length);
    $("precisa-vazia").hidden = precisa.length > 0;
    const ulPrecisa = $("lista-precisa");
    ulPrecisa.innerHTML = "";
    for (const v of precisa) {
      const li = montarItemVisita(v, carregarAgenda);
      const motivo = document.createElement("span");
      motivo.className = "badge badge-enviado";
      motivo.textContent = v.motivoPrecisa === "vencida" ? "Vencida sem realização" : "Não produtiva — precisa reagendar";
      li.prepend(motivo, " ");
      ulPrecisa.appendChild(li);
    }

    const porDia = new Map();
    for (const v of dados.visitas || []) {
      const chave = chaveDia(new Date(v.janelaInicio));
      if (!porDia.has(chave)) porDia.set(chave, []);
      porDia.get(chave).push(v);
    }
    grade.innerHTML = "";
    const hojeChave = chaveDia(new Date());
    let totalNaSemana = 0;
    for (let i = 0; i < 7; i++) {
      const dia = new Date(inicioSemana);
      dia.setDate(dia.getDate() + i);
      const chave = chaveDia(dia);
      const coluna = document.createElement("div");
      coluna.className = `agenda-dia${chave === hojeChave ? " hoje" : ""}`;
      const titulo = document.createElement("p");
      titulo.className = "agenda-dia-titulo";
      titulo.textContent = rotuloDia(dia);
      if (chave === hojeChave) {
        const hojeSpan = document.createElement("span");
        hojeSpan.className = "chamado-meta";
        hojeSpan.textContent = " · hoje";
        titulo.appendChild(hojeSpan);
      }
      coluna.appendChild(titulo);
      const visitasDoDia = porDia.get(chave) || [];
      totalNaSemana += visitasDoDia.length;
      if (!visitasDoDia.length) {
        const vazia = document.createElement("p");
        vazia.className = "agenda-dia-vazia";
        vazia.textContent = "—";
        coluna.appendChild(vazia);
      }
      for (const v of visitasDoDia) {
        const exibido = v.statusExibido || v.status;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `agenda-visita ${exibido}${agendaVisitaSelecionada === v.id ? " selecionada" : ""}`;
        const hora = document.createElement("span");
        hora.className = "agenda-visita-hora";
        hora.textContent = `${horaCurta(v.janelaInicio)}–${horaCurta(v.janelaFim)}${v.reagendadaDeId ? " ↻" : ""}`;
        const meta = document.createElement("span");
        meta.className = "agenda-visita-meta";
        meta.textContent = `${v.tecnico.split("@")[0]} · ${v.protocolo || ""} (${v.codigoContrato || ""}) · ${STATUS_VISITA_ROTULO[exibido] || exibido}`;
        btn.append(hora, meta);
        btn.addEventListener("click", () => selecionarVisitaAgenda(v));
        coluna.appendChild(btn);
      }
      grade.appendChild(coluna);
    }
    $("agenda-vazia").hidden = totalNaSemana > 0;
    if (agendaVisitaSelecionada !== null) {
      const achada = (dados.visitas || []).find((v) => v.id === agendaVisitaSelecionada);
      if (achada) renderizarDetalheVisita(achada);
      else { agendaVisitaSelecionada = null; $("agenda-detalhe").hidden = true; }
    }
  } catch {
    // agenda é complementar: a lista de chamados segue funcionando
  }
}

function selecionarVisitaAgenda(visita) {
  agendaVisitaSelecionada = visita.id;
  renderizarDetalheVisita(visita);
  void carregarAgenda();
}

function renderizarDetalheVisita(visita) {
  const caixa = $("agenda-detalhe");
  const ul = $("agenda-detalhe-lista");
  if (!caixa || !ul) return;
  ul.innerHTML = "";
  const li = montarItemVisita(visita, async () => {
    agendaVisitaSelecionada = null;
    caixa.hidden = true;
    await carregarAgenda();
  });
  if (visita.chamadoId) {
    li.append(
      document.createTextNode(" "),
      botaoAcaoVisita("Abrir chamado", () => abrirDetalheFn(visita.chamadoId)),
    );
  }
  ul.appendChild(li);
  caixa.hidden = false;
}

/** Liga a navegação da agenda (semana anterior/hoje/próxima). */
export function iniciarAgenda({ abrirDetalhe } = {}) {
  if (typeof abrirDetalhe === "function") abrirDetalheFn = abrirDetalhe;
  $("btn-agenda-ant")?.addEventListener("click", () => { agendaSemanaOffset -= 1; void carregarAgenda(); });
  $("btn-agenda-prox")?.addEventListener("click", () => { agendaSemanaOffset += 1; void carregarAgenda(); });
  $("btn-agenda-hoje")?.addEventListener("click", () => { agendaSemanaOffset = 0; void carregarAgenda(); });
}
