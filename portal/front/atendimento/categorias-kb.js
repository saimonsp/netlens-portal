import { $, abrirDialogo, lerJson } from "./ui.js";

// Categorias e base de conhecimento (configuração do admin): listas e
// formulários das telas /categorias e /kb. Extraído do main.js
// monolítico; os handlers entram por iniciarCategoriasKb().

let categoriaEditandoId = null;

function cancelarEdicaoCategoria() {
  categoriaEditandoId = null;
  $("categoria-admin-id").value = "";
  $("form-categoria-admin").reset();
  $("btn-salvar-categoria").textContent = "Cadastrar categoria";
  $("btn-cancelar-categoria").hidden = true;
}

function editarCategoria(c) {
  categoriaEditandoId = c.id;
  $("categoria-admin-id").value = String(c.id);
  $("categoria-admin-nome").value = c.categoria;
  $("categoria-admin-sub").value = c.subcategoria || "";
  $("btn-salvar-categoria").textContent = "Salvar alterações";
  $("btn-cancelar-categoria").hidden = false;
  $("categoria-admin-erro").textContent = "";
  $("categoria-admin-ok").textContent = "";
  $("categoria-admin-nome").focus();
}

async function excluirCategoria(c) {
  const rotulo = c.subcategoria ? `${c.categoria} › ${c.subcategoria}` : c.categoria;
  const confirmou = await abrirDialogo({
    titulo: "Excluir categoria",
    texto: `Excluir "${rotulo}"? Chamados antigos mantêm a classificação que já têm.`,
    confirmar: "Excluir",
    perigo: true,
  });
  if (!confirmou) return;
  try {
    await lerJson(
      await fetch(`/atendimento/api/categorias/${c.id}/excluir`, { method: "POST" }),
    );
    if (categoriaEditandoId === c.id) cancelarEdicaoCategoria();
    $("categoria-admin-ok").textContent = "Categoria excluída.";
    await carregarCategoriasAdmin();
  } catch (e) {
    $("categoria-admin-erro").textContent = e.message;
  }
}

export async function carregarCategoriasAdmin() {
  const ul = $("lista-categorias-admin");
  if (!ul) return;
  try {
    const dados = await lerJson(await fetch("/atendimento/api/categorias"));
    ul.innerHTML = "";
    for (const c of dados.categorias || []) {
      const li = document.createElement("li");
      const rotulo = document.createElement("span");
      rotulo.textContent = c.subcategoria ? `${c.categoria} › ${c.subcategoria}` : c.categoria;
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "secundario";
      editar.textContent = "Editar";
      editar.addEventListener("click", () => editarCategoria(c));
      const excluir = document.createElement("button");
      excluir.type = "button";
      excluir.className = "secundario";
      excluir.textContent = "Excluir";
      excluir.addEventListener("click", () => excluirCategoria(c));
      li.append(rotulo, " ", editar, " ", excluir);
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
    const editando = categoriaEditandoId;
    try {
      const url = editando
        ? `/atendimento/api/categorias/${editando}/atualizar`
        : "/atendimento/api/categorias";
      await lerJson(
        await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            categoria: $("categoria-admin-nome").value,
            subcategoria: $("categoria-admin-sub").value,
          }),
        }),
      );
      $("categoria-admin-ok").textContent = editando
        ? "Categoria atualizada."
        : "Categoria cadastrada.";
      cancelarEdicaoCategoria();
      await carregarCategoriasAdmin();
    } catch (e) {
      $("categoria-admin-erro").textContent = e.message;
    }
  });

  $("btn-cancelar-categoria").addEventListener("click", cancelarEdicaoCategoria);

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
