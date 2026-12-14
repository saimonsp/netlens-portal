# Simulação de operação — provedor fictício (guardado para análise posterior)

> Registro da simulação executada em 2026-12-13 via API real do NetLens
> (servidor local, banco limpo). A análise completa (insights administrativos,
> custos, lacunas e roadmap) foi adiada a pedido do usuário; este arquivo
> guarda metodologia e números-chave para retomar sem rerodar tudo.
> Dados brutos: `docs/simulacao-provedor-dados/sim_resultado.json` e
> `sim_chamados.csv` (CSV de 37 colunas exportado pelo painel).

## Premissa operacional simulada

- Provedor fictício ("NetVale"): ~4.800 assinantes, 82% fibra / 18% rádio,
  3 atendentes N1. Planos: fibra 200/300/500 Mbps, rádio 20/35 Mbps.
- 46 chamados criados pela API do atendente; 40 submetidos pelo "cliente"
  (multipart: sintomas + testes JSON + foto JPEG mínima em 19 casos);
  6 não submetidos (3 aguardando, 3 expirados via `token_expira_em` no passado).
- Datas espalhadas nos últimos 7 dias (UPDATE no D1 local) para exercitar
  o dashboard. Contratos repetidos propositais: `77812` e `90210` (2× cada).
- Divergências diagnóstico×causa real foram desenhadas de propósito
  (ex.: precedência APAR-01 mascarando ENTR-01; limite rígido de 60% em E05).
- Bordas testadas: consentimento recusado → 400 e nada gravado (`aguardando`,
  sem submissão); reenvio no mesmo link → 409; token inválido → 404 genérico;
  foto servida só pela rota do atendente (`private, no-store`, 200).
  Os 2 chamados de borda (BORDA1/BORDA2) estão no CSV total (48 linhas),
  fora das métricas abaixo.

## Números-chave (40 submetidos)

| Métrica | Valor |
|---|---|
| Diagnóstico = causa real | 20/40 (50%) |
| Acurácia excluindo INC-01 | 20/30 (67%) |
| Acerto por confiança | alta 16/22 (73%) · média 3/6 (50%) · baixa 1/12 (8%) |
| Distribuição do diagnóstico | INC-01 10 · WIFI-02 10 · WIFI-01 6 · APAR-01 6 · FIBRA-01 4 · ENTR-01 4 |
| Causa real | outra 11 (27,5% — inclui sinal de rádio, sem código próprio) · WIFI-02 8 · WIFI-01 6 · ENTR-01 5 · APAR-01 5 · FIBRA-01 3 · não identificada 2 |
| Resumo ajudou | sim 20 (50%) · parcial 11 (27,5%) · não 9 (22,5%) |
| Mensagens (com NetLens) | média 4,22/chamado (169 total) · ajudou=sim 2,6 · parcial 5,0 · não 6,9 |
| Evidência | com foto 19/40 · com teste por cabo 20/40 · sem nenhum teste 8/40 · fora da rede 1 (4G) |
| Sintoma | lenta 24 · caindo 9 · um_aparelho 4 · sem_internet 3 |
| Horário | noite 17/40 (pico) · qualquer 9 · manhã 7 · tarde 6 · madrugada 1 |
| Desde quando | hoje 11 · ontem 11 · há mais tempo 10 (crônico) |

## Achados já evidenciados (detalhar depois)

1. Não existe código para "sinal da antena" no rádio: 6 chamados de rádio
   caíram em INC-01 + passo genérico e fecharam como causa `outra`.
2. Precedência APAR-01 > ENTR-01 erra quando o cabo também vai mal (caso A04).
3. Limiar rígido de 60% vira INC-01 a 60,0% exatos do plano (caso E05).
4. Dashboard atual só usa a lista (status/tecnologia/datas): não enxerga
   diagnóstico, causa real, mensagens, INC-01, % com cabo/foto, reincidência
   nem horário — tudo só no CSV/D1. A lista também está limitada a 200.
5. Retenção de 30 dias apaga o histórico necessário para tendência/reincidência.

## Rerodada v2 (2026-12-13, após as melhorias — banco zerado)

Banco apagado e remigrado (0001–0007); mesma massa de 46 chamados/40 envios,
agora com bairro (Centro/Jardim Paulista/Vila Nova), prioridades,
responsável em parte dos chamados e 2 enviados abertos (E04/C05) para
exercitar SLA. Resultados com as regras novas:

- **Acurácia geral 69,2%** (27/39 no analytics, incl. caso de borda;
  26/38 só nos fechados da simulação) — era 50% na v1.
- Fibra: 17/26 (65%), INC-01 = 3. **Rádio: 9/12 (75%), INC-01 = 0** —
  os 6 casos de sinal viraram **RADIO-01 corretos** (eram INC-01/`outra`).
- A04 (um aparelho + cabo ruim) → ENTR-01 correto; E05 (60,0% exatos) →
  ENTR-01 correto. Precisões: ENTR-01 80%, FIBRA-01 75%, APAR-01 80%*.
- Mensagens médias (fechados): 4,32 · ajudou: sim 18, parcial 11, não 9.
- Verificado ao vivo: lista com `temFotos` (19), CSV 41 colunas, analytics
  com `sla.atrasados=2`, atribuição recalculando prazo, status do cliente
  (inclusive após expirar o token de chamado já enviado) e **webhook**
  entregando o payload `chamado_enviado` num receptor local.
- `npm test` 38/38 · typecheck limpo. Dados brutos v2 substituíram os da v1
  em `simulacao-provedor-dados/` (script v2 incluso).

*APAR-01 5 diagnosticados/4 acertos nos fechados da simulação.

## Como rerodar / limpar

- Rerodar: `./parar.sh`, apagar `.wrangler/state`, `./iniciar.sh`, depois
  `python3 /tmp/opencode/simulacao_netlens.py` (script pode não persistir;
  os dados brutos acima permitem reanalisar sem rerodar).
- Banco local atual contém esta simulação (48 chamados no CSV total).
