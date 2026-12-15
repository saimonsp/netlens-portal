# NetLens — Portal de Triagem

Portal de triagem para provedor pequeno testar, com poucos chamados reais,
se o cliente consegue enviar sozinho as informações de um problema de
internet pelo celular e se isso ajuda o atendente. Sem IA no diagnóstico:
regras explícitas em `portal/src/diagnostico.ts`.

> Ferramenta de apoio à coleta de informações. Não substitui a análise do provedor.

## Estrutura

| Caminho | Papel |
|---|---|
| `portal/` | Aplicação completa (Cloudflare Workers + D1 + R2 + Static Assets) |
| `CONTINUAR.md` | Handoff de estado, decisões e próximos passos |
| `AGENTS.md` | Instruções rápidas para quem/agente continuar |
| `CHANGELOG.md` | Histórico de mudanças (Keep a Changelog) |

Rodar local, publicar em produção (D1/R2 reais, Access, variáveis) e
limitações estão em [`portal/README.md`](portal/README.md). Roteiro de
teste manual (Android/iPhone, critérios de aceite) em
[`portal/docs/roteiro-teste-manual.md`](portal/docs/roteiro-teste-manual.md).

## Fluxo de trabalho (GitFlow)

- `main` — produção. Só recebe merges de `release/*` e `hotfix/*`; cada release vira tag `vX.Y.Z`.
- `develop` — integração contínua das features.
- `feature/<nome>` — nasce de `develop`, volta para `develop` com merge `--no-ff`.
- `refactor/<nome>` — refatoração sem mudança de comportamento; idem.
- `chore/<nome>` — tarefas de manutenção (limpeza, baseline, ferramentas); idem.
- `release/<versão>` — nasce de `develop`, só ajustes de release; merge em `main` (tag) e de volta em `develop`.
- `hotfix/<nome>` — nasce de `main`, merge em `main` + `develop`.

Changelog atualizado a cada feature/release, na seção correspondente.

> O agente Python antigo do NetLens (raio-X de rede) continua em
> [`saimonsp/netlens`](https://github.com/saimonsp/netlens); este repo é o portal de triagem.
