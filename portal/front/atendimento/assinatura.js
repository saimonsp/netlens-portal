// Minha assinatura do provedor: estado do plano e checkout self-service no Asaas.
import { $, abrirDialogo, formatarData, lerJson } from "./ui.js";

// ---- Minha assinatura (provedor) ----
const ROTULO_ASSINATURA = {
  trial: "Em teste (trial)",
  ativa: "Ativa — em dia",
  past_due: "Em atraso",
  bloqueada: "Bloqueada",
  cancelada: "Cancelada",
};

const ROTULO_STATUS = {
  trial: "Em teste (trial)",
  ativa: "Ativa",
  past_due: "Em atraso",
  bloqueada: "Bloqueada",
  cancelada: "Cancelada",
};
const CLASSE_STATUS = {
  trial: "badge-aguardando",
  ativa: "badge-fechado",
  past_due: "badge-enviado",
  bloqueada: "badge-expirado",
  cancelada: "badge-expirado",
};
const ROTULO_COBRANCA = {
  PENDING: "Aguardando pagamento",
  RECEIVED: "Pago",
  CONFIRMED: "Pago",
  OVERDUE: "Vencida",
  REFUNDED: "Estornada",
  CANCELED: "Cancelada",
};

/** Data do Asaas vem pura (AAAA-MM-DD): formata sem deslocar pelo fuso. */
function formatarDia(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : formatarData(valor);
}

function moeda(valor) {
  const n = Number(valor);
  return Number.isFinite(n)
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
}

let eventosLimite = 10;

export async function carregarMinhaAssinatura() {
  const status = $("minha-assinatura-status");
  if (!status) return;
  status.textContent = "";
  try {
    const dados = await lerJson(
      await fetch(`/atendimento/api/minha-assinatura?eventos=${eventosLimite}`),
    );
    const a = dados.assinatura;
    const selo = $("minha-assinatura-selo");
    selo.className = `badge ${CLASSE_STATUS[a.status] || ""}`;
    selo.textContent = ROTULO_STATUS[a.status] || a.status || "—";
    $("mina-plano").textContent = a.plano || "—";
    $("mina-valor").textContent = a.valorMensal ? moeda(a.valorMensal) : "ainda não definida";
    $("mina-trial").textContent = a.trialTerminaEm ? formatarData(a.trialTerminaEm) : "—";
    $("mina-expira").textContent = a.expiraEm ? formatarData(a.expiraEm) : "sem vencimento";
    $("mina-gateway").textContent = a.gatewayAssinaturaId || "sem assinatura no gateway";
    $("mina-valor-form").textContent = a.valorMensal ? moeda(a.valorMensal) : "definido pela plataforma";

    // Pagamento em aberto em destaque (pendente ou vencida, a mais antiga).
    const abertas = (a.cobrancas || []).filter((c) => c.status === "PENDING" || c.status === "OVERDUE");
    const aberta = abertas[0] || null;
    const caixaAberta = $("minha-assinatura-em-aberto");
    caixaAberta.hidden = !aberta;
    if (aberta) {
      const vencida = aberta.status === "OVERDUE";
      $("mina-aberto-selo").textContent = vencida ? "Vencida" : "Aguardando pagamento";
      $("mina-aberto-selo").className = `badge ${vencida ? "badge-expirado" : "badge-aguardando"}`;
      $("mina-aberto-texto").textContent =
        `${moeda(aberta.value)} · vencimento ${formatarDia(aberta.dueDate)}` +
        (vencida ? " (em atraso)" : "");
      const btn = $("mina-aberto-pagar");
      if (aberta.invoiceUrl) {
        btn.href = aberta.invoiceUrl;
        btn.hidden = false;
      } else {
        btn.hidden = true;
      }
      $("mina-pix").hidden = true;
      $("mina-pix-status").textContent = "";
      const btnPix = $("btn-mina-pix");
      btnPix.onclick = async () => {
        $("mina-pix-status").textContent = "Consultando o PIX…";
        try {
          const pix = await lerJson(
            await fetch(`/atendimento/api/minha-assinatura/pix?cobrancaId=${encodeURIComponent(aberta.id)}`),
          );
          $("mina-pix-codigo").value = pix.payload;
          const qr = $("mina-pix-qr");
          if (pix.encodedImage) {
            qr.src = `data:image/png;base64,${pix.encodedImage}`;
            qr.hidden = false;
          } else {
            qr.hidden = true;
          }
          $("mina-pix").hidden = false;
          $("mina-pix-status").textContent = pix.expirationDate
            ? `PIX válido até ${formatarData(pix.expirationDate)}.`
            : "";
        } catch (e) {
          $("mina-pix-status").textContent = e.message;
        }
      };
    }

    const ul = $("minha-assinatura-cobrancas");
    ul.innerHTML = "";
    for (const c of a.cobrancas || []) {
      const li = document.createElement("li");
      const info = document.createElement("span");
      info.textContent = `${formatarDia(c.dueDate)} · ${moeda(c.value)}`;
      const selo = document.createElement("span");
      selo.className = `badge ${c.status === "PENDING" ? "badge-aguardando" : c.status === "RECEIVED" || c.status === "CONFIRMED" ? "badge-fechado" : c.status === "OVERDUE" ? "badge-expirado" : ""}`;
      selo.textContent = ROTULO_COBRANCA[c.status] || c.status;
      li.append(info, " ", selo);
      if (c.invoiceUrl) {
        const link = document.createElement("a");
        link.href = c.invoiceUrl;
        link.target = "_blank";
        link.rel = "noopener";
        link.className = "secundario";
        link.textContent = "Abrir pagamento";
        li.append(" ", link);
      }
      ul.appendChild(li);
    }
    $("minha-assinatura-cobrancas-erro").textContent =
      a.cobrancasErro || ((a.cobrancas || []).length ? "" : "Nenhuma cobrança ainda.");

    const ulEv = $("minha-assinatura-eventos");
    ulEv.innerHTML = "";
    const eventos = a.eventos || [];
    $("minha-assinatura-eventos-vazio").hidden = eventos.length > 0;
    const btnMais = $("btn-mais-eventos");
    if (btnMais) {
      btnMais.hidden = (a.eventosTotal || 0) <= eventos.length;
      btnMais.onclick = () => {
        eventosLimite = Math.min(50, eventosLimite + 10);
        void carregarMinhaAssinatura();
      };
    }
    for (const ev of eventos) {
      const li = document.createElement("li");
      li.textContent = `${formatarData(ev.recebidoEm)} · ${ev.gateway} · ${ev.eventId}`;
      ulEv.appendChild(li);
    }

    $("wrap-minha-assinatura-form").hidden = !!a.gatewayAssinaturaId;
    $("btn-cancelar-assinatura").hidden = !a.gatewayAssinaturaId;
    $("wrap-minha-assinatura-dados").hidden = !a.gatewayAssinaturaId;
    if (!$("mina-email").value) $("mina-email").value = obterEmail() || "";
  } catch (e) {
    status.textContent = e.message;
  }
}

