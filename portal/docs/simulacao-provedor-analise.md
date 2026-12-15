# Análise da simulação de operação do NetLens (provedor fictício)

> Complementa `simulacao-provedor.md`. Simulação via API real em 2026-12-13:
> 46 chamados criados (40 submetidos), provedor fictício de ~4.800 assinantes
> (82% fibra / 18% rádio, 3 atendentes N1). Custos são **premissas explícitas**
> para dimensionar ordem de grandeza, não dados de cliente real.

## 1. Resultado do diagnóstico automático

| Corte | Resultado |
|---|---|
| Acerto geral (diag = causa real) | 20/40 = **50%** |
| Excluindo INC-01 | 20/30 = **67%** |
| Fibra (28) / Rádio (12) | **61%** / **25%** |
| INC-01 | fibra 4/28 (14%) · **rádio 6/12 (50%)** |
| Precisão por código | FIBRA-01 75% · ENTR-01 75% · APAR-01 67% · WIFI-01 67% · WIFI-02 60% |
| Confiança alta / média / baixa | 73% (16/22) · 50% (3/6) · 8% (1/12) |
| Com teste por cabo / sem cabo | acerto **65% vs 35%** · mensagens 3,45 vs 5,0 |
| INC-01 vs demais | mensagens **6,6 vs 3,43** (≈2× o custo de atendimento) |

Erros que importamam:

- **Precedência perigosa (caso A04):** sintoma "um aparelho" + cabo ruim
  (80/300) caiu em APAR-01 (media), mas a causa real era ENTR-01 do provedor.
  Regra atual testa APAR-01 antes de ENTR-01 (`src/diagnostico.ts:126-181`).
- **Corte seco (caso E05):** cabo a exatos 60% do plano não dispara ENTR-01
  (`<` estrito) e vira INC-01, embora a causa real fosse ENTR-01.
- **Rádio sem representação:** 8 de 11 causas reais `outra` são sinal de
  antena de rádio. Não há código RADIO/sinal nas regras nem no fechamento;
  o caso cai em INC-01 + passo genérico "conferir o sinal da antena".
- WIFI-02 é o diagnóstico mais frequente (10) e o de menor precisão (60%):
  cobertura é o problema nº 1, mas parte era roteador fraco ou aparelho.

## 2. Problemas mais comuns (causa real, 40 submetidos)

1. **Cobertura Wi-Fi no cômodo (WIFI-02): 8** — maior volume.
2. **Roteador/interferência (WIFI-01): 6.**
3. **Sinal de rádio/antena (`outra` de rádio): 8** — invisível hoje no painel.
4. Aparelho único (APAR-01): 5. Fibra/LOS (FIBRA-01): 3 (+1 `outra`).
5. Provedor/ONU/roteador (ENTR-01): 5.
6. **Crônicos:** 10/40 "há mais tempo" — chamados que voltam/não resolvem.
7. **Pico à noite:** 17/40 (42,5%) — dimensionar escala N1 noturna.
8. **Reincidentes:** contratos `77812` e `90210` repetidos — hoje o painel
   não sinaliza que é o mesmo cliente de novo.
9. **Abandono:** 3/46 links expirados sem envio (6,5%).

Sintomas: lenta 24, caindo 9, um aparelho 4, sem internet 3.

## 3. Ganhos e redução de custo operacional (modelo com premissas)

Premissas: atendente carregado R$ 30/h (R$ 0,50/min); ~1,5 min/mensagem
(R$ 0,75/msg); sem NetLens a coleta completa levaria ~11 mensagens/chamado;
visita técnica R$ 190.

- **Triagem:** 11 msgs (R$ 8,25) → 4,22 msgs medidas (R$ 3,17):
  **economia ≈ R$ 5,08/chamado**. Em 180 chamados/mês ≈ **R$ 916/mês**.
  O ganho some nos INC-01 (6,6 msgs) e se concentra onde há teste por cabo.
- **Visitas evitadas:** causas APAR/WIFI corretas remotamente resolvíveis
  somam 14; resolvendo remotamente 50–90% sem visita = **7–13 visitas/40
  chamados (R$ 1.330–2.470 por lote de 40)**. Em 180/mês: **R$ 6–11 mil/mês
  (teto; confirmar em piloto real)**.
