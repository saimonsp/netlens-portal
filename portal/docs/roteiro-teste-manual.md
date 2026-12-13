# Roteiro de teste manual — piloto NetLens

Objetivo: testar em cerca de 10 chamados reais se o cliente envia sozinho as
informações pelo celular e se isso ajuda o atendente. Marque cada item e
anote os problemas encontrados. Ao final de cada chamado, preencha no
painel do atendente: causa real, número de mensagens trocadas e se o resumo
ajudou (sim / em parte / não).

## Preparação

- [ ] App rodando (local: `npm run dev`, <http://localhost:8899>) ou publicado.
- [ ] Um celular Android e um iPhone disponíveis para testar.
- [ ] Um computador com cabo de rede para o teste por cabo (item a).
- [ ] Cronômetro para medir o tempo do cliente (meta: concluir em até 5 min).

## Fluxo do atendente

1. Abra `/atendimento` e crie um chamado de teste (contrato fictício, fibra, plano 300).
2. Copie o link gerado e confira: protocolo `NL-…` e validade de 48h.
3. Crie também um chamado de rádio para comparar o diagnóstico depois.

## Fluxo do cliente (link, no celular)

Cronometre a partir do item 1.

1. **Consentimento:** leia o texto. Toque em recusar uma vez e confirme que
   a mensagem diz que nada foi coletado. Volte e aceite.
2. **Sintomas:** responda sintoma, desde quando, horário, se afeta todos,
   se já reiniciou e se há luz vermelha (LOS) na ONU. Tente avançar sem
   responder uma pergunta e confirme que o formulário bloqueia.
3. **Fotos:** confirme o aviso “não fotografe etiquetas com senha”. Tire a
   foto da ONU; remova e tire de novo. Pule a foto do roteador. Confira a
   prévia reduzida e o tamanho exibido.
4. **Testes de velocidade (opcionais):**
   - a) Abra **este mesmo link no computador** ligado por cabo no roteador e rode o teste a.
   - b) No celular, ao lado do roteador no Wi-Fi, rode o teste b.
   - c) No cômodo com problema, rode o teste c.
   - Confira o aviso de franquia antes de cada medição e o resultado
     (download, upload, latência e jitter) ao final.
   - Remova um resultado e refaça para confirmar os dois botões.
5. **Conferência:** confira o resumo (respostas, fotos e testes). Volte aos
   testes e avance de novo.
6. **Envio:** toque em “Enviar ao atendimento”. Devem aparecer protocolo,
   diagnóstico inicial automático e o botão do WhatsApp (ou o aviso, se o
   número não estiver configurado). Feche o WhatsApp **sem enviar** e
   confirme no painel que o chamado já está gravado como `enviado`.
7. Anote: tempo total, precisou de ajuda?, o que travou?

## Cenários de diagnóstico esperados

Envie chamados de teste com estes valores e confira o código na tela do
cliente e no detalhe do atendente:

| # | Cenário | Esperado |
|---|---|---|
| 1 | Fibra, luz vermelha LOS = sim | `FIBRA-01`, confiança alta |
| 2 | Sintoma “um aparelho só” (ou “não afeta todos”) | `APAR-01` |
| 3 | Cabo 100 Mbps, plano 300 Mbps | `ENTR-01`, confiança alta |
| 4 | Cabo 280, Wi-Fi ao lado 100 | `WIFI-01`, confiança alta |
| 5 | Cabo 280, ao lado 200, cômodo 60 | `WIFI-02`, confiança alta |
| 6 | Ao lado 200, cômodo 60, **sem** teste por cabo | `WIFI-02`, confiança **média** |
| 7 | Sem nenhum teste de velocidade | `INC-01` (inconclusivo é válido) |
| 8 | Rádio, qualquer cenário acima | passo “conferir o sinal da antena no sistema do provedor” |

## Casos especiais

- [ ] **Token alterado:** mude um caractere do fim do link → página genérica
      “Link inválido ou expirado”, sem mostrar nada do chamado.
- [ ] **Link expirado:** após 48h o link não funciona. (Não é preciso
      esperar: em ambiente local dá para adiantar `token_expira_em` no D1
      de teste e recarregar a página.)
- [ ] **Sem internet em casa (dados móveis):** com o sintoma “sem internet”,
      a etapa de testes deve recomendar pular. Envie só com respostas e
      foto, sem medir.
- [ ] **Pular tudo:** pule fotos e testes e envie mesmo assim — deve gravar
      e gerar `INC-01`.
- [ ] **Fora da rede do provedor:** com os dados móveis (fora do Wi-Fi),
      inicie um teste e confirme o aviso para ligar o Wi-Fi e a marcação
      “fora da rede do provedor” no resultado (cuidado com a franquia).
- [ ] **Foto no iPhone:** tire uma foto na vertical e confira a orientação
      da prévia e da foto no painel. Anote se sair torta.
- [ ] **Reenvio:** tente enviar de novo com o mesmo link depois de enviado →
      mensagem de que o chamado já foi enviado.

## Painel do atendente

1. Abra o detalhe de um chamado enviado: respostas, testes, diagnóstico e
   miniaturas das fotos devem estar visíveis.
2. Preencha o fechamento (causa real, nº de mensagens, resumo ajudou) e
   salve. Confira que o status virou `fechado` na lista e que salvar de
   novo atualiza em vez de duplicar.
3. Exporte o CSV e abra numa planilha: uma linha por chamado, colunas de
   testes/diagnóstico preenchidas, vírgulas dentro de textos não quebram
   as colunas.

## Exclusão automática (só ambiente local)

1. Crie e envie um chamado de teste com uma foto (ambiente local).
2. Envelheça o registro no D1 local:

   ```bash
   npx wrangler d1 execute netlens-portal --local \
     --command "UPDATE chamados SET criado_em='2020-01-01T00:00:00.000Z' WHERE codigo_contrato='<seu codigo de teste>';"
   ```

3. Dispare o Cron local:

   ```bash
   curl http://localhost:8899/cdn-cgi/local/scheduled
   ```

4. Confira que o chamado sumiu da lista, o detalhe retorna “não encontrado”
   e a foto não é mais servida. Chamados recentes devem continuar.

## Registro do piloto (10 chamados)

Para cada chamado real, anote: data, tecnologia, tempo do cliente, concluiu
sozinho? (sim/não), precisou de ajuda em quê?, causa real, nº de mensagens,
resumo ajudou? (sim/em parte/não), diagnóstico automático bateu com a causa
real? Observações.

## Critérios de aceite do piloto

- Cliente conclui o fluxo no celular (Android e iPhone) em até 5 minutos.
- Atendente vê resumo, evidências e foto no detalhe.
- Recusar o consentimento não grava dado algum do cliente.
- Link expirado ou inválido não mostra nada.
- `npm test` verde (todas as regras com testes passando).
