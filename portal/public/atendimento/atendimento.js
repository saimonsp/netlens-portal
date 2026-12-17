const $ = (id) => document.getElementById(id);

let chamadoAtualId = null;
let todosChamados = [];
let ultimoCriadoId = null;
let paginaAtual = 1;
const POR_PAGINA = 10;

// Alerta de novidade: a 1ª carga só define a base (sem apitar);
let baseAlertasDefinida = false;
let carregandoAutomatico = false;
let alertaUltimoChamadoId = null;
let alertaTimer = null;
const idsCriadosPorMim = new Set();
const INTERVALO_ATUALIZACAO_MS = 15000;

function textoTecnologia(t) {
  return t === "radio" ? "Rádio" : "Fibra";
}

/** Selo de câmera quando o cliente anexou foto(s) de evidência. */
function criarSeloFoto(chamado) {
  if (!chamado || !chamado.temFotos) return null;
  const selo = document.createElement("span");
  selo.className = "card-foto";
  selo.title = chamado.fotosCount > 1
    ? `Cliente anexou ${chamado.fotosCount} fotos de evidência`
    : "Cliente anexou foto de evidência";
  selo.setAttribute("aria-label", selo.title);
  selo.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>' +
    (chamado.fotosCount > 1 ? `<span>${chamado.fotosCount}</span>` : "");
  return selo;
}

