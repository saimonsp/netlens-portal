# Teste de usabilidade — NetLens

Roteiro para validar o painel, o registro de campo e o portal do cliente
com **pessoas reais** (atendentes, técnicos e o administrador do
provedor) antes do piloto. 30–40 minutos por participante.

## 1. Preparação

- Participantes: 3 a 5 pessoas que vão usar o sistema no dia a dia
  (atendente, técnico de campo, administrador). Não explique antes as
  telas: o teste mede a primeira impressão.
- Ambiente: servidor local ou produção com **dados de amostra**
  (`portal/scripts/seed-local.sql` no banco local). Dê ao participante
  um contrato de teste (ex.: `1002`) e um usuário de amostra.
- Papéis: um **mediador** (lê as tarefas, não ensina) e um **observador**
  (anota tempos, erros e falas).
- Aparelhos: computador para o painel e celular para o /campo (o
  participante técnico pode usar o próprio celular).
- Consentimento: avise que o produto é o que está sendo testado, não a
  pessoa, e que pode desistir a qualquer momento. Peça autorização para
  anotar (sem gravar tela se não for necessário).

## 2. Regras do mediador

1. Leia a tarefa **exatamente** como está escrita; não explique o
   caminho.
2. Se a pessoa travar: espere 30 s, responda com uma contra-pergunta
   ("o que você esperava encontrar aqui?") e só dê a resposta como
   último recurso — anote quando precisou de ajuda.
3. Peça para pensar em voz alta ("vá falando o que você está procurando").
4. Nunca diga "está errado"; o comportamento observado é o dado.

## 3. Tarefas

| # | Tarefa (ler ao participante) | Tela | Critério de sucesso |
|---|---|---|---|
| 1 | "Um cliente ligou dizendo que a internet caiu. Abra o atendimento para o contrato **1002** e deixe o link pronto para enviar ao cliente." | Painel → Novo chamado | Chamado criado e link gerado, sem ajuda |
| 2 | "Encontre o chamado do contrato 1002 que está aberto e descubra o que o diagnóstico sugeriu." | Chamados → detalhe | Abre o chamado certo e lê o diagnóstico |
| 3 | "Agende uma visita técnica para amanhã de manhã e, se precisar, reagende para depois de amanhã." | Agenda | Agenda e reagenda, vendo o motivo registrado |
| 4 | "Você é o técnico: no celular, registre o atendimento do contrato **1003** como realizado, com sinal antes/depois, mesmo sem internet." | /campo | Registro salvo no aparelho; sincroniza quando a rede volta |
| 5 | "Como administrador, cadastre a categoria **Rede › Fibra Ótica** e um novo atendente para a sua equipe." | Admin (categorias/usuários) | Cadastra os dois itens e vê na lista |

Tarefa extra opcional (se o participante for administrador do provedor):

| 6 | "Veja quanto custa o seu plano e como pagar a mensalidade." | Minha assinatura | Encontra valor, status e a forma de pagamento |

## 4. Folha de observação (uma por participante)

| Tarefa | Concluiu? (sim / com ajuda / não) | Tempo | Erros / dúvidas | Fala marcante |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |

## 5. Perguntas finais (5 minutos)

1. O que foi mais fácil? E mais difícil?
2. Teve algum momento em que você não sabia onde clicar?
3. As palavras nas telas combinaram com o seu dia a dia? Alguma não
   fez sentido?
4. Você confiaria no diagnóstico e no resumo que o sistema dá?
5. Se pudesse mudar uma coisa, qual seria?
6. De 0 a 10, quanto você recomendaria o sistema para outro
   atendente? Por quê?

## 6. Consolidação

- Uma semana depois, agrupe as anotações por **tarefa** e por
  **severidade**:
  - **Bloqueante** — não concluiu sem ajuda → corrigir antes do piloto;
  - **Fricção** — concluiu, mas com erro/retrabalho → avaliar;
  - **Sugestão** — preferência ou ideia → backlog.
- Leve os itens bloqueantes para a seção 7 do
  [`plano-saas.md`](plano-saas.md) e abra ajustes como releases
  pequenas (cada correção com teste quando possível).
