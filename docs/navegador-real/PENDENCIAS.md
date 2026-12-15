# O que foi provado e o que falta

Situação em 15/12/2026. "Isolado" é um navegador separado, com perfil temporário: no macOS, o
Brave; no Windows, o Chrome for Testing 158.

| Item | macOS | Windows |
|---|---|---|
| Extensão 1.0.0 (marca, popup, cartão na página) | provada em navegador isolado; falta num perfil do dia a dia | não rodou |
| Gestos humanos (mouse, teclas, rolagem) | medidos em 08/12/2026 com a 0.6.0 | medidos em 06/12/2026 com a 0.6.0; tarefa de cerca de 2 h num painel real, sem bloqueio |
| Skill: `preparar`, `abrir`, `acao`, `pausa` | provados em 08/12/2026 | provados em 08/12/2026 |
| Skill: `login` | provado em 04/12/2026 | não rodou |
| Skill: `instalar-extensao` | provado em 08/12/2026 | não rodou |
| Escolha do perfil sem registro (o único com a extensão ligada) | provada em 15/12/2026 | não rodou |
| Instalador e atualizador do canal | provados em 06/12/2026; agendamento por `launchd` não | provados em 06/12/2026 (PowerShell 5.1), com a tarefa agendada |
| MCP `navegador-real`: tarefa inteira e casos de borda | provados em navegador isolado em 15/12/2026 | não rodou |
| Nome do perfil dado pelo agente | provado em navegador isolado em 15/12/2026 | não rodou |

## Falta nos dois sistemas

- O MCP dentro de cada agente (Claude Code, Codex, Antigravity, Cursor, Claude Desktop): protocolo e configuração foram
  testados, mas nenhum deles rodou uma tarefa no Chrome do dia a dia. Para provar:
  `node scripts/conectar-agentes.mjs --<agente>`, conversa nova e uma tarefa leve.
- Upload, download e escolha em lista pelo MCP: passam direto ao `bsk`, sem prova.

Para provar no Windows: `node --test` nos arquivos `integracoes/mcp/*.test.mjs` e, depois, os itens da tabela.

## Base BrowserSkill 0.7.0

A Tencent publicou a 0.7.0 em 14/12/2026, com leitura mais rápida e compacta e consertos. Ela **não** está aqui: a base é
a 0.6.0. A junção simulada em 15/12/2026 deu conflito em `controller.ts`, `background.ts`, `dispatcher.ts`,
`interaction.ts`, `form-capture.ts` e `wxt.config.ts`, e é um trabalho próprio.