function formatarData(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

/** Status exibido: link aguardando vencido conta como "expirado". */
function statusEfetivo(c) {
  if (c.status === "enviado" && c.confirmacaoResolvido === true) return "resolvido";
  if (c.status === "enviado" && c.confirmacaoSolicitadaEm && c.confirmacaoResolvido === null) {
    return "pendente_cliente";
  }
  if (c.status === "aguardando" && new Date(c.tokenExpiraEm).getTime() <= Date.now()) {
    return "expirado";
  }
  return c.status;
}

const ROTULOS_STATUS = {
  aguardando: "Aguardando cliente",
  enviado: "Enviado",
  fechado: "Fechado",
  expirado: "Link expirado",
  resolvido: "Resolvido — aguardando finalização",
  pendente_cliente: "Aguardando confirmação do cliente",
};

function rotuloStatus(status) {
  return ROTULOS_STATUS[status] || status;
}

function tempoRelativo(iso) {
  const diferencaMs = new Date(iso).getTime() - Date.now();
  const futuro = diferencaMs > 0;
  const minutos = Math.max(1, Math.round(Math.abs(diferencaMs) / 60000));
  let valor;
  let unidade;
  if (minutos < 60) {
    valor = minutos;
    unidade = "min";
  } else if (minutos < 60 * 24) {
    valor = Math.round(minutos / 60);
    unidade = "h";
  } else {
    valor = Math.round(minutos / (60 * 24));
    unidade = valor === 1 ? "dia" : "dias";
  }
  return futuro ? `em ${valor}${unidade === "min" || unidade === "h" ? unidade : ` ${unidade}`}` : `há ${valor}${unidade === "min" || unidade === "h" ? unidade : ` ${unidade}`}`;
}

function mesmoDia(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function animarNumero(elemento, novo) {
  const anterior = Number(elemento.dataset.valor || "0");
  elemento.dataset.valor = String(novo);
  const reduzMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduzMovimento || anterior === novo) {
    elemento.textContent = String(novo);
    return;
  }
  const inicio = performance.now();
  const duracao = 450;
  const passo = (agora) => {
    const t = Math.min(1, (agora - inicio) / duracao);
    const eased = 1 - (1 - t) * (1 - t);
    elemento.textContent = String(Math.round(anterior + (novo - anterior) * eased));
    if (t < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

async function lerJson(resposta) {
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new Error(corpo.erro || `Erro ${resposta.status} ao falar com o servidor.`);
  }
  return corpo;
}

const ROTULOS_SINTOMA = {
  sem_internet: "Sem internet",
  lenta: "Internet lenta",
  caindo: "Conexão caindo / oscilando",
  um_aparelho: "Problema em um aparelho só",
};
const ROTULOS_DESDE = {
  hoje: "Hoje",
  ontem: "Ontem",
  ha_dois_tres_dias: "Há 2–3 dias",
  ha_mais_tempo: "Há mais tempo",
  nao_sei: "Não sei",
};
const ROTULOS_HORARIO = {
  manha: "Manhã",
  tarde: "Tarde",
  noite: "Noite",
  madrugada: "Madrugada",
  qualquer: "Qualquer horário",
  nao_sei: "Não sei",
};
const ROTULOS_SIM_NAO = { sim: "Sim", nao: "Não", nao_sei: "Não sei" };

const ROTULOS_TESTE = {
  cabo: "Computador por cabo",
  wifi_lado: "Wi-Fi ao lado do roteador",
  wifi_comodo: "Wi-Fi no cômodo com problema",
};

function formatarNumero(valor) {
  return Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

let lightboxFotoEl = null;

function fecharZoomFoto() {
  if (!lightboxFotoEl) return;
  lightboxFotoEl.hidden = true;
  document.body.classList.remove("sem-rolagem");
}

function abrirZoomFoto(src, alt, legendaTexto) {
  if (!lightboxFotoEl) {
    lightboxFotoEl = document.createElement("div");
    lightboxFotoEl.className = "foto-lightbox";
    lightboxFotoEl.hidden = true;
    lightboxFotoEl.setAttribute("role", "dialog");
    lightboxFotoEl.setAttribute("aria-modal", "true");
    lightboxFotoEl.setAttribute("aria-label", "Foto ampliada");
    const imgGrande = document.createElement("img");
    imgGrande.className = "foto-ampliada";
    const legendaEl = document.createElement("p");
    legendaEl.className = "foto-lightbox-legenda";
    const btnFechar = document.createElement("button");
    btnFechar.type = "button";
    btnFechar.className = "foto-lightbox-fechar";
    btnFechar.textContent = "Fechar ✕";
    btnFechar.addEventListener("click", fecharZoomFoto);
    lightboxFotoEl.append(btnFechar, imgGrande, legendaEl);
    lightboxFotoEl.addEventListener("click", (e) => {
      if (e.target === lightboxFotoEl) fecharZoomFoto();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") fecharZoomFoto();
    });
    document.body.appendChild(lightboxFotoEl);
  }
  const imgGrande = lightboxFotoEl.querySelector(".foto-ampliada");
  imgGrande.src = src;
  imgGrande.alt = alt;
  lightboxFotoEl.querySelector(".foto-lightbox-legenda").textContent = legendaTexto;
  lightboxFotoEl.hidden = false;
  document.body.classList.add("sem-rolagem");
}

function caixaProblemaClasses(el) {
  el.className = "cartao-analise";
}

/** Transforma uma caixa de seção secundária em <details> recolhível (fechada). */
function recolherCaixa(caixa) {
  if (!caixa || caixa.tagName === "DETAILS") return caixa;
  const det = document.createElement("details");
  det.className = caixa.className;
  const titulo = caixa.querySelector("h3");
  if (titulo) {
    const summary = document.createElement("summary");
    summary.appendChild(titulo);
    det.appendChild(summary);
  }
  while (caixa.firstChild) det.appendChild(caixa.firstChild);
  caixa.replaceWith(det);
  return det;
}

function mostrarDetalhe(chamado, submissao, fotos, testes, fechamento, equipamento, analiseOperador, coletas, equipamentosProvedor, timeline, visitas, artigosVinculados, problema, problemasAbertos, anexos, grupoNome, grupos) {
  chamadoAtualId = chamado.id;
  $("fech-erro").textContent = "";
  $("atrib-erro").textContent = "";
  $("atrib-ok").textContent = "";
  $("atrib-responsavel").value = chamado.responsavel || "";
  $("atrib-prioridade").value = chamado.prioridade || "normal";
  $("atrib-tipo").value = chamado.tipo || "incidente";
  $("atrib-categoria").value = chamado.categoria || "";
  preencherSubcategorias($("atrib-categoria"), $("atrib-subcategoria"));
  $("atrib-subcategoria").value = chamado.subcategoria || "";
  $("atrib-tags").value = (chamado.tags || []).join(", ");
  $("atrib-grupo").value = chamado.grupoId ? String(chamado.grupoId) : "";
  if (fechamento) {
    $("fech-causa").value = fechamento.causaReal;
    $("fech-msgs").value = fechamento.numeroMensagens;
    $("fech-ajudou").value = fechamento.resumoAjudou;
    $("fech-ok").textContent = `Fechamento salvo em ${formatarData(fechamento.fechadoEm)}.`;
  } else {
    $("fech-causa").value = "FIBRA-01";
    $("fech-msgs").value = "";
    $("fech-ajudou").value = "sim";
    $("fech-ok").textContent = "";
  }
  const clienteConfirmou = chamado.confirmacaoResolvido === true;
  const fechConfirmado = $("fech-confirmado");
  fechConfirmado.hidden = !clienteConfirmou;
  if (clienteConfirmou) {
    fechConfirmado.textContent = `Cliente confirmou que o problema foi resolvido${chamado.confirmacaoEm ? ` em ${formatarData(chamado.confirmacaoEm)}` : ""}.`;
  }
  $("fech-sem-confirmacao").hidden = clienteConfirmou;

  $("reabrir-box").hidden = chamado.status !== "fechado";
  $("reabrir-erro").textContent = "";
  const secao = $("secao-detalhe");
  const div = $("detalhe");
  div.innerHTML = "";
  const caixaLateral = $("detalhe-side-boxes");
  if (caixaLateral) caixaLateral.innerHTML = "";
  const destinoLateral = caixaLateral || div;
  const dl = document.createElement("dl");
  dl.className = "detalhes";
  const itens = [
    ["Protocolo", chamado.protocolo],
    ["Contrato", chamado.codigoContrato],
    ["Tecnologia", textoTecnologia(chamado.tecnologia)],
    ["Plano (download)", chamado.planoDownloadMbps ? `${chamado.planoDownloadMbps} Mbps` : "não informado"],
    ["Bairro", chamado.bairro || "não informado"],
    ["Responsável", chamado.responsavel || "não atribuído"],
    ["Prioridade", chamado.prioridade || "normal"],
    ["Grupo", grupoNome || "não atribuído"],
    ["Problema relacionado", problema ? problema.titulo : "nenhum"],
    ["Prazo de SLA", chamado.prazoAtendimentoEm ? formatarData(chamado.prazoAtendimentoEm) : "—"],
    ["Status", rotuloStatus(statusEfetivo(chamado))],
    ["Criado em", formatarData(chamado.criadoEm)],
    ["Link expira em", formatarData(chamado.tokenExpiraEm)],
  ];
  if (submissao) {
    itens.push(
      ["Sintoma", ROTULOS_SINTOMA[submissao.sintoma] || submissao.sintoma],
      ["Desde quando", ROTULOS_DESDE[submissao.desdeQuando] || submissao.desdeQuando],
      ["Horário", ROTULOS_HORARIO[submissao.horario] || submissao.horario],
      ["Afeta todos os aparelhos", ROTULOS_SIM_NAO[submissao.afetaTodos] || submissao.afetaTodos],
      ["Já reiniciou ONU/roteador", ROTULOS_SIM_NAO[submissao.jaReiniciou] || submissao.jaReiniciou],
      ["Luz vermelha (LOS) na ONU", ROTULOS_SIM_NAO[submissao.luzVermelhaLos] || submissao.luzVermelhaLos],
      ["Respostas enviadas em", formatarData(submissao.criadoEm)],
    );
  }
  for (const [termo, valor] of itens) {
    const item = document.createElement("div");
    item.className = "detalhe-info-item";
    const dt = document.createElement("dt");
    dt.textContent = termo;
    const dd = document.createElement("dd");
    dd.textContent = valor;
    item.append(dt, dd);
    dl.appendChild(item);
  }
  const efetivo = statusEfetivo(chamado);
  const infoBarra = $("detalhe-acoes-info");
  if (infoBarra) {
    infoBarra.textContent =
      `${chamado.protocolo} · ${rotuloStatus(efetivo)}` +
      (chamado.prazoAtendimentoEm && efetivo !== "fechado"
        ? ` · SLA ${formatarData(chamado.prazoAtendimentoEm)}`
        : "");
  }
  const chips = document.createElement("div");
  chips.className = "detalhe-chips";
  const textosChips = [
    textoTecnologia(chamado.tecnologia),
    chamado.planoDownloadMbps ? `${chamado.planoDownloadMbps} Mbps` : "sem plano",
    `criado ${tempoRelativo(chamado.criadoEm)}`,
  ];
  for (const texto of textosChips) {
    const chip = document.createElement("span");
    chip.className = "badge";
    chip.textContent = texto;
    chips.appendChild(chip);
  }
  const chipStatus = document.createElement("span");
  chipStatus.className = `badge badge-${efetivo}`;
  chipStatus.textContent = rotuloStatus(efetivo);
  chips.appendChild(chipStatus);
  if (chamado.confirmacaoResolvido === true) {
    const chipConf = document.createElement("span");
    chipConf.className = "badge badge-confirmacao-ok";
    chipConf.textContent = "cliente confirmou";
    chips.appendChild(chipConf);
  } else if (chamado.status === "enviado" && chamado.confirmacaoSolicitadaEm) {
    const chipConf = document.createElement("span");
    chipConf.className = "badge badge-confirmacao-pendente";
    chipConf.textContent = "aguardando confirmação";
    chips.appendChild(chipConf);
  }
  if (chamado.prioridade === "alta" || chamado.prioridade === "urgente") {
    const chipPrio = document.createElement("span");
    chipPrio.className = `badge badge-prioridade-${chamado.prioridade}`;
    chipPrio.textContent = `prioridade ${chamado.prioridade}`;
    chips.appendChild(chipPrio);
  }
  if (
    chamado.status === "enviado" &&
    chamado.prazoAtendimentoEm &&
    new Date(chamado.prazoAtendimentoEm).getTime() <= Date.now()
  ) {
    const chipSla = document.createElement("span");
    chipSla.className = "badge badge-sla";
    chipSla.textContent = "SLA em atraso";
    chips.appendChild(chipSla);
  }
  if (chamado.responsavel) {
    const chipResp = document.createElement("span");
    chipResp.className = "badge";
    chipResp.textContent = chamado.responsavel;
    chips.appendChild(chipResp);
  }
  div.append(chips, dl);

  if (analiseOperador) {
    const cartaoAnalise = document.createElement("div");
    cartaoAnalise.className = "cartao-analise";
    const tituloAnalise = document.createElement("h3");
    tituloAnalise.textContent = "Possíveis problemas identificados";
    cartaoAnalise.appendChild(tituloAnalise);
    if (analiseOperador.problemas && analiseOperador.problemas.length) {
      const ul = document.createElement("ul");
      ul.className = "problemas-lista";
      for (const prob of analiseOperador.problemas) {
        const li = document.createElement("li");
        li.className = `problema problema-${prob.nivel}`;
        const strong = document.createElement("strong");
        strong.textContent = prob.titulo;
        li.append(strong, document.createTextNode(` — ${prob.detalhe}`));
        ul.appendChild(li);
      }
      cartaoAnalise.appendChild(ul);
    } else {
      const p = document.createElement("p");
      p.textContent = "Nenhum problema evidente nas respostas até aqui.";
      cartaoAnalise.appendChild(p);
    }
    if (analiseOperador.velocidades && analiseOperador.velocidades.length) {
      const tituloVel = document.createElement("h4");
      tituloVel.textContent = "Velocidade medida × contratada";
      cartaoAnalise.appendChild(tituloVel);
      const contratada = analiseOperador.velocidades[0].contratadaMbps;
      const pPlano = document.createElement("p");
      pPlano.className = "chamado-meta";
      pPlano.textContent = contratada
        ? `Plano contratado (download): ${contratada} Mbps`
        : "Plano contratado não informado — comparativo percentual indisponível.";
      cartaoAnalise.appendChild(pPlano);
      for (const v of analiseOperador.velocidades) {
        const linha = document.createElement("div");
        linha.className = "vel-linha";
        const rot = document.createElement("div");
        rot.className = "vel-rotulo";
        rot.textContent =
          `${v.rotulo}: ${v.downloadMbps} Mbps ↓ · ${v.uploadMbps} Mbps ↑` +
          (v.pctContratada !== null ? ` (${v.pctContratada}% do plano)` : "");
        const barra = document.createElement("div");
        barra.className = "vel-barra";
        barra.setAttribute("role", "img");
        barra.setAttribute("aria-label", rot.textContent);
        const preench = document.createElement("div");
        preench.className = `vel-preenchimento faixa-${v.faixa}`;
        preench.style.width = `${Math.min(v.pctContratada ?? 0, 100)}%`;
        barra.appendChild(preench);
        linha.append(rot, barra);
        cartaoAnalise.appendChild(linha);
      }
      const nota = document.createElement("p");
      nota.className = "chamado-meta";
      nota.textContent =
        "Referência ANATEL (indicadores SCM): piso de 40% em medições instantâneas e meta de 80% na média mensal (10h–22h) da velocidade contratada. A medição feita pelo cliente é pontual e serve de evidência de triagem — não é a aferição oficial.";
      cartaoAnalise.appendChild(nota);
    }
    if (analiseOperador.alertas && analiseOperador.alertas.length) {
      const tituloAlertas = document.createElement("h4");
      tituloAlertas.textContent = "Conformidade — atenção do atendente";
      const ulAlertas = document.createElement("ul");
      ulAlertas.className = "alertas-anatel";
      for (const alerta of analiseOperador.alertas) {
        const li = document.createElement("li");
        li.textContent = alerta;
        ulAlertas.appendChild(li);
      }
      cartaoAnalise.append(tituloAlertas, ulAlertas);
    }
    div.appendChild(cartaoAnalise);
  }

  // ---- Coleta técnica de equipamentos ----
  {
    const caixaColeta = document.createElement("div");
    caixaColeta.className = "cartao-analise";
    caixaColeta.id = "acao-coleta";
    const tituloColeta = document.createElement("h3");
    tituloColeta.textContent = "Coleta técnica de equipamentos";
    caixaColeta.appendChild(tituloColeta);
    const textoColeta = document.createElement("p");
    textoColeta.className = "chamado-meta";
    textoColeta.textContent =
      "Solicite a coleta remota identificando o equipamento do cliente (contrato, serial ou MAC). Quem executa é o coletor na rede do provedor; o resultado aparece aqui quando concluir.";
    caixaColeta.appendChild(textoColeta);
    const formColeta = document.createElement("div");
    formColeta.className = "coleta-form";
    const inputIdent = document.createElement("input");
    inputIdent.type = "text";
    inputIdent.value = chamado.codigoContrato;
    inputIdent.setAttribute("aria-label", "Identificação do equipamento do cliente (contrato, serial ou MAC)");
    const selectProv = document.createElement("select");
    selectProv.setAttribute("aria-label", "Equipamento do provedor");
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = "Nenhum provedor específico";
    selectProv.appendChild(opt0);
    for (const e of equipamentosProvedor || []) {
      const opt = document.createElement("option");
      opt.value = String(e.id);
      opt.textContent = `${e.nome} (${e.identificacao})`;
      selectProv.appendChild(opt);
    }
    const btnColeta = document.createElement("button");
    btnColeta.type = "button";
    btnColeta.className = "secundario";
    btnColeta.textContent = "Solicitar coleta remota";
    const erroColeta = document.createElement("p");
    erroColeta.className = "mensagem-erro";
    erroColeta.setAttribute("role", "alert");
    btnColeta.addEventListener("click", async () => {
      btnColeta.disabled = true;
      erroColeta.textContent = "";
      try {
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/coletas`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              identificacaoCliente: inputIdent.value.trim(),
              equipamentoProvedorId: selectProv.value ? Number(selectProv.value) : null,
            }),
          }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroColeta.textContent = e.message;
        btnColeta.disabled = false;
      }
    });
    formColeta.append(inputIdent, selectProv, btnColeta);
    caixaColeta.append(formColeta, erroColeta);
    if (coletas && coletas.length) {
      const ul = document.createElement("ul");
      ul.className = "coletas-lista";
      for (const c of coletas) {
        const li = document.createElement("li");
        const rot = document.createElement("span");
        rot.textContent = `${c.status} · cliente: ${c.identificacaoCliente} · provedor: ${c.equipamentoProvedor || "—"} · ${formatarData(c.criadaEm)}`;
        li.appendChild(rot);
        if (c.status === "coletado" && c.resultado) {
          const det = document.createElement("details");
          const sum = document.createElement("summary");
          sum.textContent = "Ver dados técnicos";
          const pre = document.createElement("pre");
          pre.className = "coleta-json";
          pre.textContent = JSON.stringify(c.resultado, null, 2);
          det.append(sum, pre);
          li.appendChild(det);
        }
        if (c.status === "erro" && c.erro) {
          const sp = document.createElement("span");
          sp.className = "mensagem-erro";
          sp.textContent = ` Falha: ${c.erro}`;
          li.appendChild(sp);
        }
        ul.appendChild(li);
      }
      caixaColeta.appendChild(ul);
    } else {
      const p = document.createElement("p");
      p.className = "chamado-meta";
      p.textContent = "Nenhuma coleta solicitada ainda.";
      caixaColeta.appendChild(p);
    }
    destinoLateral.appendChild(caixaColeta);
  }

  // ---- Linha do tempo (mensagens, notas internas e eventos) ----
  {
    const caixaTl = document.createElement("div");
    caixaTl.className = "cartao-analise";
    caixaTl.id = "acao-timeline";
    const tituloTl = document.createElement("h3");
    tituloTl.textContent = "Linha do tempo";
    caixaTl.appendChild(tituloTl);
    if (timeline && timeline.length) {
      const ul = document.createElement("ul");
      ul.className = "timeline-lista";
      for (const ev of timeline) {
        const li = document.createElement("li");
        li.className = `timeline-item tipo-${ev.tipo}`;
        const meta = document.createElement("span");
        meta.className = "chamado-meta";
        meta.textContent = `${ev.autor} · ${formatarData(ev.criadoEm)}${ev.interno ? " · nota interna" : ""}`;
        const textoTl = document.createElement("span");
        textoTl.textContent = ev.texto;
        li.append(meta, document.createElement("br"), textoTl);
        ul.appendChild(li);
      }
      caixaTl.appendChild(ul);
    } else {
      const pTl = document.createElement("p");
      pTl.className = "chamado-meta";
      pTl.textContent = "Nenhuma mensagem ainda.";
      caixaTl.appendChild(pTl);
    }
    const areaTl = document.createElement("textarea");
    areaTl.rows = 3;
    areaTl.maxLength = 2000;
    areaTl.setAttribute("aria-label", "Mensagem ao cliente ou nota interna");
    areaTl.placeholder = "Mensagem ao cliente ou nota interna…";
    const erroTl = document.createElement("p");
    erroTl.className = "mensagem-erro";
    erroTl.setAttribute("role", "alert");
    const enviarTl = async (caminho) => {
      erroTl.textContent = "";
      try {
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/${caminho}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ texto: areaTl.value }),
          }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroTl.textContent = e.message;
      }
    };
    const btnResp = document.createElement("button");
    btnResp.type = "button";
    btnResp.className = "botao-gradiente";
    btnResp.textContent = "Enviar mensagem ao cliente";
    btnResp.addEventListener("click", () => enviarTl("mensagens"));
    const btnNota = document.createElement("button");
    btnNota.type = "button";
    btnNota.className = "secundario";
    btnNota.textContent = "Salvar nota interna";
    btnNota.addEventListener("click", () => enviarTl("notas"));
    caixaTl.append(areaTl, btnResp, " ", btnNota, erroTl);
    div.appendChild(caixaTl);
  }

  // ---- Visita técnica agendada ----
  {
    const caixaVisita = document.createElement("div");
    caixaVisita.className = "cartao-analise";
    caixaVisita.id = "acao-visita";
    const tituloVisita = document.createElement("h3");
    tituloVisita.textContent = "Visita técnica";
    caixaVisita.appendChild(tituloVisita);
    const formVisita = document.createElement("div");
    formVisita.className = "coleta-form";
    const inpInicio = document.createElement("input");
    inpInicio.type = "datetime-local";
    inpInicio.setAttribute("aria-label", "Início da visita");
    const inpFim = document.createElement("input");
    inpFim.type = "datetime-local";
    inpFim.setAttribute("aria-label", "Fim da visita");
    const inpTecnico = document.createElement("input");
    inpTecnico.type = "text";
    inpTecnico.value = chamado.responsavel || emailAtual || "";
    inpTecnico.placeholder = "Técnico responsável";
    inpTecnico.setAttribute("aria-label", "Técnico responsável");
    const btnVisita = document.createElement("button");
    btnVisita.type = "button";
    btnVisita.className = "secundario";
    btnVisita.textContent = "Agendar visita";
    const erroVisita = document.createElement("p");
    erroVisita.className = "mensagem-erro";
    erroVisita.setAttribute("role", "alert");
    btnVisita.addEventListener("click", async () => {
      erroVisita.textContent = "";
      try {
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/visitas`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              janelaInicio: inpInicio.value,
              janelaFim: inpFim.value,
              tecnico: inpTecnico.value.trim() || null,
            }),
          }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroVisita.textContent = e.message;
      }
    });
    formVisita.append(inpInicio, inpFim, inpTecnico, btnVisita);
    caixaVisita.append(formVisita, erroVisita);
    if (visitas && visitas.length) {
      const ul = document.createElement("ul");
      ul.className = "coletas-lista";
      for (const v of visitas) {
        const li = document.createElement("li");
        const rot = document.createElement("span");
        rot.textContent = `${v.statusExibido || v.status} · ${v.tecnico} · ${formatarData(v.janelaInicio)} → ${formatarData(v.janelaFim)}`;
        li.appendChild(rot);
        if (v.status === "agendada") {
          for (const [rotuloBtn, acao] of [["Concluir visita", "concluir"], ["Cancelar", "cancelar"]]) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "secundario";
            b.textContent = rotuloBtn;
            b.addEventListener("click", async () => {
              try {
                await lerJson(await fetch(`/atendimento/api/visitas/${v.id}/${acao}`, { method: "POST" }));
                await abrirDetalhe(chamado.id);
              } catch (e) {
                erroVisita.textContent = e.message;
              }
            });
            li.append(document.createTextNode(" "), b);
          }
          li.append(
            document.createTextNode(" "),
            botaoAcaoVisita("Reagendar", () => {
              li.appendChild(criarFormReagendar(v, () => abrirDetalhe(chamado.id)));
            }),
          );
        } else if (v.status === "cancelada" && !v.reagendadaParaId) {
          li.append(
            document.createTextNode(" "),
            botaoAcaoVisita("Agendar nova visita", () => {
              li.appendChild(criarFormAgendarNova(v, () => abrirDetalhe(chamado.id)));
            }),
          );
        }
        ul.appendChild(li);
      }
      caixaVisita.appendChild(ul);
    } else {
      const pVazia = document.createElement("p");
      pVazia.className = "chamado-meta";
      pVazia.textContent = "Nenhuma visita agendada para este chamado.";
      caixaVisita.appendChild(pVazia);
    }
    destinoLateral.appendChild(caixaVisita);
  }

  // ---- Base de conhecimento ----
  {
    const caixaKb = document.createElement("div");
    caixaKb.className = "cartao-analise";
    const tituloKb = document.createElement("h3");
    tituloKb.textContent = "Base de conhecimento";
    caixaKb.appendChild(tituloKb);
    if (artigosVinculados && artigosVinculados.length) {
      const pVin = document.createElement("p");
      pVin.className = "chamado-meta";
      pVin.textContent = "Artigos vinculados a este chamado:";
      caixaKb.appendChild(pVin);
      const ulVin = document.createElement("ul");
      for (const art of artigosVinculados) {
        const li = document.createElement("li");
        const det = document.createElement("details");
        const sum = document.createElement("summary");
        sum.textContent = art.titulo;
        const corpoArt = document.createElement("p");
        corpoArt.textContent = art.conteudo;
        det.append(sum, corpoArt);
        li.appendChild(det);
        ulVin.appendChild(li);
      }
      caixaKb.appendChild(ulVin);
    }
    const formBuscaKb = document.createElement("div");
    formBuscaKb.className = "coleta-form";
    const inpBuscaKb = document.createElement("input");
    inpBuscaKb.type = "search";
    inpBuscaKb.placeholder = "Buscar artigo (LOS, Wi-Fi, cabo…)";
    inpBuscaKb.setAttribute("aria-label", "Buscar artigo na base de conhecimento");
    const btnBuscarKb = document.createElement("button");
    btnBuscarKb.type = "button";
    btnBuscarKb.className = "secundario";
    btnBuscarKb.textContent = "Buscar";
    const listaKb = document.createElement("div");
    btnBuscarKb.addEventListener("click", async () => {
      listaKb.innerHTML = "";
      try {
        const dados = await lerJson(
          await fetch(`/atendimento/api/kb?busca=${encodeURIComponent(inpBuscaKb.value.trim())}`),
        );
        if (!dados.artigos || !dados.artigos.length) {
          const pNada = document.createElement("p");
          pNada.className = "chamado-meta";
          pNada.textContent = "Nenhum artigo para essa busca.";
          listaKb.appendChild(pNada);
        }
        for (const art of dados.artigos || []) {
          const det = document.createElement("details");
          const sum = document.createElement("summary");
          sum.textContent = art.titulo;
          const corpoArt = document.createElement("p");
          corpoArt.textContent = art.conteudo;
          det.append(sum, corpoArt);
          listaKb.appendChild(det);
        }
      } catch (e) {
        listaKb.textContent = e.message;
      }
    });
    formBuscaKb.append(inpBuscaKb, btnBuscarKb);
    caixaKb.append(formBuscaKb, listaKb);

    const inpTituloKb = document.createElement("input");
    inpTituloKb.type = "text";
    inpTituloKb.placeholder = "Título do novo artigo";
    inpTituloKb.maxLength = 160;
    inpTituloKb.setAttribute("aria-label", "Título do artigo");
    const inpConteudoKb = document.createElement("textarea");
    inpConteudoKb.rows = 3;
    inpConteudoKb.placeholder = "Conteúdo do artigo (passo a passo)…";
    inpConteudoKb.setAttribute("aria-label", "Conteúdo do artigo");
    const inpTagsKb = document.createElement("input");
    inpTagsKb.type = "text";
    inpTagsKb.placeholder = "Tags (vírgula)";
    inpTagsKb.setAttribute("aria-label", "Tags do artigo");
    const labelVincular = document.createElement("label");
    const chkVincular = document.createElement("input");
    chkVincular.type = "checkbox";
    chkVincular.checked = true;
    labelVincular.append(chkVincular, document.createTextNode(" Vincular a este chamado"));
    const btnCriarKb = document.createElement("button");
    btnCriarKb.type = "button";
    btnCriarKb.className = "secundario";
    btnCriarKb.textContent = "Salvar artigo";
    const erroKb = document.createElement("p");
    erroKb.className = "mensagem-erro";
    erroKb.setAttribute("role", "alert");
    const okKb = document.createElement("p");
    okKb.className = "mensagem-ok";
    okKb.setAttribute("role", "status");
    btnCriarKb.addEventListener("click", async () => {
      erroKb.textContent = "";
      okKb.textContent = "";
      try {
        await lerJson(
          await fetch("/atendimento/api/kb", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              titulo: inpTituloKb.value,
              conteudo: inpConteudoKb.value,
              tags: inpTagsKb.value,
              chamadoId: chkVincular.checked ? chamado.id : null,
            }),
          }),
        );
        okKb.textContent = "Artigo salvo na base de conhecimento.";
        inpTituloKb.value = "";
        inpConteudoKb.value = "";
        inpTagsKb.value = "";
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroKb.textContent = e.message;
      }
    });
    caixaKb.append(inpTituloKb, inpConteudoKb, inpTagsKb, labelVincular, btnCriarKb, erroKb, okKb);
    destinoLateral.appendChild(caixaKb);
    recolherCaixa(caixaKb);
  }

  // ---- Problema-mestre relacionado ----
  {
    const caixaProb = document.createElement("div");
    caixaProblemaClasses(caixaProb);
    const tituloProb = document.createElement("h3");
    tituloProb.textContent = "Problema relacionado";
    caixaProb.appendChild(tituloProb);
    const erroProb = document.createElement("p");
    erroProb.className = "mensagem-erro";
    erroProb.setAttribute("role", "alert");
    const textoProb = document.createElement("p");
    textoProb.textContent = problema
      ? `${problema.titulo} (${problema.status} · ${problema.chamadosVinculados} chamado(s) vinculado(s))`
      : "Nenhum problema-mestre vinculado a este chamado.";
    caixaProb.appendChild(textoProb);
    const selProb = document.createElement("select");
    selProb.setAttribute("aria-label", "Problema-mestre");
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = "Selecionar problema…";
    selProb.appendChild(opt0);
    for (const prob of problemasAbertos || []) {
      const opt = document.createElement("option");
      opt.value = String(prob.id);
      opt.textContent = `${prob.titulo} (${prob.chamadosVinculados})`;
      selProb.appendChild(opt);
    }
    const btnVincular = document.createElement("button");
    btnVincular.type = "button";
    btnVincular.className = "secundario";
    btnVincular.textContent = problema ? "Trocar problema" : "Vincular problema";
    btnVincular.addEventListener("click", async () => {
      erroProb.textContent = "";
      try {
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/problema`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ problemaId: selProb.value ? Number(selProb.value) : null }),
          }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroProb.textContent = e.message;
      }
    });
    const inpNovoProb = document.createElement("input");
    inpNovoProb.type = "text";
    inpNovoProb.placeholder = "Título do novo problema (ex.: Rompimento OLT-01)";
    inpNovoProb.maxLength = 160;
    inpNovoProb.setAttribute("aria-label", "Título do novo problema");
    const btnCriarProb = document.createElement("button");
    btnCriarProb.type = "button";
    btnCriarProb.className = "secundario";
    btnCriarProb.textContent = "Criar e vincular problema";
    btnCriarProb.addEventListener("click", async () => {
      erroProb.textContent = "";
      try {
        const corpo = await lerJson(
          await fetch("/atendimento/api/problemas", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ titulo: inpNovoProb.value }),
          }),
        );
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/problema`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ problemaId: corpo.problema.id }),
          }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroProb.textContent = e.message;
      }
    });
    caixaProb.append(selProb, btnVincular, inpNovoProb, btnCriarProb, erroProb);
    if (problema && problema.status === "aberta") {
      const btnResolverProb = document.createElement("button");
      btnResolverProb.type = "button";
      btnResolverProb.className = "secundario";
      btnResolverProb.textContent = "Resolver problema";
      btnResolverProb.addEventListener("click", async () => {
        try {
          await lerJson(await fetch(`/atendimento/api/problemas/${problema.id}/resolver`, { method: "POST" }));
          await abrirDetalhe(chamado.id);
        } catch (e) {
          erroProb.textContent = e.message;
        }
      });
      caixaProb.appendChild(btnResolverProb);
    }
    destinoLateral.appendChild(caixaProb);
    recolherCaixa(caixaProb);
  }

  // ---- Anexos do chamado ----
  {
    const caixaAnexo = document.createElement("div");
    caixaAnexo.className = "cartao-analise";
    const tituloAnexo = document.createElement("h3");
    tituloAnexo.textContent = "Anexos";
    caixaAnexo.appendChild(tituloAnexo);
    const inputArquivo = document.createElement("input");
    inputArquivo.type = "file";
    inputArquivo.accept = ".jpg,.jpeg,.png,.pdf";
    inputArquivo.setAttribute("aria-label", "Arquivo do anexo (JPEG, PNG ou PDF)");
    const btnAnexar = document.createElement("button");
    btnAnexar.type = "button";
    btnAnexar.className = "secundario";
    btnAnexar.textContent = "Anexar arquivo";
    const erroAnexo = document.createElement("p");
    erroAnexo.className = "mensagem-erro";
    erroAnexo.setAttribute("role", "alert");
    btnAnexar.addEventListener("click", async () => {
      erroAnexo.textContent = "";
      const arquivo = inputArquivo.files && inputArquivo.files[0];
      if (!arquivo) {
        erroAnexo.textContent = "Escolha um arquivo (JPEG, PNG ou PDF).";
        return;
      }
      try {
        const form = new FormData();
        form.append("arquivo", arquivo);
        await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/anexos`, { method: "POST", body: form }),
        );
        await abrirDetalhe(chamado.id);
      } catch (e) {
        erroAnexo.textContent = e.message;
      }
    });
    caixaAnexo.append(inputArquivo, btnAnexar, erroAnexo);
    if (anexos && anexos.length) {
      const ul = document.createElement("ul");
      ul.className = "coletas-lista";
      for (const an of anexos) {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = `/atendimento/api/chamados/${chamado.id}/anexos/${an.id}`;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = an.nome;
        const meta = document.createElement("span");
        meta.className = "chamado-meta";
        meta.textContent = ` · ${Math.round(an.tamanhoBytes / 1024)} KB · ${an.enviadoPor} · ${formatarData(an.criadoEm)}`;
        li.append(link, meta);
        ul.appendChild(li);
      }
      caixaAnexo.appendChild(ul);
    } else {
      const pVazia = document.createElement("p");
      pVazia.className = "chamado-meta";
      pVazia.textContent = "Nenhum anexo além das fotos da triagem.";
      caixaAnexo.appendChild(pVazia);
    }
    destinoLateral.appendChild(caixaAnexo);
    recolherCaixa(caixaAnexo);
  }

  // ---- Link do portal do cliente (por contrato) ----
  {
    const caixaPortal = document.createElement("div");
    caixaPortal.className = "cartao-analise";
    const tituloPortal = document.createElement("h3");
    tituloPortal.textContent = "Portal do cliente";
    caixaPortal.appendChild(tituloPortal);
    const textoPortal = document.createElement("p");
    textoPortal.className = "chamado-meta";
    textoPortal.textContent =
      "Link mágico do contrato (30 dias): o cliente acompanha os chamados e abre problema novo sem usuário/senha.";
    const btnPortal = document.createElement("button");
    btnPortal.type = "button";
    btnPortal.className = "secundario";
    btnPortal.textContent = "Gerar link do portal";
    const areaPortal = document.createElement("div");
    areaPortal.className = "link-gerado";
    areaPortal.hidden = true;
    const inputPortal = document.createElement("input");
    inputPortal.type = "text";
    inputPortal.readOnly = true;
    inputPortal.setAttribute("aria-label", "Link do portal do cliente");
    const btnCopiarPortal = document.createElement("button");
    btnCopiarPortal.type = "button";
    btnCopiarPortal.className = "secundario";
    btnCopiarPortal.textContent = "Copiar link";
    btnCopiarPortal.addEventListener("click", async () => {
      inputPortal.select();
      try {
        await navigator.clipboard.writeText(inputPortal.value);
      } catch {
        document.execCommand("copy");
      }
    });
    areaPortal.append(inputPortal, btnCopiarPortal);
    const erroPortal = document.createElement("p");
    erroPortal.className = "mensagem-erro";
    erroPortal.setAttribute("role", "alert");
    btnPortal.addEventListener("click", async () => {
      erroPortal.textContent = "";
      try {
        const corpo = await lerJson(
          await fetch(
            `/atendimento/api/contratos/${encodeURIComponent(chamado.codigoContrato)}/portal-link`,
            { method: "POST" },
          ),
        );
        inputPortal.value = corpo.link;
        areaPortal.hidden = false;
      } catch (e) {
        erroPortal.textContent = e.message;
      }
    });
    caixaPortal.append(textoPortal, btnPortal, areaPortal, erroPortal);
    destinoLateral.appendChild(caixaPortal);
    recolherCaixa(caixaPortal);
  }

  // ---- Confirmação do cliente antes de finalizar ----
  if (chamado.status === "enviado" || chamado.status === "fechado") {
    const caixaConf = document.createElement("div");
    caixaConf.className = "cartao-analise confirmacao-box";
    caixaConf.id = "acao-confirmacao";
    const tituloConf = document.createElement("h3");
    tituloConf.textContent = "Confirmação do cliente";
    caixaConf.appendChild(tituloConf);
    const textoConf = document.createElement("p");
    const areaLinkConf = document.createElement("div");
    areaLinkConf.className = "link-gerado";
    areaLinkConf.hidden = true;
    const inputLinkConf = document.createElement("input");
    inputLinkConf.type = "text";
    inputLinkConf.readOnly = true;
    inputLinkConf.setAttribute("aria-label", "Link de confirmação para o cliente");
    const btnCopiarConf = document.createElement("button");
    btnCopiarConf.type = "button";
    btnCopiarConf.className = "secundario";
    btnCopiarConf.textContent = "Copiar link";
    btnCopiarConf.addEventListener("click", async () => {
      inputLinkConf.select();
      try {
        await navigator.clipboard.writeText(inputLinkConf.value);
      } catch {
        document.execCommand("copy");
      }
    });
    areaLinkConf.append(inputLinkConf, btnCopiarConf);
    const erroConf = document.createElement("p");
    erroConf.className = "mensagem-erro";
    erroConf.setAttribute("role", "alert");
    let rotuloBotaoConf = null;
    if (chamado.status === "fechado") {
      textoConf.textContent =
        chamado.confirmacaoResolvido === true
          ? `Cliente confirmou a resolução${chamado.confirmacaoEm ? ` em ${formatarData(chamado.confirmacaoEm)}` : ""}${chamado.confirmacaoComentario ? `: “${chamado.confirmacaoComentario}”` : ""}.`
          : chamado.finalizacaoMotivo
            ? `Encerrado sem confirmação do cliente. Motivo registrado: ${chamado.finalizacaoMotivo}`
            : "Atendimento encerrado.";
    } else if (chamado.confirmacaoResolvido === true) {
      textoConf.textContent = `Cliente confirmou que o problema foi resolvido${chamado.confirmacaoEm ? ` em ${formatarData(chamado.confirmacaoEm)}` : ""}${chamado.confirmacaoComentario ? `: “${chamado.confirmacaoComentario}”` : ""}. Agora é só finalizar abaixo.`;
    } else if (chamado.confirmacaoResolvido === false) {
      textoConf.textContent = `Cliente informou que o problema NÃO foi resolvido${chamado.confirmacaoEm ? ` em ${formatarData(chamado.confirmacaoEm)}` : ""}${chamado.confirmacaoComentario ? `: “${chamado.confirmacaoComentario}”` : ""}. Continue o atendimento e peça uma nova confirmação depois.`;
      rotuloBotaoConf = "Pedir nova confirmação do cliente";
    } else if (chamado.confirmacaoSolicitadaEm) {
      textoConf.textContent = `Aguardando a resposta do cliente desde ${formatarData(chamado.confirmacaoSolicitadaEm)}${chamado.confirmacaoExpiraEm ? ` — prazo até ${formatarData(chamado.confirmacaoExpiraEm)}; sem resposta, encerra automaticamente` : ""}.`;
      rotuloBotaoConf = "Gerar novo link de confirmação";
    } else {
      textoConf.textContent =
        "Envie o link para o cliente confirmar se o problema foi resolvido antes de finalizar. Ele tem 48h para responder; sem resposta, o chamado encerra automaticamente.";
      rotuloBotaoConf = "Enviar para confirmação do cliente";
    }
    caixaConf.appendChild(textoConf);
    if (rotuloBotaoConf) {
      const btnConf = document.createElement("button");
      btnConf.type = "button";
      btnConf.className = "botao-gradiente";
      btnConf.textContent = rotuloBotaoConf;
      btnConf.addEventListener("click", async () => {
        btnConf.disabled = true;
        try {
          const corpo = await lerJson(
            await fetch(`/atendimento/api/chamados/${chamado.id}/solicitar-confirmacao`, {
              method: "POST",
            }),
          );
          inputLinkConf.value = corpo.link;
          areaLinkConf.hidden = false;
          textoConf.textContent = `Link gerado (resposta do cliente até ${formatarData(corpo.confirmacaoExpiraEm)}). Copie e envie ao cliente — o link anterior deixa de valer.`;
          btnConf.textContent = "Link gerado — pode reenviar outro";
          btnConf.disabled = false;
          await carregarLista();
        } catch (e) {
          erroConf.textContent = e.message;
          btnConf.disabled = false;
        }
      });
      caixaConf.appendChild(btnConf);
    }
    caixaConf.append(areaLinkConf, erroConf);
    destinoLateral.appendChild(caixaConf);
  }

  if (efetivo === "aguardando" || efetivo === "expirado") {
    const caixaLink = document.createElement("div");
    caixaLink.className = "novo-link-box";
    const textoLink = document.createElement("p");
    textoLink.className = "chamado-meta";
    textoLink.textContent =
      efetivo === "expirado"
        ? "O link deste chamado expirou sem envio. Gere um novo para reenviar ao cliente."
        : "Se o cliente perdeu o link, gere um novo (o anterior para de valer).";
    const btnLink = document.createElement("button");
    btnLink.type = "button";
    btnLink.className = "secundario";
    btnLink.textContent = "Gerar novo link";
    const areaLink = document.createElement("div");
    areaLink.className = "link-gerado";
    areaLink.hidden = true;
    const inputLink = document.createElement("input");
    inputLink.type = "text";
    inputLink.readOnly = true;
    inputLink.setAttribute("aria-label", "Novo link do cliente");
    const btnCopiarLink = document.createElement("button");
    btnCopiarLink.type = "button";
    btnCopiarLink.className = "secundario";
    btnCopiarLink.textContent = "Copiar";
    btnCopiarLink.addEventListener("click", async () => {
      inputLink.select();
      try {
        await navigator.clipboard.writeText(inputLink.value);
        btnCopiarLink.textContent = "Copiado!";
        setTimeout(() => (btnCopiarLink.textContent = "Copiar"), 2000);
      } catch {
        document.execCommand("copy");
      }
    });
    areaLink.append(inputLink, btnCopiarLink);
    btnLink.addEventListener("click", async () => {
      btnLink.disabled = true;
      try {
        const corpo = await lerJson(
          await fetch(`/atendimento/api/chamados/${chamado.id}/novo-link`, { method: "POST" }),
        );
        inputLink.value = corpo.link;
        areaLink.hidden = false;
        btnLink.textContent = "Link gerado (válido 48h)";
        await carregarLista();
      } catch (e) {
        textoLink.textContent = e.message;
        btnLink.disabled = false;
      }
    });
    caixaLink.append(textoLink, btnLink, areaLink);
    destinoLateral.appendChild(caixaLink);
    recolherCaixa(caixaLink);
  }

  if (testes && testes.length) {
    const tituloTestes = document.createElement("h3");
    tituloTestes.textContent = "Testes de velocidade";
    div.appendChild(tituloTestes);
    const gradeTestes = document.createElement("div");
    gradeTestes.className = "testes-grid";
    for (const t of testes) {
      const item = document.createElement("div");
      item.className = "teste-item";
      const tituloItem = document.createElement("h4");
      tituloItem.textContent = ROTULOS_TESTE[t.tipo] || t.tipo;
      item.appendChild(tituloItem);
      const metricas = document.createElement("div");
      metricas.className = "teste-metricas";
      const metrica = (rotulo, valor) => {
        const celula = document.createElement("div");
        const rot = document.createElement("span");
        rot.textContent = rotulo;
        const val = document.createElement("strong");
        val.textContent = valor;
        celula.append(rot, val);
        return celula;
      };
      metricas.append(
        metrica("Download", `${formatarNumero(t.downloadMbps)} Mbps`),
        metrica("Upload", `${formatarNumero(t.uploadMbps)} Mbps`),
        metrica("Latência", `${formatarNumero(t.latenciaMs)} ms`),
        metrica("Jitter", `${formatarNumero(t.jitterMs)} ms`),
      );
      item.appendChild(metricas);
      if (t.foraRede) {
        const avisoRede = document.createElement("span");
        avisoRede.className = "badge badge-expirado teste-aviso";
        avisoRede.textContent = "fora da rede do provedor";
        item.appendChild(avisoRede);
      }
      if (t.asnOrigem) {
        const asn = document.createElement("span");
        asn.className = "chamado-meta teste-asn";
        asn.textContent = `ASN ${t.asnOrigem}`;
        item.appendChild(asn);
      }
      gradeTestes.appendChild(item);
    }
    div.appendChild(gradeTestes);
  }

  if (equipamento) {
    const cartaoEquip = document.createElement("div");
    cartaoEquip.className = "diagnostico-card";
    const tituloEquip = document.createElement("h3");
    tituloEquip.textContent = "Equipamento (coleta automática do provedor)";
    cartaoEquip.appendChild(tituloEquip);
    const dlEquip = document.createElement("dl");
    dlEquip.className = "detalhes";
    const itensEquip = [
      ["Tipo", equipamento.tipo],
      ["Modelo", equipamento.modelo || "—"],
    ];
    if (equipamento.sinalDbm !== null && equipamento.sinalDbm !== undefined) {
      itensEquip.push(["Sinal da antena", `${formatarNumero(equipamento.sinalDbm)} dBm`]);
    }
    if (equipamento.nivelOpticoDbm !== null && equipamento.nivelOpticoDbm !== undefined) {
      itensEquip.push(["Nível óptico (OLT)", `${formatarNumero(equipamento.nivelOpticoDbm)} dBm`]);
    }
    itensEquip.push(["LOS remoto", equipamento.losRemoto ? "sim" : "não"]);
    if (equipamento.uptimeSeg !== null && equipamento.uptimeSeg !== undefined) {
      itensEquip.push(["Uptime", `${Math.floor(equipamento.uptimeSeg / 86400)} dias`]);
    }
    if (equipamento.clientesWifi) {
      itensEquip.push(["Clientes Wi-Fi", String(equipamento.clientesWifi)]);
    }
    if (equipamento.canalWifi) {
      itensEquip.push(["Canal Wi-Fi", String(equipamento.canalWifi)]);
    }
    itensEquip.push(["Atualizado em", formatarData(equipamento.atualizadoEm)]);
    for (const [termo, valor] of itensEquip) {
      const dt = document.createElement("dt");
      dt.textContent = termo;
      const dd = document.createElement("dd");
      dd.textContent = valor;
      dlEquip.append(dt, dd);
    }
    cartaoEquip.appendChild(dlEquip);
    div.appendChild(cartaoEquip);
    recolherCaixa(cartaoEquip);
  }

  if (submissao && submissao.diagnostico) {
    const d = submissao.diagnostico;
    const cartaoDiag = document.createElement("div");
    cartaoDiag.className = "diagnostico-card";
    const tituloDiag = document.createElement("h3");
    tituloDiag.textContent = "Diagnóstico inicial automático";
    const rotuloConfianca = { alta: "alta", media: "média", baixa: "baixa" };
    const badgeConfianca = document.createElement("span");
    badgeConfianca.className = `badge confianca-${d.confianca}`;
    badgeConfianca.textContent = `confiança ${rotuloConfianca[d.confianca] || d.confianca}`;
    tituloDiag.append(document.createTextNode(" "), badgeConfianca);
    cartaoDiag.appendChild(tituloDiag);
    const dlDiag = document.createElement("dl");
    dlDiag.className = "detalhes";
    const itensDiag = [
      ["Código", d.codigo],
      ["Causa provável", d.causaProvavel],
      ["Confiança", rotuloConfianca[d.confianca] || d.confianca],
    ];
    for (const [termo, valor] of itensDiag) {
      const dt = document.createElement("dt");
      dt.textContent = termo;
      const dd = document.createElement("dd");
      dd.textContent = valor;
      dlDiag.append(dt, dd);
    }
    cartaoDiag.appendChild(dlDiag);
    const rotuloEv = document.createElement("p");
    rotuloEv.textContent = "Evidências:";
    const ulEv = document.createElement("ul");
    for (const ev of d.evidencias || []) {
      const li = document.createElement("li");
      li.textContent = ev;
      ulEv.appendChild(li);
    }
    const rotuloPassos = document.createElement("p");
    rotuloPassos.textContent = "Próximos passos:";
    const ulPassos = document.createElement("ul");
    for (const passo of d.proximosPassos || []) {
      const li = document.createElement("li");
      li.textContent = passo;
      ulPassos.appendChild(li);
    }
    cartaoDiag.append(rotuloEv, ulEv, rotuloPassos, ulPassos);
    div.appendChild(cartaoDiag);
    recolherCaixa(cartaoDiag);
  }

  if (!submissao) {
    const aviso = document.createElement("p");
    aviso.textContent = "O cliente ainda não enviou as respostas.";
    div.appendChild(aviso);
  } else if (fotos && fotos.length) {
    const titulo = document.createElement("h3");
    titulo.textContent = "Fotos enviadas";
    const seloFoto = criarSeloFoto(chamado);
    if (seloFoto) titulo.append(document.createTextNode(" "), seloFoto);
    div.appendChild(titulo);
    const gradeFotos = document.createElement("div");
    gradeFotos.className = "fotos-grid";
    for (const foto of fotos) {
      const figura = document.createElement("figure");
      figura.className = "foto-item";
      const img = document.createElement("img");
      img.className = "foto-miniatura";
      img.alt = `Foto do ${foto.tipo === "onu" ? "equipamento ONU" : "roteador"}`;
      img.src = `/atendimento/api/chamados/${chamado.id}/fotos/${foto.id}`;
      const legenda = document.createElement("figcaption");
      legenda.textContent = `${foto.tipo === "onu" ? "ONU" : "Roteador"} · ${Math.round(foto.tamanhoBytes / 1024)} KB`;
      const botaoFoto = document.createElement("button");
      botaoFoto.type = "button";
      botaoFoto.className = "foto-botao";
      botaoFoto.setAttribute("aria-label", `Ampliar ${img.alt}`);
      botaoFoto.appendChild(img);
      botaoFoto.addEventListener("click", () => abrirZoomFoto(img.src, img.alt, legenda.textContent));
      figura.append(botaoFoto, legenda);
      gradeFotos.appendChild(figura);
    }
    div.appendChild(gradeFotos);
  } else {
    const aviso = document.createElement("p");
    aviso.textContent = "O cliente não enviou fotos.";
    div.appendChild(aviso);
  }
  secao.hidden = false;
  secao.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function abrirDetalhe(id) {
  try {
    const corpo = await lerJson(await fetch(`/atendimento/api/chamados/${id}`));
    mostrarDetalhe(corpo.chamado, corpo.submissao, corpo.fotos, corpo.testes, corpo.fechamento, corpo.equipamento, corpo.analiseOperador, corpo.coletas, corpo.equipamentosProvedor, corpo.timeline, corpo.visitas, corpo.artigosVinculados, corpo.problema, corpo.problemasAbertos, corpo.anexos, corpo.grupoNome, corpo.grupos);
    renderizarLista();
  } catch (e) {
    $("area-lista").hidden = false;
    $("secao-detalhe").hidden = true;
    $("erro-lista").textContent = e.message;
  }
}

let visaoRapida = "todos";
let ordenacaoLista = "criticos";
const selecionados = new Set();
let ultimaListaFiltrada = [];

function pontuacaoCritica(c, repeticoes) {
  if (c.status === "fechado") return 0;
  const agora = Date.now();
  const prazo = c.prazoEfetivoEm ? new Date(c.prazoEfetivoEm).getTime() : null;
  let pts = 0;
  if (prazo !== null && prazo < agora) pts += 100;
  else if (prazo !== null && prazo <= agora + 4 * 3600_000) pts += 50;
  if (c.prioridade === "urgente") pts += 30;
  else if (c.prioridade === "alta") pts += 15;
  const tok = c.tokenExpiraEm ? new Date(c.tokenExpiraEm).getTime() : null;
  if (c.status === "aguardando" && tok !== null) {
    if (tok <= agora) pts += 40;
    else if (tok <= agora + 24 * 3600_000) pts += 10;
  }
  if (c.status === "enviado" && c.confirmacaoSolicitadaEm && c.confirmacaoResolvido === null) {
    const exp = c.confirmacaoExpiraEm ? new Date(c.confirmacaoExpiraEm).getTime() : null;
    if (exp !== null && exp <= agora) pts += 40;
    else if (exp !== null && exp <= agora + 4 * 3600_000) pts += 20;
  }
  const dias = Math.floor((agora - new Date(c.criadoEm).getTime()) / 86_400_000);
  pts += Math.min(20, Math.max(0, dias));
  pts += Math.max(0, (repeticoes || 1) - 1) * 3;
  return pts;
}

const CATEGORIAS_PADRAO = [
  ["Rede", "Fibra"],
  ["Rede", "Rádio"],
  ["Wi-Fi", ""],
  ["Equipamento do cliente", ""],
  ["Financeiro", ""],
  ["Outro", ""],
];
let categoriasCarregadas = CATEGORIAS_PADRAO.map(([categoria, subcategoria]) => ({ categoria, subcategoria }));

function preencherSubcategorias(selectCategoria, selectSub) {
  const atual = selectSub.value;
  const subs = [...new Set(categoriasCarregadas.filter((c) => c.categoria === selectCategoria.value).map((c) => c.subcategoria).filter(Boolean))];
  selectSub.innerHTML = "";
  const opt0 = document.createElement("option");
  opt0.value = "";
  opt0.textContent = "Sem subcategoria";
  selectSub.appendChild(opt0);
  for (const sub of subs) {
    const opt = document.createElement("option");
    opt.value = sub;
    opt.textContent = sub;
    selectSub.appendChild(opt);
  }
  selectSub.value = atual;
}

function popularSelectCategorias(selectEl, primeiraOpcao, valorPrimeira = "") {
  const atual = selectEl.value;
  selectEl.innerHTML = "";
  const opt0 = document.createElement("option");
  opt0.value = valorPrimeira;
  opt0.textContent = primeiraOpcao;
  selectEl.appendChild(opt0);
  for (const cat of [...new Set(categoriasCarregadas.map((c) => c.categoria))]) {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    selectEl.appendChild(opt);
  }
  // Valor inexistente (ex.: "todos" quando a 1ª opção era "") cai para a 1ª opção.
  selectEl.value = [...selectEl.options].some((o) => o.value === atual) ? atual : valorPrimeira;
}

async function carregarCategorias() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/categorias"));
    if (dados.categorias && dados.categorias.length) categoriasCarregadas = dados.categorias;
  } catch {
    // segue com as categorias padrão
  }
  popularSelectCategorias($("filtro-categoria"), "Todas as categorias", "todos");
  popularSelectCategorias($("atrib-categoria"), "Sem categoria");
  popularSelectCategorias($("novo-categoria"), "Sem categoria");
  $("filtro-categoria").value = "todos";
  preencherSubcategorias($("atrib-categoria"), $("atrib-subcategoria"));
  preencherSubcategorias($("novo-categoria"), $("novo-subcategoria"));
  renderizarLista();
}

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

function criarFormReagendar(visita, aoConcluir) {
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

function criarFormAgendarNova(visitaAnterior, aoConcluir) {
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

function botaoAcaoVisita(rotulo, aoClicar) {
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

async function carregarAgenda() {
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
      botaoAcaoVisita("Abrir chamado", () => abrirDetalhe(visita.chamadoId)),
    );
  }
  ul.appendChild(li);
  caixa.hidden = false;
}

$("btn-agenda-ant")?.addEventListener("click", () => { agendaSemanaOffset -= 1; void carregarAgenda(); });
$("btn-agenda-prox")?.addEventListener("click", () => { agendaSemanaOffset += 1; void carregarAgenda(); });
$("btn-agenda-hoje")?.addEventListener("click", () => { agendaSemanaOffset = 0; void carregarAgenda(); });

document.querySelectorAll(".chip-visao").forEach((btn) => {
  btn.addEventListener("click", () => {
    visaoRapida = btn.dataset.visao || "todos";
    document.querySelectorAll(".chip-visao").forEach((b) =>
      b.classList.toggle("ativa", b === btn),
    );
    renderizarLista();
  });
});

// ---- Período de abertura ----
for (const id of ["filtro-de", "filtro-ate"]) {
  $(id)?.addEventListener("change", () => {
    paginaAtual = 1;
    renderizarLista();
  });
}

// ---- Ações em lote ----
function atualizarBarraLote() {
  const barra = $("barra-lote");
  const marcarTodos = $("marcar-todos");
  if (!barra) return;
  barra.hidden = selecionados.size === 0;
  $("lote-contagem").textContent = `${selecionados.size} selecionado(s)`;
  if (marcarTodos) {
    marcarTodos.checked =
      ultimaListaFiltrada.length > 0 &&
      ultimaListaFiltrada.every((c) => selecionados.has(c.id));
  }
}

$("marcar-todos")?.addEventListener("change", (evento) => {
  if (evento.target.checked) {
    for (const c of ultimaListaFiltrada) selecionados.add(c.id);
  } else {
    selecionados.clear();
  }
  renderizarLista();
  atualizarBarraLote();
});

$("btn-limpar-lote")?.addEventListener("click", () => {
  selecionados.clear();
  $("lote-status").textContent = "";
  renderizarLista();
  atualizarBarraLote();
});

$("btn-aplicar-lote")?.addEventListener("click", async () => {
  const grupo = $("lote-grupo").value;
  const responsavel = $("lote-responsavel").value.trim();
  const prioridade = $("lote-prioridade").value;
  const status = $("lote-status");
  if (!grupo && !responsavel && !prioridade) {
    status.textContent = "Escolha grupo, responsável ou prioridade para aplicar.";
    return;
  }
  const corpo = {};
  if (grupo) corpo.grupoId = Number(grupo);
  if (responsavel) corpo.responsavel = responsavel;
  if (prioridade) corpo.prioridade = prioridade;
  let feitos = 0;
  let erros = 0;
  const ids = [...selecionados];
  for (const id of ids) {
    status.textContent = `Aplicando ${feitos + erros + 1}/${ids.length}…`;
    try {
      const resp = await fetch(`/atendimento/api/chamados/${id}/atribuir`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      });
      if (resp.ok) feitos++;
      else erros++;
    } catch {
      erros++;
    }
  }
  status.textContent = `${feitos} atualizado(s)${erros ? ` · ${erros} falha(s)` : ""}.`;
  selecionados.clear();
  $("lote-responsavel").value = "";
  $("lote-prioridade").value = "";
  await carregarLista();
  atualizarBarraLote();
});

function csvCampo(valor) {
  const s = String(valor ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

$("btn-exportar-lote")?.addEventListener("click", () => {
  const itens = todosChamados.filter((c) => selecionados.has(c.id));
  const linhas = [
    ["protocolo", "contrato", "status", "prioridade", "responsavel", "tecnologia", "plano_mbps", "bairro", "criado_em"],
    ...itens.map((c) => [
      c.protocolo, c.codigoContrato, statusEfetivo(c), c.prioridade, c.responsavel || "",
      c.tecnologia, c.planoDownloadMbps || "", c.bairro || "", c.criadoEm,
    ]),
  ];
  const csv = linhas.map((l) => l.map(csvCampo).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `chamados-selecionados-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

// ---- Visões salvas de filtros ----
const CHAVE_VISOES = "netlens-visoes-chamados";

function lerVisoesSalvas() {
  try {
    const dados = JSON.parse(localStorage.getItem(CHAVE_VISOES) || "{}");
    return dados && typeof dados === "object" ? dados : {};
  } catch {
    return {};
  }
}

function estadoAtualDosFiltros() {
  const valor = (id) => $(id)?.value ?? "";
  return {
    busca: valor("busca-chamado"), status: valor("filtro-status"), tec: valor("filtro-tec"),
    tipo: valor("filtro-tipo"), categoria: valor("filtro-categoria"), prazo: valor("filtro-prazo"),
    responsavel: valor("filtro-responsavel"), ordenacao: valor("filtro-ordenacao"),
    de: valor("filtro-de"), ate: valor("filtro-ate"), visao: visaoRapida,
  };
}

async function aplicarVisaoSalva(v) {
  const set = (id, val) => { const el = $(id); if (el && val !== undefined) el.value = val; };
  set("busca-chamado", v.busca);
  set("filtro-status", v.status);
  set("filtro-tec", v.tec);
  set("filtro-tipo", v.tipo);
  set("filtro-categoria", v.categoria);
  set("filtro-prazo", v.prazo);
  set("filtro-responsavel", v.responsavel);
  set("filtro-ordenacao", v.ordenacao);
  set("filtro-de", v.de);
  set("filtro-ate", v.ate);
  visaoRapida = v.visao || "todos";
  document.querySelectorAll(".chip-visao").forEach((b) =>
    b.classList.toggle("ativa", b.dataset.visao === visaoRapida));
  ordenacaoLista = v.ordenacao || "criticos";
  paginaAtual = 1;
  await carregarLista();
}

function renderizarVisoesSalvas() {
  const box = $("visoes-salvas");
  if (!box) return;
  const visoes = lerVisoesSalvas();
  box.innerHTML = "";
  const nomes = Object.keys(visoes);
  if (!nomes.length) return;
  for (const nome of nomes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-visao";
    btn.textContent = nome;
    btn.title = "Aplicar visão salva";
    btn.addEventListener("click", () => void aplicarVisaoSalva(visoes[nome]));
    const remover = document.createElement("button");
    remover.type = "button";
    remover.className = "chip-visao";
    remover.textContent = "×";
    remover.title = `Remover visão ${nome}`;
    remover.setAttribute("aria-label", `Remover visão ${nome}`);
    remover.addEventListener("click", () => {
      const atuais = lerVisoesSalvas();
      delete atuais[nome];
      localStorage.setItem(CHAVE_VISOES, JSON.stringify(atuais));
      renderizarVisoesSalvas();
    });
    box.append(btn, remover, " ");
  }
}

$("btn-salvar-visao")?.addEventListener("click", () => {
  const nome = (prompt("Nome da visão:") || "").trim();
  if (!nome) return;
  const visoes = lerVisoesSalvas();
  visoes[nome] = estadoAtualDosFiltros();
  localStorage.setItem(CHAVE_VISOES, JSON.stringify(visoes));
  renderizarVisoesSalvas();
});
renderizarVisoesSalvas();

// ---- Atalhos de teclado (fora de campos de texto) ----
document.addEventListener("keydown", (evento) => {
  const alvo = evento.target;
  const tag = (alvo && alvo.tagName ? alvo.tagName : "").toLowerCase();
  const digitando = ["input", "select", "textarea"].includes(tag) || (alvo && alvo.isContentEditable);
  if (digitando) {
    // Esc dentro de um campo solta o foco e devolve os atalhos.
    if (evento.key === "Escape" && alvo && typeof alvo.blur === "function") alvo.blur();
    return;
  }
  if (evento.metaKey || evento.ctrlKey || evento.altKey) return;
  if (evento.key === "/") {
    evento.preventDefault();
    $("busca-chamado").focus();
  } else if (evento.key === "Escape") {
    fecharDetalhe();
  } else if (evento.key.toLowerCase() === "n") {
    irPara("/novo");
  } else if (evento.key.toLowerCase() === "c") {
    irPara("/chamados");
  } else if (evento.key.toLowerCase() === "a") {
    irPara("/agenda");
  }
});

function renderizarLista() {
  const lista = $("lista");
  const busca = $("busca-chamado").value.trim().toLowerCase();
  const filtroStatus = $("filtro-status").value;
  const filtroTec = $("filtro-tec").value;
  const filtroTipo = $("filtro-tipo").value;
  const filtroCategoria = $("filtro-categoria").value;
  const filtroDe = $("filtro-de")?.value || "";
  const filtroAte = $("filtro-ate")?.value || "";
  const filtroPrazo = $("filtro-prazo")?.value || "todos";
  const filtroResp = $("filtro-responsavel")?.value || "todos";
  const agoraMs = Date.now();
  const filtrados = todosChamados.filter((c) => {
    const casaVisao =
      visaoRapida === "todos" ||
      (visaoRapida === "meus" && c.responsavel && c.responsavel === emailAtual) ||
      (visaoRapida === "atrasados" &&
        statusEfetivo(c) !== "fechado" &&
        c.prazoAtendimentoEm &&
        new Date(c.prazoAtendimentoEm).getTime() <= Date.now()) ||
      (visaoRapida === "sem-responsavel" && !c.responsavel);
    const casaBusca =
      !busca ||
      c.protocolo.toLowerCase().includes(busca) ||
      String(c.codigoContrato).toLowerCase().includes(busca);
    const casaStatus = filtroStatus === "todos" || statusEfetivo(c) === filtroStatus;
    const casaTec = filtroTec === "todas" || c.tecnologia === filtroTec;
    const casaTipo = filtroTipo === "todos" || (c.tipo || "incidente") === filtroTipo;
    const casaCategoria =
      !filtroCategoria || filtroCategoria === "todos" || c.categoria === filtroCategoria;
    const prazoMs = c.prazoEfetivoEm ? new Date(c.prazoEfetivoEm).getTime() : null;
    const casaPrazo =
      filtroPrazo === "todos" ||
      (c.status !== "fechado" &&
        prazoMs !== null &&
        ((filtroPrazo === "vencidos" && prazoMs < agoraMs) ||
          (filtroPrazo === "vence4h" && prazoMs >= agoraMs && prazoMs <= agoraMs + 4 * 3600_000)));
    const casaResp = filtroResp === "todos" || c.responsavel === filtroResp;
    const criadoMs = new Date(c.criadoEm).getTime();
    const casaPeriodo =
      (!filtroDe || criadoMs >= new Date(`${filtroDe}T00:00:00`).getTime()) &&
      (!filtroAte || criadoMs <= new Date(`${filtroAte}T23:59:59.999`).getTime());
    return (
      casaBusca && casaStatus && casaTec && casaVisao && casaTipo &&
      casaCategoria && casaPrazo && casaResp && casaPeriodo
    );
  });

  $("chamados-contador").textContent =
    `${filtrados.length} de ${todosChamados.length} chamados` +
    (filtrados.length !== todosChamados.length ? " (filtros ativos)" : "");

  lista.innerHTML = "";
  $("lista-paginacao").hidden = true;
  if (!todosChamados.length) {
    const li = document.createElement("li");
    li.textContent = "Nenhum chamado ainda — crie o primeiro na aba Novo chamado.";
    lista.appendChild(li);
    return;
  }
  if (!filtrados.length) {
    const li = document.createElement("li");
    li.textContent = "Nenhum chamado com esses filtros.";
    lista.appendChild(li);
    return;
  }

  ultimaListaFiltrada = filtrados;
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  if (paginaAtual > totalPaginas) paginaAtual = totalPaginas;
  const inicioPagina = (paginaAtual - 1) * POR_PAGINA;
  const paginaItens = filtrados.slice(inicioPagina, inicioPagina + POR_PAGINA);

  const contagemContratos = new Map();
  for (const c of todosChamados) {
    contagemContratos.set(c.codigoContrato, (contagemContratos.get(c.codigoContrato) || 0) + 1);
  }

  for (const c of paginaItens) {
    const efetivo = statusEfetivo(c);
    const li = document.createElement("li");
    li.className =
      `card-chamado card-${efetivo}` + (c.id === chamadoAtualId ? " selecionado" : "");
    li.title = `Criado em ${formatarData(c.criadoEm)} · link até ${formatarData(c.tokenExpiraEm)}`;

    const ponto = document.createElement("span");
    ponto.className = `ponto-legenda ${c.tecnologia === "radio" ? "seg-radio" : "seg-fibra"}`;
    ponto.style.margin = "0";
    ponto.title = textoTecnologia(c.tecnologia);

    const titulo = document.createElement("strong");
    titulo.className = "card-protocolo";
    titulo.textContent = c.protocolo;

    const badge = document.createElement("span");
    badge.className = `badge badge-${efetivo}`;
    badge.textContent = rotuloStatus(efetivo);

    const linha1 = document.createElement("div");
    linha1.className = "card-linha1";
    const marca = document.createElement("input");
    marca.type = "checkbox";
    marca.className = "marca-chamado";
    marca.checked = selecionados.has(c.id);
    marca.setAttribute("aria-label", `Selecionar chamado ${c.protocolo}`);
    marca.addEventListener("click", (ev) => ev.stopPropagation());
    marca.addEventListener("change", () => {
      if (marca.checked) selecionados.add(c.id);
      else selecionados.delete(c.id);
      atualizarBarraLote();
    });
    linha1.append(marca, ponto, titulo, badge);

    const repeticoes = contagemContratos.get(c.codigoContrato) || 1;
    const slaAtrasado =
      c.status === "enviado" &&
      c.prazoAtendimentoEm &&
      new Date(c.prazoAtendimentoEm).getTime() <= Date.now();

    const metaLinha = document.createElement("div");
    metaLinha.className = "card-meta-linha";
    const itemMeta = (texto, classe) => {
      const s = document.createElement("span");
      if (classe) s.className = classe;
      s.textContent = texto;
      return s;
    };
    const seloMeta = (texto, classe) => {
      const s = document.createElement("span");
      s.className = classe;
      s.textContent = texto;
      return s;
    };
    metaLinha.append(itemMeta(`contrato ${c.codigoContrato}`, "card-contrato"));
    metaLinha.append(itemMeta(textoTecnologia(c.tecnologia)));
    if (c.planoDownloadMbps) metaLinha.append(itemMeta(`${c.planoDownloadMbps} Mbps`));
    if (c.bairro) metaLinha.append(itemMeta(c.bairro));
    if (c.responsavel) metaLinha.append(itemMeta(c.responsavel, "card-responsavel"));
    if (c.prioridade === "alta" || c.prioridade === "urgente") {
      metaLinha.append(seloMeta(`prioridade ${c.prioridade}`, `badge badge-prioridade-${c.prioridade}`));
    }
    if (slaAtrasado) metaLinha.append(seloMeta("SLA em atraso", "badge badge-sla"));
    if (pontuacaoCritica(c, repeticoes) >= 60) {
      li.classList.add("critico");
      metaLinha.append(seloMeta("Crítico", "badge badge-sla"));
    }
    if (repeticoes > 1) metaLinha.append(seloMeta(`reincidente ×${repeticoes}`, "badge badge-reinc"));

    const tempo = document.createElement("span");
    tempo.className = "card-tempo";
    tempo.textContent =
      efetivo === "expirado"
        ? `expirou ${tempoRelativo(c.tokenExpiraEm)}`
        : tempoRelativo(c.criadoEm);

    const acoes = document.createElement("div");
    acoes.className = "card-acoes";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secundario";
    btn.textContent = "Detalhes";
    btn.addEventListener("click", () => abrirChamado(c.id));
    const seloFoto = criarSeloFoto(c);
    if (seloFoto) acoes.appendChild(seloFoto);
    acoes.appendChild(btn);

    linha1.append(tempo, acoes);

    li.append(linha1, metaLinha);
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", `Abrir chamado ${c.protocolo}`);
    li.addEventListener("click", (evento) => {
      if (evento.target.closest("button, input, a, label")) return;
      abrirChamado(c.id);
    });
    li.addEventListener("keydown", (evento) => {
      if (evento.key === "Enter" || evento.key === " ") {
        evento.preventDefault();
        abrirChamado(c.id);
      }
    });
    lista.appendChild(li);
  }

  const paginacao = $("lista-paginacao");
  paginacao.hidden = filtrados.length <= POR_PAGINA;
  if (!paginacao.hidden) {
    $("pagina-info").textContent = `Página ${paginaAtual} de ${totalPaginas}`;
    $("btn-pagina-ant").disabled = paginaAtual <= 1;
    $("btn-pagina-prox").disabled = paginaAtual >= totalPaginas;
  }
}

function renderizarDashboard() {
  const total = todosChamados.length;
  let aguardando = 0;
  let expirado = 0;
  let enviado = 0;
  let fechado = 0;
  let fibra = 0;
  let radio = 0;
  let resolvidos = 0;
  let pendentesCliente = 0;
  const hoje = new Date();
  let criadosHoje = 0;
  let realizadosHoje = 0;
  let realizados7d = 0;
  const corte7d = Date.now() - 7 * 86400000;

  for (const c of todosChamados) {
    const efetivo = statusEfetivo(c);
    if (efetivo === "aguardando") aguardando++;
    else if (efetivo === "expirado") expirado++;
    else if (efetivo === "enviado") enviado++;
    else if (efetivo === "fechado") fechado++;
    else if (efetivo === "resolvido") resolvidos++;
    else if (efetivo === "pendente_cliente") pendentesCliente++;
    if (c.tecnologia === "radio") radio++;
    else fibra++;
    if (mesmoDia(new Date(c.criadoEm), hoje)) criadosHoje++;
    if (c.status === "fechado") {
      const fechadoEm = new Date(c.atualizadoEm).getTime();
      if (mesmoDia(new Date(c.atualizadoEm), hoje)) realizadosHoje++;
      if (fechadoEm >= corte7d) realizados7d++;
    }
  }

  const abertos = aguardando + expirado + enviado + pendentesCliente + resolvidos;
  animarNumero($("met-abertos"), abertos);
  animarNumero($("met-realizados"), fechado);
  animarNumero($("met-aguardando"), aguardando);
  animarNumero($("met-expirado"), expirado);
  animarNumero($("met-total"), total);
  animarNumero($("met-hoje"), criadosHoje);
  animarNumero($("met-enviado"), enviado);
  $("met-abertos-sub").textContent = `${aguardando} aguardando · ${enviado + resolvidos} para fechar`;
  $("met-realizados-sub").textContent = `hoje ${realizadosHoje} · últimos 7 dias ${realizados7d}`;
  $("met-taxa").textContent =
    total === 0 ? "—" : `${Math.round(((enviado + fechado) / total) * 100)}%`;
  const badgeAba = $("aba-badge-chamados");
  if (badgeAba) {
    badgeAba.hidden = enviado + resolvidos === 0;
    badgeAba.textContent = String(enviado + resolvidos);
  }
  const aviso = $("met-expirados-aviso");
  aviso.hidden = expirado === 0;
  if (expirado > 0) {
    aviso.textContent =
      `${expirado} link(s) expirado(s) sem envio do cliente. Se o cliente ainda precisa, crie um novo chamado para gerar um link novo.`;
  }
  $("visao-vazia").hidden = total > 0;

  // Donut por tecnologia (circunferência r=52 ≈ 326,7)
  const circunferencia = 2 * Math.PI * 52;
  const fracaoFibra = total ? fibra / total : 0;
  const fracaoRadio = total ? radio / total : 0;
  $("donut-fibra").setAttribute("stroke-dasharray", `${fracaoFibra * circunferencia} ${circunferencia}`);
  $("donut-radio").setAttribute("stroke-dasharray", `${fracaoRadio * circunferencia} ${circunferencia}`);
  $("donut-radio").setAttribute("stroke-dashoffset", String(-fracaoFibra * circunferencia));
  $("donut-total").textContent = String(total);
  $("dist-fibra").textContent = `Fibra: ${fibra}`;
  $("dist-radio").textContent = `Rádio: ${radio}`;
  $("dist-fibra-pct").textContent = total ? `${Math.round(fracaoFibra * 100)}%` : "";
  $("dist-radio-pct").textContent = total ? `${Math.round(fracaoRadio * 100)}%` : "";

  // Barras dos últimos 7 dias (criados por dia; hoje destacado)
  const diasSemana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const porDia = [];
  for (let i = 6; i >= 0; i--) {
    const dia = new Date(hoje);
    dia.setDate(hoje.getDate() - i);
    porDia.push({
      dia,
      hoje: i === 0,
      total: todosChamados.filter((c) => mesmoDia(new Date(c.criadoEm), dia)).length,
    });
  }
  const maximo = Math.max(1, ...porDia.map((d) => d.total));
  const grafico = $("dias-grafico");
  grafico.innerHTML = "";
  for (const d of porDia) {
    const col = document.createElement("div");
    col.className = "dia-col";
    const num = document.createElement("span");
    num.className = "dia-num";
    num.textContent = d.total ? String(d.total) : "";
    const barra = document.createElement("div");
    barra.className = "dia-barra" + (d.hoje ? " hoje" : "");
    barra.style.height = d.total ? `${Math.max(8, (d.total / maximo) * 100)}%` : "4%";
    if (d.total) barra.style.opacity = String(0.45 + 0.55 * (d.total / maximo));
    const rotulo = document.createElement("span");
    rotulo.className = "dia-rotulo";
    rotulo.textContent = d.hoje ? "hoje" : diasSemana[d.dia.getDay()];
    col.append(num, barra, rotulo);
    grafico.appendChild(col);
  }

  // Precisam de atenção: expirados + enviados sem fechar (mais antigos primeiro)
  const expirados = todosChamados
    .filter((c) => statusEfetivo(c) === "expirado")
    .sort((a, b) => new Date(a.tokenExpiraEm) - new Date(b.tokenExpiraEm));
  const pendentes = todosChamados
    .filter((c) => c.status === "enviado")
    .sort((a, b) => new Date(a.criadoEm) - new Date(b.criadoEm));
  const atencao = [
    ...expirados.map((c) => ({ c, tipo: "expirado" })),
    ...pendentes.map((c) => ({ c, tipo: "enviar" })),
  ].slice(0, 5);
  const ulAtencao = $("atencao-lista");
  ulAtencao.innerHTML = "";
  if (!atencao.length) {
    const li = document.createElement("li");
    li.className = "chamado-meta";
    li.textContent = total
      ? "Tudo em dia: nenhum link expirado e nenhum envio aguardando fechamento."
      : "Nenhum chamado por aqui ainda.";
    ulAtencao.appendChild(li);
  }
  for (const { c, tipo } of atencao) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `atencao-btn ${tipo === "expirado" ? "atencao-expirado" : "atencao-enviar"}`;
    const texto = document.createElement("span");
    texto.textContent = `${c.protocolo} · contrato ${c.codigoContrato}`;
    const badge = document.createElement("span");
    const efetivo = statusEfetivo(c);
    badge.className = `badge badge-${efetivo}`;
    badge.textContent =
      efetivo === "expirado"
        ? `expirou ${tempoRelativo(c.tokenExpiraEm)}`
        : `enviado ${tempoRelativo(c.atualizadoEm)}`;
    const seloFoto = criarSeloFoto(c);
    if (seloFoto) btn.append(texto, seloFoto, badge);
    else btn.append(texto, badge);
    btn.addEventListener("click", () => abrirChamado(c.id));
    li.appendChild(btn);
    ulAtencao.appendChild(li);
  }
}

function detectarNovidades(antiga, nova) {
  const eventos = [];
  const antigaPorId = new Map(antiga.map((c) => [c.id, c]));
  for (const c of nova) {
    const anterior = antigaPorId.get(c.id);
    if (!anterior) {
      if (!idsCriadosPorMim.has(c.id)) eventos.push({ tipo: "novo", chamado: c });
    } else if (anterior.status !== "enviado" && c.status === "enviado") {
      eventos.push({ tipo: "enviado", chamado: c });
    }
  }
  return eventos;
}

async function carregarLista(atualizarAutomaticamente) {
  const automatico = atualizarAutomaticamente === true;
  if (automatico) {
    if (carregandoAutomatico || document.hidden) return;
    carregandoAutomatico = true;
  } else {
    $("erro-lista").textContent = "";
  }
  try {
    const { chamados } = await lerJson(
      await fetch(`/atendimento/api/chamados?ordenacao=${encodeURIComponent(ordenacaoLista)}`),
    );
    const eventos = baseAlertasDefinida ? detectarNovidades(todosChamados, chamados) : [];
    todosChamados = chamados;
    baseAlertasDefinida = true;
    const selResp = $("filtro-responsavel");
    if (selResp) {
      const atualResp = selResp.value;
      const distintos = [...new Set(chamados.map((c) => c.responsavel).filter(Boolean))].sort();
      selResp.innerHTML = '<option value="todos">Todos os responsáveis</option>';
      for (const r of distintos) {
        const opt = document.createElement("option");
        opt.value = r;
        opt.textContent = r;
        selResp.appendChild(opt);
      }
      if (distintos.includes(atualResp)) selResp.value = atualResp;
    }
    renderizarDashboard();
    renderizarLista();
    void carregarAnalytics();
    if (eventos.length) mostrarAlertaNovidade(eventos);
  } catch (e) {
    if (!automatico) $("erro-lista").textContent = e.message;
  } finally {
    if (automatico) carregandoAutomatico = false;
  }
}

// ---- Wizard de novo chamado (4 passos + assistente) ----
const PASSOS_NOVO = 4;
const MSGS_NOVO = {
  1: "Comece pelo código do contrato. Se já atendemos esse contrato, trago plano e bairro automaticamente.",
  2: "Confirme a tecnologia e o plano. Isso muda o diagnóstico — rádio sempre confere a antena.",
  3: "Prioridade define o SLA. O responsável é quem vai acompanhar (pré-preenchido com você).",
  4: "Confira o resumo e crie o chamado. Depois é só copiar o link ou enviar por e-mail.",
};
let passoNovo = 1;
let ultimoCriado = null; // { link, protocolo, contrato, expiraEm, responsavel }
let emailAtual = "";
const CHAVE_ULTIMO_USO = "netlens-novo-ultimo";

function lerUltimoUso() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_ULTIMO_USO) || "null");
  } catch {
    return null;
  }
}

