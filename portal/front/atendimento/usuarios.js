import { $, lerJson } from "./ui.js";

// Usuários e grupos: formulários de cadastro e lista de grupos da tela
// /usuarios. Extraído do main.js monolítico; as recargas que moram no
// main entram por injeção em iniciarUsuarios().

function definirFormUsuarioAberto(aberto) {
  $("cartao-form-usuario").hidden = !aberto;
  $("usuarios-layout").classList.toggle("form-fechado", !aberto);
  $("btn-novo-usuario").setAttribute("aria-expanded", String(aberto));
  if (aberto) $("usuario-nome-novo").focus();
}

export async function carregarListaGrupos() {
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

export function iniciarUsuarios({ carregarGrupos, carregarUsuarios }) {
  $("btn-novo-usuario").addEventListener("click", () =>
    definirFormUsuarioAberto($("cartao-form-usuario").hidden),
  );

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
}
