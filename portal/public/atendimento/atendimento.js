const $ = (id) => document.getElementById(id);

let chamadoAtualId = null;
let todosChamados = [];
let ultimoCriadoId = null;
let paginaAtual = 1;
const POR_PAGINA = 10;

function textoTecnologia(t) {
  return t === "radio" ? "Rádio" : "Fibra";
}

function formatarData(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

/** Status exibido: link aguardando vencido conta como "expirado". */
function statusEfetivo(c) {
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

function mostrarDetalhe(chamado, submissao, fotos, testes, fechamento) {
  chamadoAtualId = chamado.id;
  $("fech-erro").textContent = "";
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
  const secao = $("secao-detalhe");
  const div = $("detalhe");
  div.innerHTML = "";
  const dl = document.createElement("dl");
  dl.className = "detalhes";
  const itens = [
    ["Protocolo", chamado.protocolo],
    ["Contrato", chamado.codigoContrato],
    ["Tecnologia", textoTecnologia(chamado.tecnologia)],
    ["Plano (download)", chamado.planoDownloadMbps ? `${chamado.planoDownloadMbps} Mbps` : "não informado"],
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
    const dt = document.createElement("dt");
    dt.textContent = termo;
    const dd = document.createElement("dd");
    dd.textContent = valor;
    dl.append(dt, dd);
  }
  const efetivo = statusEfetivo(chamado);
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
  div.append(chips, dl);

  if (testes && testes.length) {
    const tituloTestes = document.createElement("h3");
    tituloTestes.textContent = "Testes de velocidade";
    div.appendChild(tituloTestes);
    for (const t of testes) {
      const p = document.createElement("p");
      p.textContent =
        `${ROTULOS_TESTE[t.tipo] || t.tipo}: ` +
        `download ${formatarNumero(t.downloadMbps)} Mbps, ` +
        `upload ${formatarNumero(t.uploadMbps)} Mbps, ` +
        `latência ${formatarNumero(t.latenciaMs)} ms, ` +
        `jitter ${formatarNumero(t.jitterMs)} ms` +
        (t.foraRede ? " — fora da rede do provedor" : "") +
        (t.asnOrigem ? ` (ASN ${t.asnOrigem})` : "");
      div.appendChild(p);
    }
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
  }

  if (!submissao) {
    const aviso = document.createElement("p");
    aviso.textContent = "O cliente ainda não enviou as respostas.";
    div.appendChild(aviso);
  } else if (fotos && fotos.length) {
    const titulo = document.createElement("h3");
    titulo.textContent = "Fotos enviadas";
    div.appendChild(titulo);
    for (const foto of fotos) {
      const rotulo = document.createElement("p");
      rotulo.textContent = `${foto.tipo === "onu" ? "ONU" : "Roteador"} — ${Math.round(foto.tamanhoBytes / 1024)} KB`;
      const img = document.createElement("img");
      img.className = "foto-miniatura";
      img.alt = `Foto do ${foto.tipo === "onu" ? "equipamento ONU" : "roteador"}`;
      img.src = `/atendimento/api/chamados/${chamado.id}/fotos/${foto.id}`;
      div.append(rotulo, img);
    }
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
    mostrarDetalhe(corpo.chamado, corpo.submissao, corpo.fotos, corpo.testes, corpo.fechamento);
    renderizarLista();
  } catch (e) {
    $("erro-lista").textContent = e.message;
  }
}

function renderizarLista() {
  const lista = $("lista");
  const busca = $("busca-chamado").value.trim().toLowerCase();
  const filtroStatus = $("filtro-status").value;
  const filtroTec = $("filtro-tec").value;
  const filtrados = todosChamados.filter((c) => {
    const casaBusca =
      !busca ||
      c.protocolo.toLowerCase().includes(busca) ||
      String(c.codigoContrato).toLowerCase().includes(busca);
    const casaStatus = filtroStatus === "todos" || statusEfetivo(c) === filtroStatus;
    const casaTec = filtroTec === "todas" || c.tecnologia === filtroTec;
    return casaBusca && casaStatus && casaTec;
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

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  if (paginaAtual > totalPaginas) paginaAtual = totalPaginas;
  const inicioPagina = (paginaAtual - 1) * POR_PAGINA;
  const paginaItens = filtrados.slice(inicioPagina, inicioPagina + POR_PAGINA);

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
    titulo.textContent = c.protocolo;

    const meta = document.createElement("span");
    meta.className = "chamado-meta card-meta";
    meta.textContent =
      `contrato ${c.codigoContrato} · ${textoTecnologia(c.tecnologia)}` +
      (c.planoDownloadMbps ? ` · ${c.planoDownloadMbps} Mbps` : "");

    const badge = document.createElement("span");
    badge.className = `badge badge-${efetivo}`;
    badge.textContent = rotuloStatus(efetivo);

    const tempo = document.createElement("span");
    tempo.className = "chamado-meta card-tempo";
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
    btn.addEventListener("click", () => abrirDetalhe(c.id));
    acoes.appendChild(btn);

    li.append(ponto, titulo, meta, badge, tempo, acoes);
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
    if (c.tecnologia === "radio") radio++;
    else fibra++;
    if (mesmoDia(new Date(c.criadoEm), hoje)) criadosHoje++;
    if (c.status === "fechado") {
      const fechadoEm = new Date(c.atualizadoEm).getTime();
      if (mesmoDia(new Date(c.atualizadoEm), hoje)) realizadosHoje++;
      if (fechadoEm >= corte7d) realizados7d++;
    }
  }

  const abertos = aguardando + expirado + enviado;
  animarNumero($("met-abertos"), abertos);
  animarNumero($("met-realizados"), fechado);
  animarNumero($("met-aguardando"), aguardando);
  animarNumero($("met-expirado"), expirado);
  animarNumero($("met-total"), total);
  animarNumero($("met-hoje"), criadosHoje);
  animarNumero($("met-enviado"), enviado);
  $("met-abertos-sub").textContent = `${aguardando} aguardando · ${enviado} para fechar`;
  $("met-realizados-sub").textContent = `hoje ${realizadosHoje} · últimos 7 dias ${realizados7d}`;
  $("met-taxa").textContent =
    total === 0 ? "—" : `${Math.round(((enviado + fechado) / total) * 100)}%`;
  const pill = $("painel-pill-total");
  if (pill) pill.textContent = `${total} ${total === 1 ? "chamado" : "chamados"}`;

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
    btn.append(texto, badge);
    btn.addEventListener("click", () => {
      mostrarAba("chamados");
      abrirDetalhe(c.id);
    });
    li.appendChild(btn);
    ulAtencao.appendChild(li);
  }
}

async function carregarLista() {
  $("erro-lista").textContent = "";
  try {
    const { chamados } = await lerJson(await fetch("/atendimento/api/chamados"));
    todosChamados = chamados;
    renderizarDashboard();
    renderizarLista();
  } catch (e) {
    $("erro-lista").textContent = e.message;
  }
}

$("form-novo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("erro-criar").textContent = "";
  const btn = $("btn-criar");
  btn.disabled = true;
  const planoTexto = $("planoDownloadMbps").value.trim();
  try {
    const corpo = await lerJson(
      await fetch("/atendimento/api/chamados", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          codigoContrato: $("codigoContrato").value.trim(),
          tecnologia: $("tecnologia").value,
          planoDownloadMbps: planoTexto === "" ? null : Number(planoTexto),
        }),
      }),
    );
    $("linkTexto").value = corpo.link;
    $("link-meta").textContent =
      `Protocolo ${corpo.protocolo} · válido até ${formatarData(corpo.tokenExpiraEm)} (48h).`;
    $("link-gerado").hidden = false;
    ultimoCriadoId = corpo.id;
    $("btn-ver-chamado").hidden = false;
    $("btn-criar-outro").hidden = false;
    $("form-novo").reset();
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
    setTimeout(() => ($("btn-copiar").textContent = "Copiar"), 2000);
  } catch {
    document.execCommand("copy");
  }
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
        }),
      }),
    );
    const corpo = await lerJson(
      await fetch(`/atendimento/api/chamados/${chamadoAtualId}`),
    );
    mostrarDetalhe(corpo.chamado, corpo.submissao, corpo.fotos, corpo.testes, corpo.fechamento);
    await carregarLista();
  } catch (e) {
    $("fech-erro").textContent = e.message;
  }
});