function salvarUltimoUso(dados) {
  try {
    localStorage.setItem(CHAVE_ULTIMO_USO, JSON.stringify(dados));
  } catch { /* sem localStorage: vale só nesta visita */ }
}

/** Aplica o último uso do atendente (tecnologia, prioridade, responsável). */
function aplicarUltimoUso() {
  const uso = lerUltimoUso();
  if (!uso) return;
  if (uso.tecnologia && !$("tecnologia").dataset.tocado) {
    $("tecnologia").value = uso.tecnologia;
  }
  if (uso.prioridade && !$("prioridade-novo").dataset.tocado) {
    $("prioridade-novo").value = uso.prioridade;
  }
  if (uso.responsavel && !$("responsavel-novo").dataset.tocado) {
    $("responsavel-novo").value = uso.responsavel;
  } else if (emailAtual && !$("responsavel-novo").dataset.tocado && !$("responsavel-novo").value) {
    $("responsavel-novo").value = emailAtual;
  }
}

function mostrarPasso(n, opcoes) {
  const forcar = opcoes && opcoes.forcar === true;
  if (n < 1) n = 1;
  if (n > PASSOS_NOVO) n = PASSOS_NOVO;
  if (n > passoNovo && !forcar) {
    // validação ao avançar (Continuar/trilha para frente)
    if (passoNovo === 1) {
      const codigo = $("codigoContrato").value.trim();
      const erro = $("erro-passo-1");
      if (!codigo) {
        erro.textContent = "Informe o código do contrato para continuar.";
        $("codigoContrato").focus();
        return;
      }
      erro.textContent = "";
    }
  }
  if (n === 4 && (!forcar || n !== passoNovo)) montarResumo();
  passoNovo = n;
  document.querySelectorAll("#form-novo .passo-novo").forEach((el) => {
    el.hidden = Number(el.dataset.passo) !== n;
  });
  document.querySelectorAll("#trilha-novo .trilha-item").forEach((btn) => {
    const p = Number(btn.dataset.passoTrilha);
    btn.classList.toggle("atual", p === n);
    btn.classList.toggle("feito", p < n);
    btn.disabled = p > n;
  });
  const msg = $("assistente-novo-msg");
  msg.textContent = MSGS_NOVO[n] || MSGS_NOVO[1];
  msg.classList.remove("pulsar");
  void msg.offsetWidth;
  msg.classList.add("pulsar");
  const focar = n === 1 ? $("codigoContrato") : null;
  if (focar) focar.focus();
}

