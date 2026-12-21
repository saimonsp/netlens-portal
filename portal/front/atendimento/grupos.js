import { $, lerJson } from "./ui.js";

// Grupos/filas do provedor: cache único alimentado por carregarGrupos()
// e consumido pelos selects do painel e pela lista de usuários.

let gruposCache = [];

export async function carregarGrupos() {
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

export function obterGrupos() {
  return gruposCache;
}