$("btn-atualizar").addEventListener("click", carregarLista);
$("btn-atalho-atualizar").addEventListener("click", carregarLista);

// Abas do painel (persiste a última aba aberta)
function mostrarAba(nome) {
  for (const aba of ["visao", "chamados", "novo"]) {
    $(`aba-${aba}`).hidden = aba !== nome;
  }
  document.querySelectorAll("[data-aba]").forEach((botao) => {
    const ativa = botao.dataset.aba === nome;
    botao.classList.toggle("ativa", ativa);
    botao.setAttribute("aria-selected", String(ativa));
  });
  try {
    localStorage.setItem("netlens-aba", nome);
  } catch (e) { /* sem localStorage: vale só nesta visita */ }
  window.scrollTo({ top: 0 });
}

document.querySelectorAll("[data-aba]").forEach((botao) => {
  botao.addEventListener("click", () => mostrarAba(botao.dataset.aba));
});
document.querySelectorAll("[data-acao-aba]").forEach((botao) => {
  botao.addEventListener("click", () => {
    mostrarAba(botao.dataset.acaoAba);
    if (botao.dataset.acaoAba === "novo") $("codigoContrato").focus();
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

// Atalhos: 1/2/3 abas, "/" busca, "R" atualiza (fora de campos de texto)
document.addEventListener("keydown", (evento) => {
  const alvo = evento.target;
  if (alvo.matches("input, select, textarea") || alvo.isContentEditable) return;
  if (evento.key === "1") mostrarAba("visao");
  else if (evento.key === "2") mostrarAba("chamados");
  else if (evento.key === "3") mostrarAba("novo");
  else if (evento.key === "/") {
    evento.preventDefault();
    mostrarAba("chamados");
    $("busca-chamado").focus();
  } else if (evento.key.toLowerCase() === "r") {
(function restaurarAba() {
  let inicial = "visao";
  try {
    const salva = localStorage.getItem("netlens-aba");
    if (["visao", "chamados", "novo"].includes(salva)) inicial = salva;
  } catch (e) { /* sem localStorage */ }
  mostrarAba(inicial);
})();

carregarLista();
  }
});

$("btn-ver-chamado").addEventListener("click", () => {
  if (ultimoCriadoId !== null) {
    mostrarAba("chamados");
    abrirDetalhe(ultimoCriadoId);
  }
});
$("btn-criar-outro").addEventListener("click", () => {
  $("link-gerado").hidden = true;
  $("btn-ver-chamado").hidden = true;
  $("btn-criar-outro").hidden = true;
  ultimoCriadoId = null;
  $("codigoContrato").focus();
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
    botao.textContent = escuro ? "Tema escuro" : "Tema claro";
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

carregarLista();