- **Padronização:** todo chamado chega com sintoma, LOS, reiniciou, foto e
  até 3 velocidades — fim da coleta pergunta a pergunta no WhatsApp.
- **Roteamento:** diagnóstico de confiança alta acerta 73%: serve para
  separar "mandar técnico" de "orientar à distância" antes do despacho.
- **Reivindicação evitada:** cabo bom + Wi-Fi ruim documentado reduz
  discussão "a internet do provedor está lenta" sem prova.
- Infraestrutura: Cloudflare free tier no volume do piloto (README).

Alavancas práticas de custo, em ordem:

1. **Empurrar o teste por cabo** (pré-instrução antes do link): é o maior
   divisor de acurácia (65% vs 35%) e de mensagens (3,45 vs 5,0).
2. **Protocolo remoto obrigatório p/ WIFI-02/APAR-01** antes de despachar.
3. **Fila separada p/ crônicos e reincidentes** (N2, não N1 de novo).
4. **Atacar o INC-01 de rádio** com dado de sinal da CPE (hoje 50% dos rádios).
5. Escala/base noturna p/ o pico das 42,5% das demandas.

## 4. Insights que faltam no painel da administração

Hoje o dashboard (`renderizarDashboard`, client-side) só enxerga a lista:
status, tecnologia, datas e contagem — máx. 200 itens
(`src/atendimento.ts:157-162`). Abrir o painel **não mostra**:

Já coletado no banco, só falta agregar (endpoint server-side):

- taxa de INC-01 e acurácia diagnóstico×causa real (por código/confiança);
- % com teste por cabo, % com foto, % fora da rede, % LOS;
- distribuição de sintoma, horário (pico) e "desde quando" (crônicos);
- mensagens economizadas e "o resumo ajudou" (gestão do N1);
- reincidência por contrato; tempo link→envio e envio→fechamento;
- problemas por tecnologia **e por plano** (plano hoje digitado à mão).

Precisa campo/integração nova:

- **Bairro/região** — sem isso é impossível achar bolsão de LOS/queda;
- sinal da CPE rádio / nível PON (integração NMS);
- atendente responsável, prioridade e SLA (Access só autentica, não registra);
- plano vindo do ERP/CRM do provedor (hoje manual; erro anula o ENTR-01).

## 5. O que falta para melhorar e comercializar

**P0 — sair do piloto:**
- Publicar em produção (hoje só local: `wrangler not logged in`,
  `database_id` placeholder, `PROVIDER_ASN=0`, WhatsApp vazio — ver README).
- Roteiro manual Android/iPhone + ~10 chamados reais p/ calibrar 60/50/40%.
- Endpoint de analytics server-side (sem ele o painel ignora diagnóstico,
  causa real e mensagens; e para no item 200).

**P1 — operação de verdade:**
- Código de sinal de rádio nas regras e no fechamento; rever precedência
  APAR-01×ENTR-01 e a zona cinzenta dos limiares (60,0% exatos).
- Notificação fora do navegador (e-mail/webhook/WhatsApp API): o alerta com
  som novo só funciona com a aba do painel aberta.
- Acompanhamento do cliente pós-envio; prioridade/SLA/atendente responsável.
- Campo bairro + reincidência destacada no painel; plano via ERP.

**P2 — escala comercial:**
- Multi-provedor (hoje nome/ASN/WhatsApp são vars únicos; "Provedor Teste"
  fixo nas telas) e branding por provedor.
- Múltiplos ASNs; servidor de velocidade na rede do provedor (hoje mede
  até a borda Cloudflare — `src/medicao.ts`).
- Retenção configurável: 30 dias apaga o histórico de tendência/reincidência
  (agregados anonimizados poderiam ficar).
- Integrações (IXC/MkAuth/HubSoft ou API/webhooks), relatórios gerenciais,
  auditoria de acesso, paginação server-side.

**Limitações desta simulação:** velocidades locais são loopback (não
diagnósticas); fotos de 283 bytes só validam o fluxo; ASN real só existe em
produção; mensagens/custos são premissas desenhadas, não medidas de campo;
tempo do cliente (meta ≤5 min) não foi medido — depende do roteiro manual.