function montarResumo() {
  const linhas = [
    ["Contrato", $("codigoContrato").value.trim()],
    ["Tecnologia", textoTecnologia($("tecnologia").value)],
    ["Plano", $("planoDownloadMbps").value.trim() ? `${$("planoDownloadMbps").value.trim()} Mbps` : "não informado"],
    ["Bairro", $("bairro").value.trim() || "não informado"],
    ["Prioridade", $("prioridade-novo").selectedOptions[0].textContent],
    ["Responsável", $("responsavel-novo").value.trim() || "quem fechar o chamado"],
  ];
  const dl = $("resumo-novo");
  dl.textContent = "";
  for (const [rotulo, valor] of linhas) {
    const dt = document.createElement("dt");
    dt.textContent = rotulo;
    const dd = document.createElement("dd");
    dd.textContent = valor;
    dl.append(dt, dd);
  }
}

document.querySelectorAll("[data-avancar]").forEach((btn) => {
  // sem forcar: valida contrato no passo 1 antes de avançar
  btn.addEventListener("click", () => mostrarPasso(Number(btn.dataset.avancar) + 1));
});
document.querySelectorAll("[data-voltar]").forEach((btn) => {
  btn.addEventListener("click", () => mostrarPasso(Number(btn.dataset.voltar) - 1, { forcar: true }));
});
document.querySelectorAll("#trilha-novo .trilha-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const alvo = Number(btn.dataset.passoTrilha);
    // ir para trás/atual: forçar; para frente: validar
    mostrarPasso(alvo, alvo <= passoNovo ? { forcar: true } : undefined);
  });
});

