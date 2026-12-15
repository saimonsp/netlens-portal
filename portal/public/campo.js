// Registro de campo offline-first (Fase E2 + atendimento guiado Fase 1):
// busca o contrato (com cache local dos recentes para funcionar sem
// rede), mostra chamados/visitas para trocar o contexto, coleta
// resultado (incl. visita não produtiva com motivo) e equipamento/
// medições estruturados; salva no IndexedDB e sincroniza idempotente.

const DB_NOME = "netlens-campo";
const STORE = "fila";
const STORE_FOTO = "fotos";
const CHAVE_CACHE_CONTRATOS = "netlens-campo-contratos-v1";

function abrirDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NOME, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "clientUuid" });
      }
      if (!req.result.objectStoreNames.contains(STORE_FOTO)) {
        req.result.createObjectStore(STORE_FOTO, { keyPath: "clientUuid" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function comStore(modo, fn, nomeStore = STORE) {
  const db = await abrirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(nomeStore, modo);
    const store = tx.objectStore(nomeStore);
    const req = fn(store);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

const salvarLocal = (registro) => comStore("readwrite", (s) => s.put(registro));
const listarLocais = () => comStore("readonly", (s) => s.getAll());
const removerLocal = (uuid) => comStore("readwrite", (s) => s.delete(uuid));
const salvarFotoLocal = (foto) => comStore("readwrite", (s) => s.put(foto), STORE_FOTO);
const lerFotoLocal = (uuid) => comStore("readonly", (s) => s.get(uuid), STORE_FOTO);
const removerFotoLocal = (uuid) => comStore("readwrite", (s) => s.delete(uuid), STORE_FOTO);

const $ = (id) => document.getElementById(id);
const statusEl = $("campo-status");
function avisar(texto) {
  statusEl.textContent = texto;
}

// ---- cache local de contratos recentes (funciona offline) ----
function lerCacheContratos() {
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE_CONTRATOS);
    const lista = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(lista) ? lista.filter((c) => typeof c === "string" && c) : [];
  } catch {
    return [];
  }
}

function salvarCacheContrato(codigo) {
  const limpo = String(codigo || "").trim();
  if (!limpo) return;
  const lista = [limpo, ...lerCacheContratos().filter((c) => c !== limpo)].slice(0, 20);
  try {
    localStorage.setItem(CHAVE_CACHE_CONTRATOS, JSON.stringify(lista));
  } catch { /* aparelho sem espaço: segue sem cache */ }
}

function renderizarSugestoes(lista) {
  const box = $("contrato-sugestoes");
  box.replaceChildren();
  const digitado = $("campo-contrato").value.trim().toLowerCase();
  const itens = (lista || []).filter((c) => !digitado || c.toLowerCase().includes(digitado)).slice(0, 8);
  for (const codigo of itens) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secundario";
    btn.textContent = codigo;
    btn.addEventListener("click", () => {
      $("campo-contrato").value = codigo;
      buscarContexto(codigo);
    });
    box.append(btn, " ");
  }
}

let timerBusca = null;
$("campo-contrato").addEventListener("input", () => {
  renderizarSugestoes(lerCacheContratos());
  clearTimeout(timerBusca);
  timerBusca = setTimeout(async () => {
    if (!navigator.onLine || !$("campo-contrato").value.trim()) return;
    try {
      const resp = await fetch(
        `/atendimento/api/campo/contratos?busca=${encodeURIComponent($("campo-contrato").value.trim())}`,
        { credentials: "same-origin" },
      );
      if (!resp.ok) return;
      const dados = await resp.json();
      renderizarSugestoes((dados.contratos || []).map((c) => c.codigo));
    } catch { /* offline: valem as sugestões do cache */ }
  }, 250);
});

// ---- contexto do contrato: chamados, visitas e última coleta ----
let inicioAtendimento = null;

function opcaoRadio(nome, valor, rotulo) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = nome;
  input.value = valor;
  label.append(input, ` ${rotulo}`);
  return { label, input };
}

