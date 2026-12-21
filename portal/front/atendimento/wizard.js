import { $, formatarData, lerJson, textoTecnologia } from "./ui.js";

// Wizard de novo chamado (4 passos + assistente): passo a passo do
// formulário, resumo, e-mail e link gerado. Extraído do main.js
// monolítico; identidade e recargas do app entram por iniciarWizard().

// ---- Wizard de novo chamado (4 passos + assistente) ----
const PASSOS_NOVO = 4;
const MSGS_NOVO = {
  1: "Comece pelo código do contrato. Se já atendemos esse contrato, trago plano e bairro automaticamente.",
  2: "Confirme a tecnologia e o plano. Isso muda o diagnóstico — rádio sempre confere a antena.",
  3: "Prioridade define o SLA. O responsável é quem vai acompanhar (pré-preenchido com você).",
  4: "Confira o resumo e crie o chamado. Depois é só copiar o link ou enviar por e-mail.",
};
let passoNovo = 1;
let ultimoCriado = null; // { link, protocolo, contrato, expiraEm, responsavel }
const CHAVE_ULTIMO_USO = "netlens-novo-ultimo";

function lerUltimoUso() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_ULTIMO_USO) || "null");
  } catch {
    return null;
  }
}

function salvarUltimoUso(dados) {
  try {
    localStorage.setItem(CHAVE_ULTIMO_USO, JSON.stringify(dados));
  } catch { /* sem localStorage: vale só nesta visita */ }
}

/** Aplica o último uso do atendente (tecnologia, prioridade, responsável). */
export function aplicarUltimoUso() {
  const uso = lerUltimoUso();
  if (!uso) return;
  if (uso.tecnologia && !$("tecnologia").dataset.tocado) {
    $("tecnologia").value = uso.tecnologia;
  }
  if (uso.prioridade && !$("prioridade-novo").dataset.tocado) {
    $("prioridade-novo").value = uso.prioridade;
  }
  if (uso.responsavel && !$("responsavel-novo").dataset.tocado) {
    $("responsavel-novo").value = uso.responsavel;
  } else if (obterEmailAtual() && !$("responsavel-novo").dataset.tocado && !$("responsavel-novo").value) {
    $("responsavel-novo").value = obterEmailAtual();
  }
}

export function mostrarPasso(n, opcoes) {
  const forcar = opcoes && opcoes.forcar === true;
  if (n < 1) n = 1;
  if (n > PASSOS_NOVO) n = PASSOS_NOVO;
  if (n > passoNovo && !forcar) {
    // validação ao avançar (Continuar/trilha para frente)
    if (passoNovo === 1) {
      const codigo = $("codigoContrato").value.trim();
      const erro = $("erro-passo-1");
      if (!codigo) {
        erro.textContent = "Informe o código do contrato para continuar.";
        $("codigoContrato").focus();
        return;
      }
      erro.textContent = "";
    }
  }
  if (n === 4 && (!forcar || n !== passoNovo)) montarResumo();
  passoNovo = n;
  document.querySelectorAll("#form-novo .passo-novo").forEach((el) => {
    el.hidden = Number(el.dataset.passo) !== n;
  });
  document.querySelectorAll("#trilha-novo .trilha-item").forEach((btn) => {
    const p = Number(btn.dataset.passoTrilha);
    btn.classList.toggle("atual", p === n);
    btn.classList.toggle("feito", p < n);
    btn.disabled = p > n;
  });
  const msg = $("assistente-novo-msg");
  msg.textContent = MSGS_NOVO[n] || MSGS_NOVO[1];
  msg.classList.remove("pulsar");
  void msg.offsetWidth;
  msg.classList.add("pulsar");
  const focar = n === 1 ? $("codigoContrato") : null;
  if (focar) focar.focus();
}