// Marca campos tocados para não sobrescrever escolha do atendente
for (const id of ["tecnologia", "prioridade-novo", "responsavel-novo", "planoDownloadMbps", "bairro"]) {
  $(id).addEventListener("change", () => {
    $(id).dataset.tocado = "1";
  });
}

$("codigoContrato").addEventListener("change", async () => {
  const codigo = $("codigoContrato").value.trim();
  const dica = $("contrato-dica");
  dica.textContent = "";
  if (!codigo) return;
  try {
    const corpo = await lerJson(
      await fetch(`/atendimento/api/contratos/${encodeURIComponent(codigo)}/sugerir`),
    );
    if (!corpo.encontrado) return;
    const partes = [];
    if (corpo.planoMbps && !$("planoDownloadMbps").value) {
      $("planoDownloadMbps").value = corpo.planoMbps;
      partes.push(`plano ${corpo.planoMbps} Mbps`);
    }
    if (corpo.bairro && !$("bairro").value) {
      $("bairro").value = corpo.bairro;
      partes.push(`bairro ${corpo.bairro}`);
    }
    if (corpo.tecnologia && !$("tecnologia").dataset.tocado) {
      $("tecnologia").value = corpo.tecnologia;
      partes.push(`tecnologia ${textoTecnologia(corpo.tecnologia).toLowerCase()}`);
    }
    if (corpo.prioridade && !$("prioridade-novo").dataset.tocado) {
      $("prioridade-novo").value = corpo.prioridade;
    }
    dica.textContent = partes.length
      ? `Sugerimos: ${partes.join(" · ")} (último cadastro).`
      : "Contrato já conhecido.";
  } catch (e) { /* sugestão é só apoio */ }
});