function renderizarContexto(ctx) {
  $("contexto-resumo").textContent =
    `${ctx.codigoContrato}: ${ctx.chamados.length} chamado(s), ${ctx.visitas.length} visita(s) registrada(s).`;
  const divChamados = $("lista-chamados");
  divChamados.replaceChildren();
  const semChamado = opcaoRadio("campo-chamado", "", "Sem chamado específico (só o contrato)");
  semChamado.input.checked = true;
  divChamados.appendChild(semChamado.label);
  for (const c of ctx.chamados) {
    const { label, input } = opcaoRadio(
      "campo-chamado",
      String(c.id),
      `${c.protocolo} · ${c.status} · ${c.prioridade} · ${c.tecnologia} · criado em ${new Date(c.criadoEm).toLocaleDateString("pt-BR")}`,
    );
    input.addEventListener("change", () => {
      // Trocar de chamado: pré-seleciona a visita agendada dele, se houver uma só pendente.
      const candidatas = ctx.visitas.filter((v) => v.chamadoId === c.id && v.status === "agendada");
      if (candidatas.length === 1) {
        const radioVisita = document.querySelector(`input[name="campo-visita"][value="${candidatas[0].id}"]`);
        if (radioVisita) radioVisita.checked = true;
      }
    });
    divChamados.appendChild(label);
  }
  const divVisitas = $("lista-visitas");
  divVisitas.replaceChildren();
  divVisitas.appendChild(opcaoRadio("campo-visita", "", "Nenhuma visita agendada").label);
  for (const v of ctx.visitas) {
    const { label } = opcaoRadio(
      "campo-visita",
      String(v.id),
      `${v.protocolo || "visita"} · técnico ${v.tecnico} · ${new Date(v.janelaInicio).toLocaleString("pt-BR")} (${v.status})`,
    );
    divVisitas.appendChild(label);
  }
  const pColeta = $("contexto-ultima-coleta");
  if (ctx.ultimaColeta) {
    const r = ctx.ultimaColeta.resultado;
    const sinal = r && typeof r === "object" ? (r.sinalDbm ?? r.sinal_dBm ?? r.nivelOpticoDbm ?? null) : null;
    pColeta.textContent =
      `Última coleta: ${ctx.ultimaColeta.status} em ${new Date(ctx.ultimaColeta.criadoEm).toLocaleString("pt-BR")}` +
      (ctx.ultimaColeta.equipamentoProvedor ? ` · equipamento ${ctx.ultimaColeta.equipamentoProvedor}` : "") +
      (typeof sinal === "number" ? ` · sinal ${sinal} dBm` : "");
    if (typeof sinal === "number" && !$("campo-sinal-antes").value) {
      $("campo-sinal-antes").value = String(sinal);
    }
  } else {
    pColeta.textContent = "Sem coleta registrada para este contrato.";
  }
  $("contexto-contrato").hidden = false;
  inicioAtendimento = new Date().toISOString();
}

async function buscarContexto(codigo) {
  const limpo = String(codigo || "").trim();
  $("contrato-status").textContent = "";
  if (!limpo) return;
  salvarCacheContrato(limpo);
  if (!navigator.onLine) {
    $("contrato-status").textContent = "Sem internet: contexto indisponível — o registro salva neste aparelho com o contrato informado.";
    $("contexto-contrato").hidden = true;
    return;
  }
  try {
    const resp = await fetch(`/atendimento/api/campo/contexto?contrato=${encodeURIComponent(limpo)}`, {
      credentials: "same-origin",
    });
    if (resp.status === 401) { location.href = "/login"; return; }
    const dados = await resp.json();
    if (!resp.ok) {
      $("contrato-status").textContent = dados.erro || `Não foi possível buscar o contrato (${resp.status}).`;
      $("contexto-contrato").hidden = true;
      return;
    }
    renderizarContexto(dados.contexto);
    $("contrato-status").textContent = "Contrato carregado.";
  } catch {
    $("contrato-status").textContent = "Sem rede no momento: o registro salva neste aparelho.";
    $("contexto-contrato").hidden = true;
  }
}
$("btn-buscar-contrato").addEventListener("click", () => buscarContexto($("campo-contrato").value));

