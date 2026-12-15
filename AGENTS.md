# Extensão Bravelo: regras para quem muda o código

Fork da extensão BrowserSkill (Tencent, MIT). A base entra por junção; o que é nosso fica por cima dela.

- **Gestos de pessoa vêm primeiro.** Toda ação que chega à página (clique, tecla, rolagem, arrastar, envio de arquivo)
  recebe `human` em `apps/extension/src/tools/dispatcher.ts`. `human-gestures.test.ts` confere todas.
- **Novidade da base passa por esse filtro.** Entra o que conserta ou acelera sem deixar rastro de robô; o resto é
  adaptado ou fica de fora, com o motivo em
  [PENDENCIAS.md](docs/navegador-real/PENDENCIAS.md#base-browserskill-070).
- **Nada nosso roda no mundo da página.** Scripts internos usam o mundo isolado; a página não pode perceber a extensão.
- **Versões.** Em `apps/extension/package.json`, `version` é a da base (o `bsk` confere) e `braveloVersion` é a nossa.
- **Teste de navegador** só com perfil temporário, sem janela e na porta 52899, nunca no navegador da pessoa.
- **Nada pessoal no repositório:** ele é público. Nome de pessoa, conta, loja, e-mail pessoal ou caminho de máquina não
  entram em arquivo nem em commit. Os commits saem com o e-mail da empresa, `dev@bravelo.com.br`.

Comandos, pastas e junção da base: [README](README.md#desenvolver). O guia de desenvolvimento da Tencent
([AGENTS-BrowserSkill.md](docs/upstream/AGENTS-BrowserSkill.md)) serve de consulta, não de regra.