/** Monta o corpo do e-mail (resumo formal das 2 vias de contato). */
function montarEmail() {
  if (!ultimoCriado) return null;
  const para = ($("responsavel-novo").value.trim() || ultimoCriado.responsavel || "").trim();
  const destino = para.includes("@") ? para : "";
  const assunto = `Formulário de triagem — protocolo ${ultimoCriado.protocolo}`;
  const corpo = [
    "Olá!",
    "",
    `Estamos abrindo um atendimento para o contrato ${ultimoCriado.contrato}.`,
    `Protocolo: ${ultimoCriado.protocolo}`,
    "",
    "Por favor, preencha o formulário pelo link abaixo (leva 2 a 3 minutos):",
    ultimoCriado.link,
    "",
    `O link é válido até ${formatarData(ultimoCriado.expiraEm)} e pode ser usado uma única vez.`,
    "",
    "As respostas, fotos e testes chegam direto no nosso painel de triagem.",
    "",
    "Obrigado!",
  ].join("\r\n");
  return { destino, assunto, corpo };
}

$("btn-email").addEventListener("click", () => {
  const erro = $("erro-email");
  const ok = $("msg-email");
  erro.textContent = "";
  ok.hidden = true;
  const dados = montarEmail();
  if (!dados) {
    erro.textContent = "Nenhum chamado criado nesta sessão.";
    return;
  }
  const href = `mailto:${encodeURIComponent(dados.destino)}?subject=${encodeURIComponent(dados.assunto)}&body=${encodeURIComponent(dados.corpo)}`;
  try {
    window.location.href = href;
    ok.hidden = false;
  } catch {
    erro.textContent = "Não foi possível abrir o app de e-mail. Use o pré-visualizar e copie o texto.";
  }
});

$("form-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (passoNovo !== 4) {
    mostrarPasso(Math.min(passoNovo + 1, 4), { forcar: true });
    return;
  }
  $("erro-criar").textContent = "";
  const codigo = $("codigoContrato").value.trim();
  if (!codigo) {
    mostrarPasso(1, { forcar: true });
    $("erro-passo-1").textContent = "Informe o código do contrato para criar o chamado.";
    return;
  }
  const btn = $("btn-criar");
  btn.disabled = true;
  const planoTexto = $("planoDownloadMbps").value.trim();
  const dadosEnvio = {
    codigoContrato: $("codigoContrato").value.trim(),
    tecnologia: $("tecnologia").value,
    planoDownloadMbps: planoTexto === "" ? null : Number(planoTexto),
    bairro: $("bairro").value.trim() || null,
    responsavel: $("responsavel-novo").value.trim() || null,
    prioridade: $("prioridade-novo").value,
    tipo: $("novo-tipo").value,
    categoria: $("novo-categoria").value || null,
    subcategoria: $("novo-subcategoria").value || null,
    tags: $("novo-tags").value,
  };
  try {
    const corpo = await lerJson(
      await fetch("/atendimento/api/chamados", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(dadosEnvio),
      }),
    );
    ultimoCriado = {
      link: corpo.link,
      protocolo: corpo.protocolo,
      contrato: corpo.codigoContrato,
      expiraEm: corpo.tokenExpiraEm,
      responsavel: dadosEnvio.responsavel,
    };
    $("linkTexto").value = corpo.link;
    $("link-meta").textContent =
      `Protocolo ${corpo.protocolo} · válido até ${formatarData(corpo.tokenExpiraEm)} (48h).` +
      (corpo.avisoDuplicidade
        ? ` Atenção: já existe chamado ${corpo.avisoDuplicidade.status} deste contrato (${corpo.avisoDuplicidade.protocolo}).`
        : "");
    const preview = montarEmail();
    if (preview) {
      $("email-preview-corpo").textContent =
        `Para: ${preview.destino || "(digitar)"}\nAssunto: ${preview.assunto}\n\n${preview.corpo}`;
    }
    $("link-gerado").hidden = false;
    $("form-novo").hidden = true;
    ultimoCriadoId = corpo.id;
    idsCriadosPorMim.add(corpo.id);
    $("btn-ver-chamado").hidden = false;
    $("btn-criar-outro").hidden = false;
    salvarUltimoUso({
      tecnologia: dadosEnvio.tecnologia,
      prioridade: dadosEnvio.prioridade,
      responsavel: dadosEnvio.responsavel || emailAtual,
    });
    await carregarLista();
  } catch (e) {
    $("erro-criar").textContent = e.message;
  } finally {
    btn.disabled = false;
  }
});

$("btn-copiar").addEventListener("click", async () => {
  const campo = $("linkTexto");
  campo.select();
  try {
    await navigator.clipboard.writeText(campo.value);
    $("btn-copiar").textContent = "Copiado!";
    setTimeout(() => ($("btn-copiar").textContent = "Copiar link"), 2000);
  } catch {
    document.execCommand("copy");
  }
});

$("btn-voltar-lista").addEventListener("click", () => irPara("/chamados"));

$("form-atribuicao").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("atrib-erro").textContent = "";
  $("atrib-ok").textContent = "";
  if (chamadoAtualId === null) return;
  try {
    await lerJson(
      await fetch(`/atendimento/api/chamados/${chamadoAtualId}/atribuir`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          responsavel: $("atrib-responsavel").value.trim() || null,
          prioridade: $("atrib-prioridade").value,
          grupoId: $("atrib-grupo").value ? Number($("atrib-grupo").value) : null,
          tipo: $("atrib-tipo").value,
        categoria: $("atrib-categoria").value || null,
        subcategoria: $("atrib-subcategoria").value || null,
        tags: $("atrib-tags").value,
        }),
      }),
    );
    $("atrib-ok").textContent = "Atribuição atualizada.";
    await carregarLista();
    await abrirDetalhe(chamadoAtualId);
  } catch (e) {
    $("atrib-erro").textContent = e.message;
  }
});

$("form-equipamento").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("eq-erro").textContent = "";
  $("eq-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/equipamentos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identificacao: $("eq-id").value,
          nome: $("eq-nome").value,
          tipo: $("eq-tipo").value,
          endereco: $("eq-endereco").value.trim() || null,
        }),
      }),
    );
    $("eq-ok").textContent = "Equipamento cadastrado.";
    $("form-equipamento").reset();
    if (chamadoAtualId !== null) await abrirDetalhe(chamadoAtualId);
  } catch (e) {
    $("eq-erro").textContent = e.message;
  }
});

async function carregarRegras() {
  const ul = $("lista-regras");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/regras-automacao"));
    ul.innerHTML = "";
    for (const r of dados.regras || []) {
      const li = document.createElement("li");
      li.textContent = `${r.nome} · ${r.evento} → ${r.acao}${r.grupoId ? ` (grupo ${r.grupoId})` : ""}${r.ativo ? "" : " (inativa)"}`;
      ul.appendChild(li);
    }
  } catch {
    // automações são complementares
  }
}

$("form-regra").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("regra-erro").textContent = "";
  $("regra-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/regras-automacao", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nome: $("regra-nome").value,
          evento: $("regra-evento").value,
          acao: $("regra-acao").value,
          grupoId: $("regra-grupo").value ? Number($("regra-grupo").value) : null,
        }),
      }),
    );
    $("regra-ok").textContent = "Regra salva.";
    $("form-regra").reset();
    await carregarRegras();
  } catch (e) {
    $("regra-erro").textContent = e.message;
  }
});

async function carregarTokens() {
  const ul = $("lista-tokens");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/api-tokens"));
    ul.innerHTML = "";
    for (const tk of dados.tokens || []) {
      const li = document.createElement("li");
      const rot = document.createElement("span");
      rot.textContent = `${tk.nome} · ${tk.escopos.join(", ")} · ${tk.ativo ? "ativo" : "revogado"}${tk.ultimoUsoEm ? ` · último uso ${formatarData(tk.ultimoUsoEm)}` : ""} `;
      li.appendChild(rot);
      if (tk.ativo) {
        const btnRev = document.createElement("button");
        btnRev.type = "button";
        btnRev.className = "secundario";
        btnRev.textContent = "Revogar";
        btnRev.addEventListener("click", async () => {
          try {
            await lerJson(await fetch(`/atendimento/api/api-tokens/${tk.id}/revogar`, { method: "POST" }));
            await carregarTokens();
          } catch (e) {
            $("token-erro").textContent = e.message;
          }
        });
        li.appendChild(btnRev);
      }
      ul.appendChild(li);
    }
  } catch {
    // tokens são complementares
  }
}

$("form-token").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("token-erro").textContent = "";
  const escopos = [];
  if ($("token-ler").checked) escopos.push("chamados:ler");
  if ($("token-criar").checked) escopos.push("chamados:criar");
  try {
    const corpo = await lerJson(
      await fetch("/atendimento/api/api-tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nome: $("token-nome").value, escopos }),
      }),
    );
    $("token-gerado-valor").value = corpo.token;
    $("token-gerado-box").hidden = false;
    $("form-token").reset();
    $("token-ler").checked = true;
    $("token-criar").checked = true;
    await carregarTokens();
  } catch (e) {
    $("token-erro").textContent = e.message;
  }
});

$("btn-copiar-token").addEventListener("click", async () => {
  const campo = $("token-gerado-valor");
  campo.select();
  try {
    await navigator.clipboard.writeText(campo.value);
  } catch {
    document.execCommand("copy");
  }
});

$("btn-reabrir").addEventListener("click", async () => {
  $("reabrir-erro").textContent = "";
  if (chamadoAtualId === null) return;
  try {
    await lerJson(
      await fetch(`/atendimento/api/chamados/${chamadoAtualId}/reabrir`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ motivo: $("reabrir-motivo").value }),
      }),
    );
    await abrirDetalhe(chamadoAtualId);
  } catch (e) {
    $("reabrir-erro").textContent = e.message;
  }
});

$("atrib-categoria").addEventListener("change", () => {
  preencherSubcategorias($("atrib-categoria"), $("atrib-subcategoria"));
});
$("novo-categoria").addEventListener("change", () => {
  preencherSubcategorias($("novo-categoria"), $("novo-subcategoria"));
});

