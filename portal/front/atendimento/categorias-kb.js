import { $, lerJson } from "./ui.js";

// Categorias e base de conhecimento (configuração do admin): listas e
// formulários das telas /categorias e /kb. Extraído do main.js
// monolítico; os handlers entram por iniciarCategoriasKb().

export async function carregarCategoriasAdmin() {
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

export async function carregarKbAdmin() {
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

export function iniciarCategoriasKb() {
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
}