function montarResumo() {
  const linhas = [
    ["Contrato", $("codigoContrato").value.trim()],
    ["Tecnologia", textoTecnologia($("tecnologia").value)],
    ["Plano", $("planoDownloadMbps").value.trim() ? `${$("planoDownloadMbps").value.trim()} Mbps` : "não informado"],
    ["Bairro", $("bairro").value.trim() || "não informado"],
    ["Prioridade", $("prioridade-novo").selectedOptions[0].textContent],
    ["Responsável", $("responsavel-novo").value.trim() || "quem fechar o chamado"],
  ];
  const dl = $("resumo-novo");
  dl.textContent = "";
  for (const [rotulo, valor] of linhas) {
    const dt = document.createElement("dt");
    dt.textContent = rotulo;
    const dd = document.createElement("dd");
    dd.textContent = valor;
    dl.append(dt, dd);
  }
}

document.querySelectorAll("[data-avancar]").forEach((btn) => {
  // sem forcar: valida contrato no passo 1 antes de avançar
  btn.addEventListener("click", () => mostrarPasso(Number(btn.dataset.avancar) + 1));
});
document.querySelectorAll("[data-voltar]").forEach((btn) => {
  btn.addEventListener("click", () => mostrarPasso(Number(btn.dataset.voltar) - 1, { forcar: true }));
});
document.querySelectorAll("#trilha-novo .trilha-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const alvo = Number(btn.dataset.passoTrilha);
    // ir para trás/atual: forçar; para frente: validar
    mostrarPasso(alvo, alvo <= passoNovo ? { forcar: true } : undefined);
  });
});

function montarEmail() {
  if (!ultimoCriado) return null;
  const para = ($("responsavel-novo").value.trim() || ultimoCriado.responsavel || "").trim();
  const destino = para.includes("@") ? para : "";
  const assunto = `Formulário de triagem — protocolo ${ultimoCriado.protocolo}`;
  const corpo = [
    "Olá!",
    "",
    `Estamos abrindo um atendimento para o contrato ${ultimoCriado.contrato}.`,
    `Protocolo: ${ultimoCriado.protocolo}`,
    "",
    "Por favor, preencha o formulário pelo link abaixo (leva 2 a 3 minutos):",
    ultimoCriado.link,
    "",
    `O link é válido até ${formatarData(ultimoCriado.expiraEm)} e pode ser usado uma única vez.`,
    "",
    "As respostas, fotos e testes chegam direto no nosso painel de triagem.",
    "",
    "Obrigado!",
  ].join("\r\n");
  return { destino, assunto, corpo };
}


let obterEmailAtual = () => "";

export function limparUltimoCriado() {
  ultimoCriado = null;
}

