// Helpers de UI compartilhados pelos módulos da tela de atendimento.
export const $ = (id) => document.getElementById(id);

export function formatarData(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

export async function lerJson(resposta) {
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new Error(corpo.erro || `Erro ${resposta.status} ao falar com o servidor.`);
  }
  return corpo;
}
