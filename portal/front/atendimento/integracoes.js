import { $, abrirDialogo, formatarData, lerJson } from "./ui.js";

// Automações e tokens de API (configuração do admin): listas e
// formulários das telas /automacoes e /tokens. Extraído do main.js
// monolítico; a inicialização dos handlers entra por iniciarIntegracoes().

let regraEditandoId = null;

function cancelarEdicaoRegra() {
  regraEditandoId = null;
  $("form-regra").reset();
  $("btn-salvar-regra").textContent = "Salvar regra";
  $("btn-cancelar-regra").hidden = true;
}

function editarRegra(r) {
  regraEditandoId = r.id;
  $("regra-nome").value = r.nome;
  $("regra-evento").value = r.evento;
  $("regra-acao").value = r.acao;
  $("regra-grupo").value = r.grupoId ? String(r.grupoId) : "";
  $("btn-salvar-regra").textContent = "Salvar alterações";
  $("btn-cancelar-regra").hidden = false;
  $("regra-erro").textContent = "";
  $("regra-ok").textContent = "";
  $("regra-nome").focus();
}

async function excluirRegra(r) {
  const confirmou = await abrirDialogo({
    titulo: "Excluir regra",
    texto: `Excluir a regra "${r.nome}"?`,
    confirmar: "Excluir",
    perigo: true,
  });
  if (!confirmou) return;
  try {
    await lerJson(
      await fetch(`/atendimento/api/regras-automacao/${r.id}/excluir`, { method: "POST" }),
    );
    if (regraEditandoId === r.id) cancelarEdicaoRegra();
    $("regra-ok").textContent = "Regra excluída.";
    await carregarRegras();
  } catch (e) {
    $("regra-erro").textContent = e.message;
  }
}

export async function carregarRegras() {
  const ul = $("lista-regras");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/regras-automacao"));
    ul.innerHTML = "";
    for (const r of dados.regras || []) {
      const li = document.createElement("li");
      const rotulo = document.createElement("span");
      rotulo.textContent = `${r.nome} · ${r.evento} → ${r.acao}${r.grupoId ? ` (grupo ${r.grupoId})` : ""}${r.ativo ? "" : " (inativa)"}`;
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "secundario";
      editar.textContent = "Editar";
      editar.addEventListener("click", () => editarRegra(r));
      const excluir = document.createElement("button");
      excluir.type = "button";
      excluir.className = "secundario";
      excluir.textContent = "Excluir";
      excluir.addEventListener("click", () => excluirRegra(r));
      li.append(rotulo, " ", editar, " ", excluir);
      ul.appendChild(li);
    }
  } catch {
    // automações são complementares
  }
}

export async function carregarTokens() {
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
      } else {
        const btnExcluir = document.createElement("button");
        btnExcluir.type = "button";
        btnExcluir.className = "secundario";
        btnExcluir.textContent = "Excluir";
        btnExcluir.addEventListener("click", async () => {
          const confirmou = await abrirDialogo({
            titulo: "Excluir token",
            texto: `Excluir o token revogado "${tk.nome}"?`,
            confirmar: "Excluir",
            perigo: true,
          });
          if (!confirmou) return;
          try {
            await lerJson(
              await fetch(`/atendimento/api/api-tokens/${tk.id}/excluir`, { method: "POST" }),
            );
            await carregarTokens();
          } catch (e) {
            $("token-erro").textContent = e.message;
          }
        });
        li.appendChild(btnExcluir);
      }
      ul.appendChild(li);
    }
  } catch {
    // tokens são complementares
  }
}

export function iniciarIntegracoes() {
  $("form-regra").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    $("regra-erro").textContent = "";
    $("regra-ok").textContent = "";
    const editando = regraEditandoId;
    try {
      const url = editando
        ? `/atendimento/api/regras-automacao/${editando}/atualizar`
        : "/atendimento/api/regras-automacao";
      await lerJson(
        await fetch(url, {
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
      $("regra-ok").textContent = editando ? "Regra atualizada." : "Regra salva.";
      cancelarEdicaoRegra();
      await carregarRegras();
    } catch (e) {
      $("regra-erro").textContent = e.message;
    }
  });

  $("btn-cancelar-regra").addEventListener("click", cancelarEdicaoRegra);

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
}