export function iniciarWizard({
  obterEmail,
  carregarLista,
  irPara,
  idsCriadosPorMim,
  definirUltimoCriadoId,
}) {
  obterEmailAtual = obterEmail;

  // Marca campos tocados para não sobrescrever escolha do atendente
  for (const id of ["tecnologia", "prioridade-novo", "responsavel-novo", "planoDownloadMbps", "bairro"]) {
    $(id).addEventListener("change", () => {
      $(id).dataset.tocado = "1";
    });
  }

  $("codigoContrato").addEventListener("change", async () => {
    const codigo = $("codigoContrato").value.trim();
    const dica = $("contrato-dica");
    dica.textContent = "";
    if (!codigo) return;
    try {
      const corpo = await lerJson(
        await fetch(`/atendimento/api/contratos/${encodeURIComponent(codigo)}/sugerir`),
      );
      if (!corpo.encontrado) return;
      const partes = [];
      if (corpo.planoMbps && !$("planoDownloadMbps").value) {
        $("planoDownloadMbps").value = corpo.planoMbps;
        partes.push(`plano ${corpo.planoMbps} Mbps`);
      }
      if (corpo.bairro && !$("bairro").value) {
        $("bairro").value = corpo.bairro;
        partes.push(`bairro ${corpo.bairro}`);
      }
      if (corpo.tecnologia && !$("tecnologia").dataset.tocado) {
        $("tecnologia").value = corpo.tecnologia;
        partes.push(`tecnologia ${textoTecnologia(corpo.tecnologia).toLowerCase()}`);
      }
      if (corpo.prioridade && !$("prioridade-novo").dataset.tocado) {
        $("prioridade-novo").value = corpo.prioridade;
      }
      dica.textContent = partes.length
        ? `Sugerimos: ${partes.join(" · ")} (último cadastro).`
        : "Contrato já conhecido.";
    } catch (e) { /* sugestão é só apoio */ }
  });

  /** Monta o corpo do e-mail (resumo formal das 2 vias de contato). */

  $("btn-email").addEventListener("click", () => {
    const erro = $("erro-email");
    const ok = $("msg-email");
    erro.textContent = "";
    ok.hidden = true;
    const dados = montarEmail();
    if (!dados) {
      erro.textContent = "Nenhum chamado criado nesta sessão.";
      return;
    }
    const href = `mailto:${encodeURIComponent(dados.destino)}?subject=${encodeURIComponent(dados.assunto)}&body=${encodeURIComponent(dados.corpo)}`;
    try {
      window.location.href = href;
      ok.hidden = false;
    } catch {
      erro.textContent = "Não foi possível abrir o app de e-mail. Use o pré-visualizar e copie o texto.";
    }
  });

  $("form-novo").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (passoNovo !== 4) {
      mostrarPasso(Math.min(passoNovo + 1, 4), { forcar: true });
      return;
    }
    $("erro-criar").textContent = "";
    const codigo = $("codigoContrato").value.trim();
    if (!codigo) {
      mostrarPasso(1, { forcar: true });
      $("erro-passo-1").textContent = "Informe o código do contrato para criar o chamado.";
      return;
    }
    const btn = $("btn-criar");
    btn.disabled = true;
    const planoTexto = $("planoDownloadMbps").value.trim();
    const dadosEnvio = {
      codigoContrato: $("codigoContrato").value.trim(),
      tecnologia: $("tecnologia").value,
      planoDownloadMbps: planoTexto === "" ? null : Number(planoTexto),
      bairro: $("bairro").value.trim() || null,
      responsavel: $("responsavel-novo").value.trim() || null,
      prioridade: $("prioridade-novo").value,
      tipo: $("novo-tipo").value,
      categoria: $("novo-categoria").value || null,
      subcategoria: $("novo-subcategoria").value || null,
      tags: $("novo-tags").value,
    };
    try {
      const corpo = await lerJson(
        await fetch("/atendimento/api/chamados", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(dadosEnvio),
        }),
      );
      ultimoCriado = {
        link: corpo.link,
        protocolo: corpo.protocolo,
        contrato: corpo.codigoContrato,
        expiraEm: corpo.tokenExpiraEm,
        responsavel: dadosEnvio.responsavel,
      };
      $("linkTexto").value = corpo.link;
      $("link-meta").textContent =
        `Protocolo ${corpo.protocolo} · válido até ${formatarData(corpo.tokenExpiraEm)} (48h).` +
        (corpo.avisoDuplicidade
          ? ` Atenção: já existe chamado ${corpo.avisoDuplicidade.status} deste contrato (${corpo.avisoDuplicidade.protocolo}).`
          : "");
      const preview = montarEmail();
      if (preview) {
        $("email-preview-corpo").textContent =
          `Para: ${preview.destino || "(digitar)"}\nAssunto: ${preview.assunto}\n\n${preview.corpo}`;
      }
      $("link-gerado").hidden = false;
      $("form-novo").hidden = true;
      definirUltimoCriadoId(corpo.id);
      idsCriadosPorMim.add(corpo.id);
      $("btn-ver-chamado").hidden = false;
      $("btn-criar-outro").hidden = false;
      salvarUltimoUso({
        tecnologia: dadosEnvio.tecnologia,
        prioridade: dadosEnvio.prioridade,
        responsavel: dadosEnvio.responsavel || obterEmailAtual(),
      });
      await carregarLista();
    } catch (e) {
      $("erro-criar").textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("btn-copiar").addEventListener("click", async () => {
    const campo = $("linkTexto");
    campo.select();
    try {
      await navigator.clipboard.writeText(campo.value);
      $("btn-copiar").textContent = "Copiado!";
      setTimeout(() => ($("btn-copiar").textContent = "Copiar link"), 2000);
    } catch {
      document.execCommand("copy");
    }
  });

  $("btn-voltar-lista").addEventListener("click", () => irPara("/chamados"));
}
