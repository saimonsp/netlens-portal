import { $, formatarData, lerJson } from "./ui.js";

// Automações e tokens de API (configuração do admin): listas e
// formulários das telas /automacoes e /tokens. Extraído do main.js
// monolítico; a inicialização dos handlers entra por iniciarIntegracoes().

export async function carregarRegras() {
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