// ---- resultado / não produtiva ----
function resultadoSelecionado() {
  return document.querySelector('input[name="resultado"]:checked')?.value || "realizada";
}
function aplicarVisibilidadeResultado() {
  const r = resultadoSelecionado();
  const naoProdutiva = r === "nao_produtiva";
  $("bloco-motivo").hidden = !naoProdutiva;
  $("campo-motivo").required = naoProdutiva;
  $("bloco-equipamento").hidden = naoProdutiva;
}
document.querySelectorAll('input[name="resultado"]').forEach((radio) => {
  radio.addEventListener("change", aplicarVisibilidadeResultado);
});
aplicarVisibilidadeResultado();

// ---- listas ----
function itemLista(texto) {
  const li = document.createElement("li");
  li.textContent = texto;
  return li;
}

const RESULTADO_ROTULO = {
  realizada: "realizada",
  parcial: "parcial",
  nao_produtiva: "NÃO PRODUTIVA",
};

async function renderizarLocais() {
  const ul = $("lista-local");
  ul.replaceChildren();
  const itens = await listarLocais();
  $("lista-local-vazia").hidden = itens.length > 0;
  for (const r of itens) {
    const rotulo = r.resultado ? RESULTADO_ROTULO[r.resultado] || r.resultado : r.tipo;
    ul.appendChild(itemLista(`${r.codigoContrato} · ${rotulo} · ${r.motivoNaoProdutiva || r.leitura || r.observacao || ""}`.trim()));
  }
}

async function carregarAprovacoes() {
  const ul = $("lista-pendentes");
  ul.replaceChildren();
  try {
    const resp = await fetch("/atendimento/api/campo/pendentes", { credentials: "same-origin" });
    if (resp.status === 401) location.href = "/login";
    if (!resp.ok) return;
    const { registros } = await resp.json();
    $("lista-pendentes-vazia").hidden = registros.length > 0;
    for (const r of registros) {
      const li = document.createElement("li");
      const rotulo = document.createElement("span");
      const resultado = r.resultado ? ` · ${RESULTADO_ROTULO[r.resultado] || r.resultado}` : "";
      const motivo = r.motivoNaoProdutiva ? ` (${r.motivoNaoProdutiva})` : "";
      rotulo.textContent =
        `${r.protocolo ? `${r.protocolo} · ` : ""}${r.codigoContrato} · ${r.tipo}${resultado}${motivo} ${r.leitura || ""} ${r.observacao || ""}`.trim();
      li.append(rotulo, " ");
      if (r.foto) {
        const linkFoto = document.createElement("a");
        linkFoto.href = `/atendimento/api/campo/${r.id}/foto`;
        linkFoto.target = "_blank";
        linkFoto.rel = "noopener";
        linkFoto.textContent = "Ver foto";
        li.append(linkFoto, " ");
      }
      for (const [texto, decisao] of [["Aprovar", "aprovar"], ["Rejeitar", "rejeitar"]]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = texto;
        btn.addEventListener("click", async () => {
          const resp2 = await fetch(`/atendimento/api/campo/${r.id}/${decisao}`, {
            method: "POST",
            credentials: "same-origin",
          });
          if (resp2.ok) carregarAprovacoes();
          else avisar(`Não foi possível ${decisao}: ${(await resp2.json().catch(() => ({}))).erro || resp2.status}`);
        });
        li.append(btn, " ");
      }
      ul.appendChild(li);
    }
  } catch {
    // sem rede a lista de aprovações fica como está
  }
}