$("form-fechamento").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("fech-erro").textContent = "";
  $("fech-ok").textContent = "";
  if (chamadoAtualId === null) return;
  try {
    await lerJson(
      await fetch(`/atendimento/api/chamados/${chamadoAtualId}/fechar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          causaReal: $("fech-causa").value,
          numeroMensagens: Number($("fech-msgs").value),
          resumoAjudou: $("fech-ajudou").value,
          finalizarSemConfirmacao: $("fech-forcar").checked,
          motivoFinalizacao: $("fech-motivo").value,
        }),
      }),
    );
    const corpo = await lerJson(
      await fetch(`/atendimento/api/chamados/${chamadoAtualId}`),
    );
    mostrarDetalhe(corpo.chamado, corpo.submissao, corpo.fotos, corpo.testes, corpo.fechamento, corpo.equipamento, corpo.analiseOperador, corpo.coletas, corpo.equipamentosProvedor, corpo.timeline, corpo.visitas, corpo.artigosVinculados, corpo.problema, corpo.problemasAbertos, corpo.anexos, corpo.grupoNome, corpo.grupos);
    await carregarLista();
  } catch (e) {
    $("fech-erro").textContent = e.message;
  }
});

$("btn-atualizar").addEventListener("click", () => carregarLista());
$("btn-atalho-atualizar").addEventListener("click", () => carregarLista());
$("btn-topo-atualizar").addEventListener("click", () => carregarLista());

// ---- Rotas (hash): cada item do menu lateral é uma tela com endereço próprio ----
const TELAS = {
  visao: { rota: "/", titulo: "Visão geral" },
  chamados: { rota: "/chamados", titulo: "Chamados" },
  novo: { rota: "/novo", titulo: "Novo chamado" },
  usuarios: { rota: "/usuarios", titulo: "Usuários do sistema" },
  grupos: { rota: "/grupos", titulo: "Grupos/filas" },
  categorias: { rota: "/categorias", titulo: "Categorias" },
  kb: { rota: "/kb", titulo: "Base de conhecimento" },
  automacoes: { rota: "/automacoes", titulo: "Automações" },
  tokens: { rota: "/tokens", titulo: "Tokens de API" },
  conta: { rota: "/conta", titulo: "Alterar senha" },
  agenda: { rota: "/agenda", titulo: "Agenda" },
};
const IDS_TELAS = {
  visao: "aba-visao",
  chamados: "aba-chamados",
  novo: "aba-novo",
  usuarios: "aba-usuarios",
  grupos: "aba-grupos",
  categorias: "aba-categorias",
  kb: "aba-kb",
  automacoes: "aba-automacoes",
  tokens: "aba-tokens",
  conta: "aba-conta",
  agenda: "aba-agenda",
};
/** Telas de configuração: só administradores do provedor. */
const TELAS_ADMIN = ["usuarios", "grupos", "categorias", "kb", "automacoes", "tokens"];
let identidadeConhecida = false;
let aposRota = null;

function rotaAtual() {
  return (location.hash || "#/").replace(/^#/, "");
}

function processarRota() {
  const rota = rotaAtual();
  let tela = null;
  let chamadoId = null;
  if (rota.startsWith("/chamado/")) {
    tela = "chamados";
    chamadoId = Number(rota.split("/")[2]);
  } else {
    tela = Object.keys(TELAS).find((nome) => TELAS[nome].rota === rota) || "visao";
  }
  if (tela === "agenda") void carregarAgenda();
  if (TELAS_ADMIN.includes(tela) && identidadeConhecida && papelAtual !== "admin") {
    location.replace("#/");
    return;
  }

  for (const [nome, id] of Object.entries(IDS_TELAS)) {
    $(id).hidden = nome !== tela;
  }
  $("titulo-tela").textContent = TELAS[tela].titulo;
  $("topbar-acoes").hidden = tela !== "visao" && tela !== "chamados";

  const rotaMenu = TELAS[tela].rota;
  document.querySelectorAll("[data-rota]").forEach((botao) => {
    const ativo = botao.dataset.rota === rotaMenu;
    botao.classList.toggle("ativa", ativo);
    if (ativo) botao.setAttribute("aria-current", "page");
    else botao.removeAttribute("aria-current");
  });

  if (tela === "chamados") {
    if (chamadoId) {
      $("area-lista").hidden = true;
      abrirDetalhe(chamadoId);
    } else {
      fecharDetalhe();
    }
  }
  if (tela === "usuarios") carregarUsuarios();
  if (tela === "grupos") void carregarListaGrupos();
  if (tela === "automacoes") { void carregarGrupos(); void carregarRegras(); }
  if (tela === "tokens") void carregarTokens();
  if (tela === "categorias") void carregarCategoriasAdmin();
  if (tela === "kb") void carregarKbAdmin();
  if (tela === "novo" && $("link-gerado").hidden) {
    mostrarPasso(1, { forcar: true });
  }

  fecharDrawer();
  window.scrollTo({ top: 0 });
  if (aposRota) {
    const cb = aposRota;
    aposRota = null;
    cb();
  }
}

function irPara(rota, apos) {
  if (apos) aposRota = apos;
  if (rotaAtual() === rota) processarRota();
  else location.hash = "#" + rota;
}

function abrirChamado(id) {
  irPara(`/chamado/${id}`);
}

function fecharDetalhe() {
  $("secao-detalhe").hidden = true;
  $("area-lista").hidden = false;
  chamadoAtualId = null;
  renderizarLista();
}

// Drawer do menu no celular
function fecharDrawer() {
  $("sidebar").classList.remove("aberta");
  $("app-overlay").hidden = true;
  $("btn-menu").setAttribute("aria-expanded", "false");
}

document.querySelectorAll("[data-rota]").forEach((botao) => {
  botao.addEventListener("click", () => irPara(botao.dataset.rota));
});
document.querySelectorAll("[data-acao-rota]").forEach((botao) => {
  botao.addEventListener("click", () => {
    irPara(botao.dataset.acaoRota, () => {
      if (botao.dataset.acaoRota === "/novo") $("codigoContrato").focus();
    });
  });
});

$("busca-chamado").addEventListener("input", () => {
  paginaAtual = 1;
  renderizarLista();
});
$("filtro-status").addEventListener("change", () => {
  paginaAtual = 1;
  renderizarLista();
});
$("filtro-prazo")?.addEventListener("change", () => {
  paginaAtual = 1;
  renderizarLista();
});
$("filtro-responsavel")?.addEventListener("change", () => {
  paginaAtual = 1;
  renderizarLista();
});
$("filtro-ordenacao")?.addEventListener("change", (evento) => {
  ordenacaoLista = evento.target.value || "criticos";
  paginaAtual = 1;
  void carregarLista();
});
document.querySelectorAll("[data-acao-detalhe]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const alvo = document.getElementById(btn.dataset.acaoDetalhe);
    if (!alvo) return;
    if (alvo.tagName === "DETAILS") alvo.open = true;
    alvo.scrollIntoView({ behavior: "smooth", block: "start" });
    alvo.classList.add("destaque-rolagem");
    setTimeout(() => alvo.classList.remove("destaque-rolagem"), 1800);
  });
});
$("filtro-tec").addEventListener("change", () => {
  paginaAtual = 1;
  renderizarLista();
});
$("btn-pagina-ant").addEventListener("click", () => {
  if (paginaAtual > 1) {
    paginaAtual--;
    renderizarLista();
    $("lista").scrollIntoView({ behavior: "smooth", block: "start" });
  }
});
$("btn-pagina-prox").addEventListener("click", () => {
  paginaAtual++;
  renderizarLista();
  $("lista").scrollIntoView({ behavior: "smooth", block: "start" });
});

// Atalhos: 1/2/3 telas, "/" busca, "R" atualiza (fora de campos)
document.addEventListener("keydown", (evento) => {
  const alvo = evento.target;
  if (alvo.matches("input, select, textarea") || alvo.isContentEditable) return;
  if (evento.key === "1") irPara("/");
  else if (evento.key === "2") irPara("/chamados");
  else if (evento.key === "3") irPara("/novo");
  else if (evento.key === "/") {
    evento.preventDefault();
    irPara("/chamados", () => $("busca-chamado").focus());
  } else if (evento.key.toLowerCase() === "r") {
    carregarLista();
  } else if (evento.key === "Escape") {
    fecharDrawer();
  }
});

window.addEventListener("hashchange", processarRota);

$("btn-ver-chamado").addEventListener("click", () => {
  if (ultimoCriadoId !== null) abrirChamado(ultimoCriadoId);
});
$("btn-criar-outro").addEventListener("click", () => {
  $("link-gerado").hidden = true;
  $("form-novo").hidden = false;
  $("form-novo").reset();
  delete $("tecnologia").dataset.tocado;
  delete $("prioridade-novo").dataset.tocado;
  delete $("responsavel-novo").dataset.tocado;
  delete $("planoDownloadMbps").dataset.tocado;
  delete $("bairro").dataset.tocado;
  ultimoCriado = null;
  ultimoCriadoId = null;
  $("contrato-dica").textContent = "";
  aplicarUltimoUso();
  mostrarPasso(1, { forcar: true });
});

// ---- Inteligência operacional (agregado no servidor) ----
function pctTexto(valor) {
  return valor === null || valor === undefined ? "—" : `${valor}%`;
}

function preencherAnalytics(d) {
  // KPIs do topo vêm do servidor (todos os chamados do tenant), não da
  // lista buscada no cliente (limitada aos 200 mais recentes).
  if (typeof d.total === "number" && d.porStatus) {
    const ps = d.porStatus;
    const aguardando = ps.aguardando || 0;
    const expirado = ps.expirado || 0;
    const enviado = ps.enviado || 0;
    const fechado = ps.fechado || 0;
    $("met-total").textContent = String(d.total);
    $("met-abertos").textContent = String(
      aguardando + expirado + enviado + (ps.pendente_cliente || 0) + (ps.resolvido || 0),
    );
    $("met-realizados").textContent = String(fechado);
    $("met-aguardando").textContent = String(aguardando);
    $("met-expirado").textContent = String(expirado);
    $("met-enviado").textContent = String(enviado);
    $("met-abertos-sub").textContent = `${aguardando} aguardando · ${enviado + (ps.resolvido || 0)} para fechar`;
    $("met-taxa").textContent =
      d.total === 0 ? "—" : `${Math.round(((enviado + fechado) / d.total) * 100)}%`;
    const badgeAba2 = $("aba-badge-chamados");
    if (badgeAba2) {
      badgeAba2.hidden = enviado + (ps.resolvido || 0) === 0;
      badgeAba2.textContent = String(enviado + (ps.resolvido || 0));
    }
    const fibraT = d.porTecnologia && d.porTecnologia.fibra ? d.porTecnologia.fibra.total : 0;
    const radioT = d.porTecnologia && d.porTecnologia.radio ? d.porTecnologia.radio.total : 0;
    if (d.total > 0 && fibraT + radioT > 0) {
      const circunferencia = 2 * Math.PI * 52;
      const fracaoFibra = fibraT / d.total;
      const fracaoRadio = radioT / d.total;
      $("donut-fibra").setAttribute("stroke-dasharray", `${fracaoFibra * circunferencia} ${circunferencia}`);
      $("donut-radio").setAttribute("stroke-dasharray", `${fracaoRadio * circunferencia} ${circunferencia}`);
      $("donut-radio").setAttribute("stroke-dashoffset", String(-fracaoFibra * circunferencia));
      $("dist-fibra").textContent = `Fibra: ${fibraT}`;
      $("dist-radio").textContent = `Rádio: ${radioT}`;
      $("dist-fibra-pct").textContent = `${Math.round(fracaoFibra * 100)}%`;
      $("dist-radio-pct").textContent = `${Math.round(fracaoRadio * 100)}%`;
    }
  }
  const sub = d.chamadosComSubmissao || 0;
  const incN = (d.diagnostico && d.diagnostico["INC-01"]) || 0;
  $("an-inc").textContent = sub ? `${Math.round((incN / sub) * 100)}% (${incN}/${sub})` : "—";
  $("an-acuracia").textContent = pctTexto(d.acuracia && d.acuracia.semInc01 ? d.acuracia.semInc01.pct : null);
  $("an-acuracia-geral").textContent = pctTexto(d.acuracia && d.acuracia.geral ? d.acuracia.geral.pct : null);
  $("an-cabo").textContent = pctTexto(d.evidencia ? d.evidencia.comTesteCaboPct : null);
  $("an-foto").textContent = pctTexto(d.evidencia ? d.evidencia.comFotoPct : null);
  $("an-reinc").textContent = `${d.reincidencia ? d.reincidencia.contratosRepetidos : 0}`;
  const horas = (v) => (v === null || v === undefined ? "—" : `${v} h`);
  const ajudouSim = d.mensagens && d.mensagens.porResumoAjudou && d.mensagens.porResumoAjudou.sim
    ? d.mensagens.porResumoAjudou.sim.total : 0;
  const ajudouPct = d.mensagens && d.mensagens.fechados
    ? `${Math.round((ajudouSim / d.mensagens.fechados) * 100)}%` : "—";
  $("an-tempos").textContent =
    `Tempo médio até o cliente enviar: ${horas(d.temposHoras ? d.temposHoras.linkAteEnvio : null)}` +
    ` · envio→fechamento: ${horas(d.temposHoras ? d.temposHoras.envioAteFechamento : null)}` +
    ` · mensagens por chamado fechado: ${d.mensagens && d.mensagens.media !== null ? d.mensagens.media : "—"}` +
    ` · resumo ajudou (sim): ${ajudouPct}` +
    ` · em atraso de SLA: ${d.sla ? d.sla.atrasados : "—"}`;
  $("an-bairros").textContent = d.bairros && d.bairros.length
    ? `Bairros com mais chamados: ${d.bairros.map((b) => `${b.bairro} (${b.total})`).join(" · ")}`
    : "Sem bairro informado nos chamados.";
}

async function carregarAnalytics() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/analytics"));
    preencherAnalytics(dados);
  } catch (e) { /* o painel segue com os indicadores básicos da lista */ }
}

// ---- Alerta de novo chamado: banner + som + atualização automática ----
const TITULO_COM_ALERTA = "• Novo chamado — Atendimento";
const tituloOriginal = document.title;

function somEstaLigado() {
  try {
    return localStorage.getItem("netlens-som") !== "desligado";
  } catch (e) {
    return true;
  }
}

let contextoAudio = null;
function garantirAudio() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!contextoAudio) {
    try {
      contextoAudio = new AudioCtor();
    } catch (e) {
      return null;
    }
  }
  if (contextoAudio.state === "suspended") contextoAudio.resume().catch(() => {});
  return contextoAudio;
}
// O navegador só libera som após um gesto do usuário: destravar já no 1º toque/tecla.
document.addEventListener("pointerdown", () => garantirAudio(), { passive: true });
document.addEventListener("keydown", () => garantirAudio());

function tocarSomNovoChamado() {
  if (!somEstaLigado()) return;
  const ctx = garantirAudio();
  if (!ctx || ctx.state !== "running") return;
  try {
    const inicio = ctx.currentTime;
    [[880, 0], [1318.5, 0.14]].forEach(([frequencia, atraso]) => {
      const oscilador = ctx.createOscillator();
      const ganho = ctx.createGain();
      oscilador.type = "sine";
      oscilador.frequency.value = frequencia;
      ganho.gain.setValueAtTime(0.0001, inicio + atraso);
      ganho.gain.exponentialRampToValueAtTime(0.12, inicio + atraso + 0.02);
      ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + atraso + 0.2);
      oscilador.connect(ganho).connect(ctx.destination);
      oscilador.start(inicio + atraso);
      oscilador.stop(inicio + atraso + 0.22);
    });
  } catch (e) { /* sem som: o banner continua valendo */ }
}

function esconderAlertaNovidade() {
  $("alerta-novo").hidden = true;
  document.title = tituloOriginal;
  if (alertaTimer) {
    clearTimeout(alertaTimer);
    alertaTimer = null;
  }
}

function mostrarAlertaNovidade(eventos) {
  const enviados = eventos.filter((e) => e.tipo === "enviado");
  const texto = $("alerta-novo-texto");
  if (enviados.length) {
    const c = enviados[enviados.length - 1].chamado;
    texto.textContent = enviados.length > 1
      ? `${enviados.length} novos chamados enviados pelos clientes`
      : `Novo envio do cliente — ${c.protocolo} (contrato ${c.codigoContrato})`;
  } else {
    const c = eventos[eventos.length - 1].chamado;
    texto.textContent = eventos.length > 1
      ? `${eventos.length} novos chamados criados`
      : `Novo chamado criado — ${c.protocolo} (contrato ${c.codigoContrato})`;
  }
  alertaUltimoChamadoId = eventos[eventos.length - 1].chamado.id;
  $("alerta-novo").hidden = false;
  document.title = TITULO_COM_ALERTA;
  tocarSomNovoChamado();
  if (alertaTimer) clearTimeout(alertaTimer);
  alertaTimer = setTimeout(esconderAlertaNovidade, 30000);
}

$("btn-alerta-fechar").addEventListener("click", esconderAlertaNovidade);
$("btn-alerta-ver").addEventListener("click", () => {
  esconderAlertaNovidade();
  if (alertaUltimoChamadoId !== null) abrirChamado(alertaUltimoChamadoId);
  else irPara("/chamados");
});

// Botão liga/desliga do som (persistido, como o tema)
(function configurarSom() {
  const botao = $("btn-som");
  if (!botao) return;
  const refletir = () => {
    const ligado = somEstaLigado();
    botao.setAttribute("aria-pressed", String(ligado));
    botao.classList.toggle("ligado", ligado);
  };
  botao.addEventListener("click", () => {
    const ligado = !somEstaLigado();
    try {
      localStorage.setItem("netlens-som", ligado ? "ligado" : "desligado");
    } catch (e) { /* vale só nesta visita */ }
    refletir();
    if (ligado) tocarSomNovoChamado();
  });
  refletir();
})();

// Atualização automática: busca novidades mesmo sem clicar em Atualizar.
setInterval(() => carregarLista(true), INTERVALO_ATUALIZACAO_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) carregarLista(true);
});

// ---- Usuário atual, menu de configurações (engrenagem) e usuários ----
let papelAtual = "atendente";

let gruposCache = [];

async function carregarGrupos() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/grupos"));
    gruposCache = dados.grupos || [];
  } catch {
    gruposCache = [];
  }
  for (const idSelect of ["atrib-grupo", "usuario-grupo-novo", "regra-grupo", "lote-grupo"]) {
    const sel = $(idSelect);
    if (!sel) continue;
    const atual = sel.value;
    sel.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent =
      idSelect === "regra-grupo"
        ? "Sem grupo destino"
        : idSelect === "lote-grupo"
          ? "Grupo (nenhum)"
          : "Sem grupo";
    sel.appendChild(opt0);
    for (const g of gruposCache) {
      const opt = document.createElement("option");
      opt.value = String(g.id);
      opt.textContent = g.nome;
      sel.appendChild(opt);
    }
    sel.value = atual;
  }
}

// Mensagens de validação nativas do navegador em pt-BR (o navegador pode
// estar em inglês; o app é pt-BR).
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

// ---- categorias e base de conhecimento (configuração do admin) ----
async function carregarCategoriasAdmin() {
  const ul = $("lista-categorias-admin");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/categorias"));
    ul.innerHTML = "";
    for (const c of dados.categorias || []) {
      const li = document.createElement("li");
      li.textContent = c.subcategoria ? `${c.categoria} › ${c.subcategoria}` : c.categoria;
      ul.appendChild(li);
    }
    if (!ul.children.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhuma categoria cadastrada.";
      ul.appendChild(li);
    }
  } catch {
    // tela complementar
  }
}

$("form-categoria-admin").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("categoria-admin-erro").textContent = "";
  $("categoria-admin-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/categorias", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          categoria: $("categoria-admin-nome").value,
          subcategoria: $("categoria-admin-sub").value,
        }),
      }),
    );
    $("categoria-admin-ok").textContent = "Categoria cadastrada.";
    $("form-categoria-admin").reset();
    await carregarCategoriasAdmin();
  } catch (e) {
    $("categoria-admin-erro").textContent = e.message;
  }
});

async function carregarKbAdmin() {
  const ul = $("lista-kb-admin");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/kb"));
    ul.innerHTML = "";
    for (const a of dados.artigos || []) {
      const li = document.createElement("li");
      li.textContent = `${a.titulo}${a.tags ? ` · ${a.tags}` : ""}`;
      ul.appendChild(li);
    }
    if (!ul.children.length) {
      const li = document.createElement("li");
      li.textContent = "Nenhum artigo na base ainda.";
      ul.appendChild(li);
    }
  } catch {
    // tela complementar
  }
}

$("form-kb-admin").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("kb-admin-erro").textContent = "";
  $("kb-admin-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/kb", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          titulo: $("kb-admin-titulo").value,
          conteudo: $("kb-admin-conteudo").value,
          tags: $("kb-admin-tags").value,
        }),
      }),
    );
    $("kb-admin-ok").textContent = "Artigo salvo na base de conhecimento.";
    $("form-kb-admin").reset();
    await carregarKbAdmin();
  } catch (e) {
    $("kb-admin-erro").textContent = e.message;
  }
});

void carregarCategorias();
void carregarAgenda();
void carregarGrupos();
void carregarListaGrupos();
void carregarRegras();
void carregarTokens();

async function carregarUsuarioAtual() {
  try {
    const corpo = await lerJson(await fetch("/api/auth/eu"));
    const u = corpo.usuario;
    papelAtual = u.papel;
    identidadeConhecida = true;
    emailAtual = u.email || "";
    $("usuario-nome").textContent = u.nome || u.email;
    const ini = $("usuario-iniciais");
    if (ini) ini.textContent = iniciais(u.nome || u.email);
    const papelEl = $("usuario-papel");
    if (papelEl) papelEl.textContent = u.papel === "admin" ? "Administrador" : "Atendente";
    $("usuario-atual").hidden = false;
    $("bloco-admin").hidden = u.papel !== "admin";
    if (rotaAtual().startsWith("/usuarios") && u.papel !== "admin") irPara("/");
    aplicarUltimoUso();
  } catch (e) {
    window.location.href = "/login";
  }
}

// Drawer do menu (celular) e ações do rodapé da lateral
(function configurarMenuLateral() {
  $("btn-menu").addEventListener("click", () => {
    const aberta = !$("sidebar").classList.contains("aberta");
    $("sidebar").classList.toggle("aberta", aberta);
    $("app-overlay").hidden = !aberta;
    $("btn-menu").setAttribute("aria-expanded", String(aberta));
  });
  $("app-overlay").addEventListener("click", fecharDrawer);
  $("btn-sidebar-fechar").addEventListener("click", fecharDrawer);
  $("menu-sair").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch (e) { /* limpa cookie localmente de qualquer forma */ }
    window.location.href = "/login";
  });
})();

async function atualizarUsuario(id, dados) {
  $("usuario-erro").textContent = "";
  $("usuario-ok").textContent = "";
  try {
    await lerJson(
      await fetch(`/atendimento/api/usuarios/${id}/atualizar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(dados),
      }),
    );
    await carregarUsuarios();
  } catch (e) {
    $("usuario-erro").textContent = e.message;
  }
}

