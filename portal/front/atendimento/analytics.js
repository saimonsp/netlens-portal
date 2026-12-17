// Inteligência operacional: painel de analytics agregado no servidor.
import { $, lerJson } from "./ui.js";

// ---- Inteligência operacional (agregado no servidor) ----
function pctTexto(valor) {
  return valor === null || valor === undefined ? "—" : `${valor}%`;
}

function preencherAnalytics(d) {
  // KPIs do topo vêm do servidor (todos os chamados do tenant), não da
  // lista buscada no cliente (limitada aos 200 mais recentes).
  if (typeof d.total === "number" && d.porStatus) {
    const ps = d.porStatus;
    const aguardando = ps.aguardando || 0;
    const expirado = ps.expirado || 0;
    const enviado = ps.enviado || 0;
    const fechado = ps.fechado || 0;
    $("met-total").textContent = String(d.total);
    $("met-abertos").textContent = String(
      aguardando + expirado + enviado + (ps.pendente_cliente || 0) + (ps.resolvido || 0),
    );
    $("met-realizados").textContent = String(fechado);
    $("met-aguardando").textContent = String(aguardando);
    $("met-expirado").textContent = String(expirado);
    $("met-enviado").textContent = String(enviado);
    $("met-abertos-sub").textContent = `${aguardando} aguardando · ${enviado + (ps.resolvido || 0)} para fechar`;
    $("met-taxa").textContent =
      d.total === 0 ? "—" : `${Math.round(((enviado + fechado) / d.total) * 100)}%`;
    const badgeAba2 = $("aba-badge-chamados");
    if (badgeAba2) {
      badgeAba2.hidden = enviado + (ps.resolvido || 0) === 0;
      badgeAba2.textContent = String(enviado + (ps.resolvido || 0));
    }
    const fibraT = d.porTecnologia && d.porTecnologia.fibra ? d.porTecnologia.fibra.total : 0;
    const radioT = d.porTecnologia && d.porTecnologia.radio ? d.porTecnologia.radio.total : 0;
    if (d.total > 0 && fibraT + radioT > 0) {
      const circunferencia = 2 * Math.PI * 52;
      const fracaoFibra = fibraT / d.total;
      const fracaoRadio = radioT / d.total;
      $("donut-fibra").setAttribute("stroke-dasharray", `${fracaoFibra * circunferencia} ${circunferencia}`);
      $("donut-radio").setAttribute("stroke-dasharray", `${fracaoRadio * circunferencia} ${circunferencia}`);
      $("donut-radio").setAttribute("stroke-dashoffset", String(-fracaoFibra * circunferencia));
      $("dist-fibra").textContent = `Fibra: ${fibraT}`;
      $("dist-radio").textContent = `Rádio: ${radioT}`;
      $("dist-fibra-pct").textContent = `${Math.round(fracaoFibra * 100)}%`;
      $("dist-radio-pct").textContent = `${Math.round(fracaoRadio * 100)}%`;
    }
  }
  const sub = d.chamadosComSubmissao || 0;
  const incN = (d.diagnostico && d.diagnostico["INC-01"]) || 0;
  $("an-inc").textContent = sub ? `${Math.round((incN / sub) * 100)}% (${incN}/${sub})` : "—";
  $("an-acuracia").textContent = pctTexto(d.acuracia && d.acuracia.semInc01 ? d.acuracia.semInc01.pct : null);
  $("an-acuracia-geral").textContent = pctTexto(d.acuracia && d.acuracia.geral ? d.acuracia.geral.pct : null);
  $("an-cabo").textContent = pctTexto(d.evidencia ? d.evidencia.comTesteCaboPct : null);
  $("an-foto").textContent = pctTexto(d.evidencia ? d.evidencia.comFotoPct : null);
  $("an-reinc").textContent = `${d.reincidencia ? d.reincidencia.contratosRepetidos : 0}`;
  const horas = (v) => (v === null || v === undefined ? "—" : `${v} h`);
  const ajudouSim = d.mensagens && d.mensagens.porResumoAjudou && d.mensagens.porResumoAjudou.sim
    ? d.mensagens.porResumoAjudou.sim.total : 0;
  const ajudouPct = d.mensagens && d.mensagens.fechados
    ? `${Math.round((ajudouSim / d.mensagens.fechados) * 100)}%` : "—";
  $("an-tempos").textContent =
    `Tempo médio até o cliente enviar: ${horas(d.temposHoras ? d.temposHoras.linkAteEnvio : null)}` +
    ` · envio→fechamento: ${horas(d.temposHoras ? d.temposHoras.envioAteFechamento : null)}` +
    ` · mensagens por chamado fechado: ${d.mensagens && d.mensagens.media !== null ? d.mensagens.media : "—"}` +
    ` · resumo ajudou (sim): ${ajudouPct}` +
    ` · em atraso de SLA: ${d.sla ? d.sla.atrasados : "—"}`;
  $("an-bairros").textContent = d.bairros && d.bairros.length
    ? `Bairros com mais chamados: ${d.bairros.map((b) => `${b.bairro} (${b.total})`).join(" · ")}`
    : "Sem bairro informado nos chamados.";
}

export async function carregarAnalytics() {
  try {
    const dados = await lerJson(await fetch("/atendimento/api/analytics"));
    preencherAnalytics(dados);
  } catch (e) { /* o painel segue com os indicadores básicos da lista */ }
}