async function sincronizar() {
  if (!navigator.onLine) {
    avisar("Sem internet: os registros ficam salvos neste aparelho.");
    return;
  }
  const itens = await listarLocais();
  let enviados = 0;
  for (const r of itens) {
    try {
      const resp = await fetch("/api/campo/registros", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(r),
      });
      if (resp.status === 401) {
        location.href = "/login";
        return;
      }
      if (!resp.ok) {
        const corpo = await resp.json().catch(() => ({}));
        avisar(`Sincronização interrompida (${resp.status})${corpo.erro ? `: ${corpo.erro}` : ""}. O registro continua neste aparelho.`);
        break;
      }
      const fotoLocal = await lerFotoLocal(r.clientUuid).catch(() => null);
      if (fotoLocal && fotoLocal.dados) {
        const formFoto = new FormData();
        formFoto.append("clientUuid", r.clientUuid);
        const blob = await (await fetch(fotoLocal.dados)).blob();
        formFoto.append("foto", blob, "foto.jpg");
        const respFoto = await fetch("/api/campo/fotos", {
          method: "POST",
          credentials: "same-origin",
          body: formFoto,
        });
        if (respFoto.status === 401) {
          location.href = "/login";
          return;
        }
        if (!respFoto.ok) {
          const corpoFoto = await respFoto.json().catch(() => ({}));
          avisar(`Registro sincronizado, mas a foto falhou (${respFoto.status})${corpoFoto.erro ? `: ${corpoFoto.erro}` : ""}. Sincronize de novo.`);
          await renderizarLocais();
          return;
        }
        await removerFotoLocal(r.clientUuid);
      }
      await removerLocal(r.clientUuid);
      enviados++;
    } catch {
      avisar("Falha de rede ao sincronizar. Os registros continuam neste aparelho.");
      break;
    }
  }
  await renderizarLocais();
  if (enviados > 0) {
    avisar(`${enviados} registro(s) sincronizado(s) — aguardando aprovação no painel.`);
    carregarAprovacoes();
  }
}

function numeroOuNull(id) {
  const v = $(id).value.trim();
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---- Foto do equipamento: reduz no aparelho (canvas) e guarda offline ----
let fotoPendente = null; // dataURL JPEG reduzida

async function reduzirFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    const escala = Math.min(1, 1280 / Math.max(img.naturalWidth || 1280, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1280) * escala));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 720) * escala));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) throw new Error("toBlob");
    return await new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => resolve(leitor.result);
      leitor.onerror = reject;
      leitor.readAsDataURL(blob);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

$("campo-foto").addEventListener("change", async () => {
  const arquivo = $("campo-foto").files && $("campo-foto").files[0];
  if (!arquivo) return;
  $("foto-status").textContent = "Preparando a foto…";
  try {
    fotoPendente = await reduzirFoto(arquivo);
    const preview = $("campo-foto-preview");
    preview.src = fotoPendente;
    preview.hidden = false;
    $("btn-remover-foto").hidden = false;
    $("foto-status").textContent = "Foto pronta — ela sobe junto na sincronização.";
  } catch {
    fotoPendente = null;
    $("foto-status").textContent = "Não consegui usar essa imagem. Tire outra foto.";
  }
});

$("btn-remover-foto").addEventListener("click", () => {
  fotoPendente = null;
  $("campo-foto").value = "";
  $("campo-foto-preview").hidden = true;
  $("btn-remover-foto").hidden = true;
  $("foto-status").textContent = "";
});

// ---- Leitor de código de barras/QR da etiqueta (BarcodeDetector) ----
let streamLeitor = null;
let timerLeitor = null;

function pararLeitor() {
  if (timerLeitor) clearInterval(timerLeitor);
  timerLeitor = null;
  if (streamLeitor) {
    for (const trilha of streamLeitor.getTracks()) trilha.stop();
    streamLeitor = null;
  }
  $("leitor-codigo").hidden = true;
}

