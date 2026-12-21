// Helpers de UI compartilhados pelos módulos da tela de atendimento.
export const $ = (id) => document.getElementById(id);

export function formatarData(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

export function textoTecnologia(t) {
  return t === "radio" ? "Rádio" : "Fibra";
}

export async function lerJson(resposta) {
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new Error(corpo.erro || `Erro ${resposta.status} ao falar com o servidor.`);
  }
  return corpo;
}

/**
 * Diálogo modal estilizado (substitui confirm/prompt): usa <dialog>
 * nativo, que já prende o foco e fecha com Esc.
 * Resolve com o texto digitado (campo), true (confirmou) ou null/false.
 */
export function abrirDialogo({
  titulo = "Confirmar",
  texto = "",
  campo = false,
  valorInicial = "",
  confirmar = "Confirmar",
  perigo = false,
} = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "dialogo";
    const h = document.createElement("h3");
    h.textContent = titulo;
    dlg.appendChild(h);
    if (texto) {
      const p = document.createElement("p");
      p.textContent = texto;
      dlg.appendChild(p);
    }
    const form = document.createElement("form");
    form.method = "dialog";
    let input = null;
    if (campo) {
      input = document.createElement("input");
      input.type = "text";
      input.className = "dialogo-campo";
      input.maxLength = 60;
      input.value = valorInicial;
      input.setAttribute("aria-label", titulo);
      form.appendChild(input);
    }
    const acoes = document.createElement("div");
    acoes.className = "dialogo-acoes";
    const btnCancelar = document.createElement("button");
    btnCancelar.value = "cancelar";
    btnCancelar.className = "secundario";
    btnCancelar.textContent = "Cancelar";
    const btnOk = document.createElement("button");
    btnOk.value = "ok";
    btnOk.className = perigo ? "perigo" : "botao-gradiente";
    btnOk.textContent = confirmar;
    acoes.append(btnCancelar, btnOk);
    form.appendChild(acoes);
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    dlg.addEventListener("close", () => {
      const ok = dlg.returnValue === "ok";
      const valor = ok ? (input ? input.value.trim() : true) : campo ? null : false;
      dlg.remove();
      resolve(valor);
    });
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          dlg.close("ok");
        }
      });
    }
    dlg.showModal();
    if (input) {
      input.focus();
      input.select();
    } else {
      btnOk.focus();
    }
  });
}