let usuariosCache = [];

function iniciais(nome) {
  return nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte[0]?.toUpperCase() || "")
    .join("") || "?";
}

function fecharPainelUsuario(li) {
  const painel = li.querySelector(".usuario-painel:not([hidden])");
  if (painel) painel.hidden = true;
}

function criarPainelUsuario(classe, montar) {
  const painel = document.createElement("div");
  painel.className = `usuario-painel ${classe}`;
  painel.hidden = true;
  montar(painel);
  return painel;
}

function renderizarUsuarios() {
  const lista = $("lista-usuarios");
  const busca = $("busca-usuario").value.trim().toLowerCase();
  const filtrados = usuariosCache.filter(
    (u) =>
      !busca ||
      u.nome.toLowerCase().includes(busca) ||
      u.email.toLowerCase().includes(busca),
  );
  $("usuarios-contagem").textContent =
    `${filtrados.length} de ${usuariosCache.length} usuário(s)` +
    (busca ? " (filtro ativo)" : "");
  lista.innerHTML = "";
  if (!filtrados.length) {
    const li = document.createElement("li");
    li.className = "chamado-meta";
    li.textContent = usuariosCache.length
      ? "Nenhum usuário com essa busca."
      : "Nenhum usuário cadastrado ainda. Use “+ Novo usuário” para o primeiro.";
    lista.appendChild(li);
    return;
  }
  for (const u of filtrados) {
    const li = document.createElement("li");
    li.className = "usuario-item";

    const avatar = document.createElement("span");
    avatar.className = "usuario-avatar";
    avatar.textContent = iniciais(u.nome);
    avatar.setAttribute("aria-hidden", "true");

    const identidade = document.createElement("span");
    identidade.className = "usuario-identidade";
    const nomeEl = document.createElement("strong");
    nomeEl.textContent = u.nome;
    const emailEl = document.createElement("span");
    emailEl.className = "chamado-meta";
    emailEl.textContent = u.email;
    identidade.append(nomeEl, emailEl);

    // Papel: select direto na linha
    const papelCampo = document.createElement("label");
    papelCampo.className = "usuario-papel-campo";
    papelCampo.textContent = "Papel";
    const papelSelect = document.createElement("select");
    papelSelect.className = "usuario-papel-select";
    for (const [valor, rotulo] of [["atendente", "Atendente"], ["admin", "Administrador"]]) {
      const opt = document.createElement("option");
      opt.value = valor;
      opt.textContent = rotulo;
      opt.selected = u.papel === valor;
      papelSelect.appendChild(opt);
    }
    papelSelect.addEventListener("change", () =>
      atualizarUsuario(u.id, { papel: papelSelect.value }),
    );
    papelCampo.appendChild(papelSelect);

    // Status: switch liga/desliga (com confirmação ao desativar)
    const switchBtn = document.createElement("button");
    switchBtn.type = "button";
    switchBtn.className = `usuario-switch ${u.ativo ? "ligado" : ""}`;
    switchBtn.setAttribute("role", "switch");
    switchBtn.setAttribute("aria-checked", String(u.ativo));
    switchBtn.setAttribute("aria-label", `${u.ativo ? "Desativar" : "Ativar"} ${u.nome}`);
    const switchTrilho = document.createElement("span");
    switchTrilho.className = "switch";
    switchTrilho.setAttribute("aria-hidden", "true");
    const switchTexto = document.createElement("span");
    switchTexto.className = "usuario-switch-texto";
    switchTexto.textContent = u.ativo ? "Ativo" : "Inativo";
    switchBtn.append(switchTrilho, switchTexto);
    switchBtn.addEventListener("click", () => {
      if (u.ativo && !window.confirm(`Desativar ${u.nome}? As sessões dele serão encerradas.`)) {
        return;
      }
      atualizarUsuario(u.id, { ativo: !u.ativo });
    });

    const acoes = document.createElement("span");
    acoes.className = "acoes";
    const btnEditar = document.createElement("button");
    btnEditar.type = "button";
    btnEditar.className = "secundario";
    btnEditar.textContent = "Editar";
    const btnSenha = document.createElement("button");
    btnSenha.type = "button";
    btnSenha.className = "secundario";
    btnSenha.textContent = "Redefinir senha";
    acoes.append(btnEditar, btnSenha);

    // Painel de edição (nome/e-mail)
    const painelEdicao = criarPainelUsuario("painel-edicao", (painel) => {
      const campoNome = document.createElement("input");
      campoNome.type = "text";
      campoNome.value = u.nome;
      campoNome.maxLength = 80;
      campoNome.setAttribute("aria-label", `Nome de ${u.nome}`);
      const campoEmail = document.createElement("input");
      campoEmail.type = "email";
      campoEmail.value = u.email;
      campoEmail.maxLength = 120;
      campoEmail.setAttribute("aria-label", `E-mail de ${u.nome}`);
      const salvar = document.createElement("button");
      salvar.type = "button";
      salvar.className = "botao-gradiente";
      salvar.textContent = "Salvar";
      salvar.addEventListener("click", () => {
        const nome = campoNome.value.trim();
        const email = campoEmail.value.trim();
        if (!nome) {
          $("usuario-erro").textContent = "Informe o nome.";
          return;
        }
        atualizarUsuario(u.id, { nome, email });
      });
      const cancelar = document.createElement("button");
      cancelar.type = "button";
      cancelar.className = "secundario";
      cancelar.textContent = "Cancelar";
      cancelar.addEventListener("click", () => (painel.hidden = true));
      painel.append(campoNome, campoEmail, salvar, cancelar);
    });

    // Painel de redefinição de senha
    const painelSenha = criarPainelUsuario("painel-senha", (painel) => {
      const campoSenha = document.createElement("input");
      campoSenha.type = "password";
      campoSenha.minLength = 8;
      campoSenha.placeholder = "Nova senha (mín. 8)";
      campoSenha.setAttribute("aria-label", `Nova senha para ${u.email}`);
      const olho = document.createElement("button");
      olho.type = "button";
      olho.className = "senha-olho senha-olho-dinamico";
      olho.setAttribute("aria-label", "Mostrar senha");
      olho.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      olho.addEventListener("click", () => {
        const mostrar = campoSenha.type === "password";
        campoSenha.type = mostrar ? "text" : "password";
        olho.setAttribute("aria-pressed", String(mostrar));
      });
      const wrap = document.createElement("span");
      wrap.className = "senha-campo";
      wrap.append(campoSenha, olho);
      const salvar = document.createElement("button");
      salvar.type = "button";
      salvar.className = "botao-gradiente";
      salvar.textContent = "Salvar senha";
      salvar.addEventListener("click", () => {
        if (campoSenha.value.length < 8) {
          $("usuario-erro").textContent = "A nova senha precisa de ao menos 8 caracteres.";
          return;
        }
        atualizarUsuario(u.id, { senha: campoSenha.value });
      });
      const cancelar = document.createElement("button");
      cancelar.type = "button";
      cancelar.className = "secundario";
      cancelar.textContent = "Cancelar";
      cancelar.addEventListener("click", () => (painel.hidden = true));
      painel.append(wrap, salvar, cancelar);
    });

    btnEditar.addEventListener("click", () => {
      const aberto = painelEdicao.hidden;
      fecharPainelUsuario(li);
      painelEdicao.hidden = !aberto;
      if (aberto) painelEdicao.querySelector("input").focus();
    });
    btnSenha.addEventListener("click", () => {
      const aberto = painelSenha.hidden;
      fecharPainelUsuario(li);
      painelSenha.hidden = !aberto;
      if (aberto) painelSenha.querySelector("input").focus();
    });

    const funcaoRotulos = {
      tecnico: "Técnico de campo",
      financeiro: "Financeiro",
      visualizador: "Visualizador",
    };
    if (u.funcao) {
      const funcaoEl = document.createElement("span");
      funcaoEl.className = "chamado-meta";
      const grupoDaLista = (gruposCache || []).find((g) => g.id === u.grupoId);
      funcaoEl.textContent = `${funcaoRotulos[u.funcao] || u.funcao}${grupoDaLista ? ` · ${grupoDaLista.nome}` : ""}`;
      identidade.appendChild(funcaoEl);
    }
    const funcaoCampo = document.createElement("label");
    funcaoCampo.className = "usuario-papel-campo";
    funcaoCampo.textContent = "Função";
    const funcaoSelect = document.createElement("select");
    funcaoSelect.className = "usuario-papel-select";
    for (const [valor, rotulo] of [
      ["", "Atendente"],
      ["tecnico", "Técnico de campo"],
      ["financeiro", "Financeiro"],
      ["visualizador", "Visualizador"],
    ]) {
      const opt = document.createElement("option");
      opt.value = valor;
      opt.textContent = rotulo;
      opt.selected = (u.funcao || "") === valor;
      funcaoSelect.appendChild(opt);
    }
    funcaoSelect.addEventListener("change", () =>
      atualizarUsuario(u.id, { funcao: funcaoSelect.value }),
    );
    funcaoCampo.appendChild(funcaoSelect);

    const grupoCampo = document.createElement("label");
    grupoCampo.className = "usuario-papel-campo";
    grupoCampo.textContent = "Grupo";
    const grupoSelect = document.createElement("select");
    grupoSelect.className = "usuario-papel-select";
    const optSemGrupo = document.createElement("option");
    optSemGrupo.value = "";
    optSemGrupo.textContent = "Sem grupo";
    grupoSelect.appendChild(optSemGrupo);
    for (const g of gruposCache || []) {
      const opt = document.createElement("option");
      opt.value = String(g.id);
      opt.textContent = g.nome;
      opt.selected = u.grupoId === g.id;
      grupoSelect.appendChild(opt);
    }
    grupoSelect.addEventListener("change", () =>
      atualizarUsuario(u.id, { grupoId: grupoSelect.value ? Number(grupoSelect.value) : null }),
    );
    grupoCampo.appendChild(grupoSelect);

    li.append(avatar, identidade, papelCampo, funcaoCampo, grupoCampo, switchBtn, acoes, painelEdicao, painelSenha);
    lista.appendChild(li);
  }
}

async function carregarUsuarios() {
  try {
    const corpo = await lerJson(await fetch("/atendimento/api/usuarios"));
    usuariosCache = corpo.usuarios;
    renderizarUsuarios();
  } catch (e) {
    $("usuario-erro").textContent = e.message;
  }
}

$("busca-usuario").addEventListener("input", renderizarUsuarios);

// Formulário de novo usuário (abre/fecha pelo botão do cabeçalho)
function definirFormUsuarioAberto(aberto) {
  $("cartao-form-usuario").hidden = !aberto;
  $("usuarios-layout").classList.toggle("form-fechado", !aberto);
  $("btn-novo-usuario").setAttribute("aria-expanded", String(aberto));
  if (aberto) $("usuario-nome-novo").focus();
}
$("btn-novo-usuario").addEventListener("click", () =>
  definirFormUsuarioAberto($("cartao-form-usuario").hidden),
);
async function carregarListaGrupos() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/grupos"));
    const ul = $("lista-grupos");
    if (!ul) return;
    ul.innerHTML = "";
    for (const g of dados.grupos || []) {
      const li = document.createElement("li");
      li.textContent = g.nome;
      ul.appendChild(li);
    }
  } catch {
    // grupos são complementares à lista de usuários
  }
}

$("form-grupo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("grupo-erro").textContent = "";
  $("grupo-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/grupos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nome: $("grupo-nome-novo").value }),
      }),
    );
    $("grupo-ok").textContent = "Grupo cadastrado.";
    $("form-grupo").reset();
    await carregarGrupos();
    await carregarListaGrupos();
  } catch (e) {
    $("grupo-erro").textContent = e.message;
  }
});

$("btn-cancelar-usuario").addEventListener("click", () => {
  $("form-usuario").reset();
  definirFormUsuarioAberto(false);
});

$("form-usuario").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("usuario-erro").textContent = "";
  $("usuario-ok").textContent = "";
  try {
    await lerJson(
      await fetch("/atendimento/api/usuarios", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nome: $("usuario-nome-novo").value.trim(),
          email: $("usuario-email-novo").value.trim(),
          senha: $("usuario-senha-nova").value,
          papel: $("usuario-papel-novo").value,
          funcao: $("usuario-funcao-novo").value,
          grupoId: $("usuario-grupo-novo").value ? Number($("usuario-grupo-novo").value) : null,
        }),
      }),
    );
    $("usuario-ok").textContent = "Usuário cadastrado.";
    $("form-usuario").reset();
    definirFormUsuarioAberto(false);
    await carregarUsuarios();
  } catch (e) {
    $("usuario-erro").textContent = e.message;
  }
});

carregarUsuarioAtual();

// Tela "Alterar senha" (Conta)
$("form-trocar-senha").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("conta-erro").textContent = "";
  $("conta-ok").textContent = "";
  if ($("conta-senha-nova").value !== $("conta-senha-confirmar").value) {
    $("conta-erro").textContent = "A confirmação não confere com a nova senha.";
    $("conta-senha-confirmar").focus();
    return;
  }
  try {
    await lerJson(
      await fetch("/api/auth/trocar-senha", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          senhaAtual: $("conta-senha-atual").value,
          novaSenha: $("conta-senha-nova").value,
        }),
      }),
    );
    $("conta-ok").textContent = "Senha alterada. As outras sessões foram encerradas.";
    $("form-trocar-senha").reset();
  } catch (e) {
    $("conta-erro").textContent = e.message;
  }
});

// Tema escuro/claro (mesma chave do fluxo do cliente)
(function configurarTema() {
  const botao = $("btn-tema");
  if (!botao) return;
  const efetivoEscuro = () =>
    document.documentElement.dataset.tema === "escuro" ||
    (document.documentElement.dataset.tema !== "claro" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const refletir = () => {
    const escuro = efetivoEscuro();
    botao.setAttribute("aria-pressed", String(escuro));
    botao.classList.toggle("ligado", escuro);
  };
  botao.addEventListener("click", () => {
    const escuro = !efetivoEscuro();
    document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
    try {
      localStorage.setItem("netlens-tema", escuro ? "escuro" : "claro");
    } catch (e) { /* sem localStorage: vale só nesta visita */ }
    refletir();
  });
  refletir();
})();

// Primeira tela: a rota da URL (ou a raiz)
carregarLista();
processarRota();