let obterEmail = () => "";

async function cancelarAssinatura() {
  const confirmou = await abrirDialogo({
    titulo: "Cancelar assinatura",
    texto: "Cancelar a assinatura no Asaas? O acesso continua até o fim do período já pago.",
    confirmar: "Cancelar assinatura",
    perigo: true,
  });
  if (!confirmou) return;
  try {
    await lerJson(await fetch("/atendimento/api/minha-assinatura/cancelar", { method: "POST" }));
    await carregarMinhaAssinatura();
  } catch (e) {
    $("minha-assinatura-status").textContent = e.message;
  }
}

/** Liga o formulário de checkout; o e-mail atual do usuário entra por injeção. */
export function iniciarAssinatura({ emailAtual } = {}) {
  if (typeof emailAtual === "function") obterEmail = emailAtual;
  $("btn-cancelar-assinatura")?.addEventListener("click", cancelarAssinatura);
  $("btn-copiar-pix")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("mina-pix-codigo").value);
      $("mina-pix-status").textContent = "Código copiado.";
    } catch {
      $("mina-pix-codigo").select();
    }
  });
  $("form-minha-assinatura-dados")?.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    $("dados-ok").textContent = "";
    $("dados-erro").textContent = "";
    const corpo = {};
    if ($("dados-email").value.trim()) corpo.email = $("dados-email").value.trim();
    if ($("dados-cpf").value.trim()) corpo.cpfCnpj = $("dados-cpf").value.trim();
    if ($("dados-forma").value) corpo.formaPagamento = $("dados-forma").value;
    if (!Object.keys(corpo).length) {
      $("dados-erro").textContent = "Preencha ao menos um campo para salvar.";
      return;
    }
    try {
      await lerJson(
        await fetch("/atendimento/api/minha-assinatura/dados-cobranca", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(corpo),
        }),
      );
      $("dados-ok").textContent = "Dados de cobrança atualizados.";
      $("form-minha-assinatura-dados").reset();
      await carregarMinhaAssinatura();
    } catch (e) {
      $("dados-erro").textContent = e.message;
    }
  });
$("form-minha-assinatura")?.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("minha-assinatura-erro").textContent = "";
  $("minha-assinatura-resultado").textContent = "";
  try {
    const dados = await lerJson(
      await fetch("/atendimento/api/minha-assinatura/assinar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cpfCnpj: $("mina-cpf").value,
          email: $("mina-email").value,
          formaPagamento: $("mina-forma").value,
          ...($("mina-vencimento").value ? { vencimento: $("mina-vencimento").value } : {}),
        }),
      }),
    );
    $("minha-assinatura-resultado").textContent = dados.linkPagamento
      ? "Assinatura criada! Abra o link para pagar:"
      : "Assinatura criada!";
    if (dados.linkPagamento) {
      const link = document.createElement("a");
      link.href = dados.linkPagamento;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = " Link de pagamento";
      $("minha-assinatura-resultado").appendChild(link);
    }
    await carregarMinhaAssinatura();
  } catch (e) {
    $("minha-assinatura-erro").textContent = e.message;
  }
});
}
