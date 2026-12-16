# O que foi provado e o que falta

Situação em 15/12/2026. "Isolado" é um navegador separado, com perfil temporário: no macOS, o
Brave; no Windows, o Chrome for Testing 158.

| Item | macOS | Windows |
|---|---|---|
| Extensão 1.1.0 (base 0.7.0) com o `bsk` 0.6.0 | provada em navegador isolado; falta num perfil do dia a dia | não rodou |
| Gestos humanos (mouse, teclas, rolagem) | medidos em 08/12/2026 com a 0.6.0 | medidos em 06/12/2026 com a 0.6.0; tarefa de cerca de 2 h num painel real, sem bloqueio |
| Gestos no envio de arquivo, nas teclas soltas e no arrastar | medidos em navegador isolado em 15/12/2026 | não rodou |
| Skill: `preparar`, `abrir`, `acao`, `pausa` | provados em 08/12/2026 | provados em 08/12/2026 |
| Skill: `login` | provado em 04/12/2026 | não rodou |
| Skill: `instalar-extensao` | provado em 08/12/2026 | não rodou |
| Escolha do perfil sem registro (o único com a extensão ligada) | provada em 15/12/2026 | não rodou |
| Instalador e atualizador do canal | provados em 06/12/2026; agendamento por `launchd` não | provados em 06/12/2026 (PowerShell 5.1), com a tarefa agendada |
| MCP `navegador-real`: tarefa inteira e casos de borda | provados em navegador isolado em 15/12/2026 | não rodou |
| MCP: clique que a página demora a atender, clique que abre outra aba e caixa de seleção que é só desenho | provados em navegador isolado em 15/12/2026 | não rodou |
| Janela nasce escondida e do tamanho da tela; volta a se esconder quando um clique abre outra aba | provado no Chrome do dia a dia em 15/12/2026; a tela volta em cerca de 1 s | não rodou |
| Nome do perfil dado pelo agente | provado em navegador isolado em 15/12/2026 | não rodou |

## Falta nos dois sistemas

- O MCP dentro de cada agente (Claude Code, Codex, Antigravity, Cursor, Claude Desktop): protocolo e configuração foram
  testados, mas nenhum deles rodou uma tarefa no Chrome do dia a dia. Para provar:
  `node scripts/conectar-agentes.mjs --<agente>`, conversa nova e uma tarefa leve.
- Download e escolha em lista pelo MCP: passam direto ao `bsk`, sem prova. O envio de foto foi provado pelo MCP, numa
  página de teste.

Para provar no Windows: `node --test` nos arquivos `integracoes/mcp/*.test.mjs` e, depois, os itens da tabela.

## Faltas conhecidas na leitura da página

- Ícone de ajuda ("?") que só abre a explicação com o mouse em cima: num painel real não apareceu na leitura, e o agente
  ficou sem a regra. Falta ler aquela página para achar a causa.
- Caixa de seleção que é só desenho: a leitura avisa que o estado é desconhecido e pede a imagem. Não descobre o estado.

## Base BrowserSkill 0.7.0

Junção de 15/12/2026. Cada novidade passou por duas perguntas: melhora o trabalho do agente? Mantém os gestos de pessoa?

| Novidade | Decisão | Por quê |
|---|---|---|
| Preencher editor de texto rico (legenda, comentário) pelo caminho do próprio editor | entrou | antes o texto mudava na tela e o editor guardava o antigo; some também um evento falso que a página via |
| Editor com palavra em negrito continua sendo um campo | entrou | virava uma porção de botões, e o agente não achava onde escrever |
| Clique tolera o botão que se mexe até 8 px com o mouse em cima | entrou | o nosso mouse chega devagar, então a animação acontece sempre; antes o clique podia ser recusado |
| Menu que só aparece com o mouse em cima volta à leitura | entrou | a leitura dizia "nada mudou" |
| Shift com tecla digita o caractere certo | entrou | `Shift+a` saía `a` |
| Leitura da página em paralelo e sem esperas repetidas | entrou | mais rápida, sem tocar na página |
| Tabela desenhada em duas partes (cabeçalho e corpo) lida como uma | entrou | comum em painel de loja |
| Código, cartão ou senha nova não aparece no nome da célula | entrou | vazava para o texto que o agente lê |
| Navegação e página pesada com prazo, sem travar a tarefa | entrou | quadro escondido travado segurava tudo |
| Aba que a pessoa abre na janela do agente fica lá, e o agente não mexe nela | entrou | antes era levada para outra janela |
| Aviso claro quando falta a chave de acesso a arquivos | adaptado | o nosso MCP diz ao agente o que pedir e não repete à toa |
| Página que estoura o prazo deixa de contar como aberta | adaptado | o conserto deles fica no `bsk` 0.7.0; o nosso MCP agora confere por conta própria |
| Envio de arquivo, tecla solta e arrastar | adaptado | na base são instantâneos e em linha reta; aqui ganharam o ritmo de pessoa |
| Leitura compacta (`compact`) | fora | o nosso MCP já devolve só o que mudou |
| Clique sem esperar aba nova (`no_popup_tracking`) | fora | economiza cerca de 100 ms e perde a aba que o clique abriu |
| Firefox | fora | sem o modo especial dele, clique e tecla são eventos falsos, que a página reconhece |
| Skill da Tencent | fora | não trata de gestos de pessoa; segue a nossa |

O `bsk` 0.7.0 existe e não foi testado aqui. O 0.6.0 funciona com esta extensão e segue recomendado. O que o 0.7.0 traria
no Chrome: fila para tarefas pesadas ao mesmo tempo e registro mais seguro das ações enviadas.
