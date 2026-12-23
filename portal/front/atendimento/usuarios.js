import { $, abrirDialogo, lerJson } from "./ui.js";

// Usuários e grupos: formulários de cadastro e lista de grupos da tela
// /usuarios. Extraído do main.js monolítico; as recargas que moram no
// main entram por injeção em iniciarUsuarios().

function definirFormUsuarioAberto(aberto) {
  $("cartao-form-usuario").hidden = !aberto;
  $("usuarios-layout").classList.toggle("form-fechado", !aberto);
  $("btn-novo-usuario").setAttribute("aria-expanded", String(aberto));
  if (aberto) $("usuario-nome-novo").focus();
}

let grupoEditandoId = null;

function cancelarEdicaoGrupo() {
  grupoEditandoId = null;
  $("form-grupo").reset();
  $("btn-salvar-grupo").textContent = "Cadastrar grupo";
  $("btn-cancelar-grupo").hidden = true;
}

function editarGrupo(g) {
  grupoEditandoId = g.id;
  $("grupo-nome-novo").value = g.nome;
  $("btn-salvar-grupo").textContent = "Salvar alterações";
  $("btn-cancelar-grupo").hidden = false;
  $("grupo-erro").textContent = "";
  $("grupo-ok").textContent = "";
  $("grupo-nome-novo").focus();
}

async function excluirGrupo(g) {
  const confirmou = await abrirDialogo({
    titulo: "Excluir grupo",
    texto: `Excluir o grupo "${g.nome}"? Só é possível se nenhum chamado, usuário ou regra estiver usando.`,
    confirmar: "Excluir",
    perigo: true,
  });
  if (!confirmou) return;
  try {
    await lerJson(await fetch(`/atendimento/api/grupos/${g.id}/excluir`, { method: "POST" }));
    if (grupoEditandoId === g.id) cancelarEdicaoGrupo();
    $("grupo-ok").textContent = "Grupo excluído.";
    await carregarGruposFn();
    await carregarListaGrupos();
  } catch (e) {
    $("grupo-erro").textContent = e.message;
  }
}

export async function carregarListaGrupos() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/grupos"));
    const ul = $("lista-grupos");
    if (!ul) return;
    ul.innerHTML = "";
    for (const g of dados.grupos || []) {
      const li = document.createElement("li");
      const rotulo = document.createElement("span");
      rotulo.textContent = g.descricao ? `${g.nome} · ${g.descricao}` : g.nome;
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "secundario";
      editar.textContent = "Editar";
      editar.addEventListener("click", () => editarGrupo(g));
      const excluir = document.createElement("button");
      excluir.type = "button";
      excluir.className = "secundario";
      excluir.textContent = "Excluir";
      excluir.addEventListener("click", () => excluirGrupo(g));
      li.append(rotulo, " ", editar, " ", excluir);
      ul.appendChild(li);
    }
  } catch {
    // grupos são complementares à lista de usuários
  }
}

let obterGrupos = () => [];
let carregarGruposFn = async () => {};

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

export function iniciais(nome) {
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
    switchBtn.addEventListener("click", async () => {
      if (u.ativo && !(await abrirDialogo({
        titulo: "Desativar usuário",
        texto: `Desativar ${u.nome}? As sessões dele serão encerradas.`,
        confirmar: "Desativar",
        perigo: true,
      }))) {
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
      const grupoDaLista = (obterGrupos() || []).find((g) => g.id === u.grupoId);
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
    for (const g of obterGrupos() || []) {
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

export async function carregarUsuarios() {
  try {
    const corpo = await lerJson(await fetch("/atendimento/api/usuarios"));
    usuariosCache = corpo.usuarios;
    renderizarUsuarios();
  } catch (e) {
    $("usuario-erro").textContent = e.message;
  }
}

export function iniciarUsuarios({ carregarGrupos, obterGrupos: obterGruposFn }) {
  obterGrupos = obterGruposFn;
  carregarGruposFn = carregarGrupos;
  $("busca-usuario").addEventListener("input", renderizarUsuarios);
  $("btn-novo-usuario").addEventListener("click", () =>
    definirFormUsuarioAberto($("cartao-form-usuario").hidden),
  );

  $("form-grupo").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    $("grupo-erro").textContent = "";
    $("grupo-ok").textContent = "";
    const editando = grupoEditandoId;
    try {
      const url = editando
        ? `/atendimento/api/grupos/${editando}/atualizar`
        : "/atendimento/api/grupos";
      await lerJson(
        await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ nome: $("grupo-nome-novo").value }),
        }),
      );
      $("grupo-ok").textContent = editando ? "Grupo atualizado." : "Grupo cadastrado.";
      cancelarEdicaoGrupo();
      await carregarGrupos();
      await carregarListaGrupos();
    } catch (e) {
      $("grupo-erro").textContent = e.message;
    }
  });

  $("btn-cancelar-grupo").addEventListener("click", cancelarEdicaoGrupo);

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