$("btn-ler-codigo").addEventListener("click", async () => {
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
    avisar("Este aparelho/navegador não lê códigos automaticamente — digite o serial da etiqueta.");
    return;
  }
  try {
    streamLeitor = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
    const video = $("leitor-video");
    video.srcObject = streamLeitor;
    await video.play().catch(() => undefined);
    $("leitor-codigo").hidden = false;
    const detector = new BarcodeDetector();
    timerLeitor = setInterval(async () => {
      try {
        const codigos = await detector.detect(video);
        const valor = codigos && codigos[0] && codigos[0].rawValue ? String(codigos[0].rawValue).trim() : "";
        if (valor) {
          $("campo-serial").value = valor.slice(0, 80);
          pararLeitor();
          avisar(`Serial lido da etiqueta: ${valor}`);
        }
      } catch { /* quadro ainda sem leitura */ }
    }, 350);
  } catch {
    avisar("Não consegui abrir a câmera. Digite o serial da etiqueta.");
  }
});
$("btn-fechar-leitor").addEventListener("click", pararLeitor);

$("form-campo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const resultado = resultadoSelecionado();
  const motivo = resultado === "nao_produtiva" ? $("campo-motivo").value : null;
  if (resultado === "nao_produtiva" && !motivo) {
    avisar("Informe o motivo da visita não produtiva.");
    $("campo-motivo").focus();
    return;
  }
  const chamadoValor = document.querySelector('input[name="campo-chamado"]:checked')?.value || "";
  const visitaValor = document.querySelector('input[name="campo-visita"]:checked')?.value || "";
  const clienteValor = $("campo-cliente-presente").value;
  const registro = {
    clientUuid: crypto.randomUUID(),
    codigoContrato: $("campo-contrato").value.trim(),
    tipo: $("campo-tipo").value,
    leitura: $("campo-leitura").value.trim() || null,
    observacao: $("campo-observacao").value.trim() || null,
    chamadoId: chamadoValor ? Number(chamadoValor) : null,
    visitaId: visitaValor ? Number(visitaValor) : null,
    resultado,
    motivoNaoProdutiva: motivo,
    servicoExecutado: resultado === "nao_produtiva" ? null : ($("campo-servico").value || null),
    sinalAntesDbm: resultado === "nao_produtiva" ? null : numeroOuNull("campo-sinal-antes"),
    sinalDepoisDbm: resultado === "nao_produtiva" ? null : numeroOuNull("campo-sinal-depois"),
    losAceso: resultado === "nao_produtiva" ? null : ($("campo-los").value || null),
    modeloEquipamento: resultado === "nao_produtiva" ? null : ($("campo-modelo").value.trim() || null),
    serialEquipamento: resultado === "nao_produtiva" ? null : ($("campo-serial").value.trim() || null),
    serialRetirado: resultado === "nao_produtiva" ? null : ($("campo-serial-retirado").value.trim() || null),
    clientePresente: clienteValor === "" ? null : clienteValor === "sim",
    downloadLocalMbps: resultado === "nao_produtiva" ? null : numeroOuNull("campo-download"),
    uploadLocalMbps: resultado === "nao_produtiva" ? null : numeroOuNull("campo-upload"),
    proximaAcao: $("campo-proxima").value || null,
    iniciadoEm: inicioAtendimento,
    concluidoEm: new Date().toISOString(),
  };
  await salvarLocal(registro);
  if (fotoPendente && resultado !== "nao_produtiva") {
    await salvarFotoLocal({
      clientUuid: registro.clientUuid,
      dados: fotoPendente,
      nome: "foto.jpg",
    }).catch(() => undefined);
  }
  fotoPendente = null;
  $("campo-foto").value = "";
  $("campo-foto-preview").hidden = true;
  $("btn-remover-foto").hidden = true;
  $("foto-status").textContent = "";
  salvarCacheContrato(registro.codigoContrato);
  const contratoAtual = registro.codigoContrato;
  evento.target.reset();
  aplicarVisibilidadeResultado();
  $("campo-contrato").value = contratoAtual;
  inicioAtendimento = new Date().toISOString();
  await renderizarLocais();
  avisar("Registro salvo neste aparelho.");
  sincronizar();
});

$("btn-sincronizar").addEventListener("click", sincronizar);
window.addEventListener("online", sincronizar);

renderizarSugestoes(lerCacheContratos());
renderizarLocais();
carregarAprovacoes();
sincronizar();
