// Registro de campo offline-first (Fase E2): salva no IndexedDB,
// sincroniza idempotente por clientUuid quando há rede e lista os
// pendentes de aprovação (aprovar/rejeitar chama a API do atendente).

const DB_NOME = "netlens-campo";
const STORE = "fila";

function abrirDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NOME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "clientUuid" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function comStore(modo, fn) {
  const db = await abrirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, modo);
    const store = tx.objectStore(STORE);
    const req = fn(store);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

const salvarLocal = (registro) => comStore("readwrite", (s) => s.put(registro));
const listarLocais = () => comStore("readonly", (s) => s.getAll());
const removerLocal = (uuid) => comStore("readwrite", (s) => s.delete(uuid));

const $ = (id) => document.getElementById(id);
const statusEl = $("campo-status");
function avisar(texto) {
  statusEl.textContent = texto;
}

function itemLista(texto) {
  const li = document.createElement("li");
  li.textContent = texto;
  return li;
}

async function renderizarLocais() {
  const ul = $("lista-local");
  ul.replaceChildren();
  const itens = await listarLocais();
  $("lista-local-vazia").hidden = itens.length > 0;
  for (const r of itens) {
    ul.appendChild(
      itemLista(`${r.codigoContrato} · ${r.tipo} · ${r.leitura || r.observacao || ""}`.trim()),
    );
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
      rotulo.textContent =
        `${r.codigoContrato} · ${r.tipo} · ${r.leitura || ""} ${r.observacao || ""}`.trim();
      li.append(rotulo, " ");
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
        avisar(`Sincronização interrompida (${resp.status}). Tentaremos de novo depois.`);
        break;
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

$("form-campo").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const registro = {
    clientUuid: crypto.randomUUID(),
    codigoContrato: $("campo-contrato").value.trim(),
    tipo: $("campo-tipo").value,
    leitura: $("campo-leitura").value.trim() || null,
    observacao: $("campo-observacao").value.trim() || null,
  };
  await salvarLocal(registro);
  evento.target.reset();
  await renderizarLocais();
  avisar("Registro salvo neste aparelho.");
  sincronizar();
});

$("btn-sincronizar").addEventListener("click", sincronizar);
window.addEventListener("online", sincronizar);

renderizarLocais();
carregarAprovacoes();
sincronizar();
