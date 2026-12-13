# Changelog

Todas as mudanças relevantes deste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Não lançado]

### Adicionado

- _Em preparação: piloto com chamados reais e calibração dos limites de diagnóstico._

## [0.1.0] - 2026-12-13

Primeira versão do portal de triagem (piloto local completo, Etapas 1–5).

### Adicionado

- **Base Cloudflare:** Worker TypeScript + Static Assets, D1 (migrations
  0001–0005), R2 privado para fotos, Cron diário de retenção de 30 dias.
- **Atendente:** criação de chamado (contrato + fibra/rádio + plano opcional),
  link único com token de 256 bits (hash SHA-256 no D1, 48h, um único envio),
  painel protegido local por `DEV_MODE`/produção por Cloudflare Access.
- **Cliente (fluxo guiado):** consentimento com resumo e detalhes, assistente
  que guia uma pergunta por vez (sintoma, luz vermelha LOS, afeta todos,
  desde quando, horário, já reiniciou), fotos opcionais reduzidas no aparelho
  via canvas (JPEG sem EXIF), revisão e envio multipart.
- **Velocidade e rede:** testes opcionais pela lib oficial apontando para o
  próprio Worker (`/__down`, `/__up`, logs desligados), perfil reduzido,
  checagem de ASN (`PROVIDER_ASN`) antes de cada teste.
- **Diagnóstico:** regras puras sem IA (`FIBRA-01`, `APAR-01`, `ENTR-01`,
  `WIFI-01`, `WIFI-02`, `INC-01`; rádio sempre pede conferir a antena),
  limites iniciais 60%/50%/40% em `LIMITES_PADRAO`, resumo e botão de
  WhatsApp exibidos só depois de o chamado ser gravado.
- **Painel em abas com dashboard:** visão geral com chamados em aberto,
  atendimentos realizados (hoje/7 dias), aguardando, expirados, taxa de
  resposta, gráfico de rosca por tecnologia, barras de 7 dias e lista
  “precisam de atenção”; aba Chamados com busca, filtros, lista compacta
  paginada (10/página) e detalhe completo; fechamento com causa real,
  mensagens e “resumo ajudou”; exportação CSV de 37 colunas.
- **Visual:** tema escuro automático + alternador persistido nas duas telas,
  animações demonstrativas leves no guia de ajuda (onde fica a ONU/LOS, como
  tirar a foto, como reiniciar, teste por cabo e Wi-Fi), atalhos de teclado
  no painel (`1`–`3`, `/`, `R`).
- **Docs e testes:** README de publicação em produção, roteiro de teste
  manual com critérios de aceite, 32 testes Vitest (regras, token, resumo/
  WhatsApp, limpeza e fail-closed do painel).

### Segurança

- Token do link guardado só como hash; foto validada por magic bytes JPEG
  (máx. 1 MiB após redução) e servida apenas pela rota do atendente
  (`private, no-store`); API do atendente fail-closed sem Cloudflare Access
  e sem `DEV_MODE`; nenhum IP completo é guardado (só o ASN do teste).

[Não lançado]: https://github.com/saimonsp/netlens-portal/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/saimonsp/netlens-portal/releases/tag/v0.1.0
