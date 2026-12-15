# Integração com agentes de IA

A extensão conversa com o serviço local `bsk` (porta 52800). Qualquer agente que fale com o `bsk` usa o navegador real
do usuário, com tudo o que a extensão Bravelo faz (entrada humana, scripts isolados, disjuntor de antirrobô). Precisa do
`bsk` e do Chrome **na mesma máquina** do agente; não serve para agentes só na nuvem (claude.ai no navegador ou no
celular).

| Agente | Como liga | Comando |
|---|---|---|
| **Claude Code** | MCP `navegador-real` e skill ligada à pasta `integracoes/skill` | `node scripts/conectar-agentes.mjs --claude-code` |
| **Codex** | MCP `navegador-real` e skill ligada | `node scripts/conectar-agentes.mjs --codex` |
| **Cursor** | MCP `navegador-real` e skill ligada | `node scripts/conectar-agentes.mjs --cursor` |
| **Outro agente com pasta de skills** | skill ligada | `node scripts/nr-skill.mjs ligar --pasta <pasta de skills>` |
| **Qualquer outro que fale MCP** | a mesma configuração, colada onde o agente pede | `node scripts/conectar-agentes.mjs --mostrar` |
| **Antigravity** | MCP `navegador-real` em `~/.gemini/config/mcp_config.json` | `node scripts/conectar-agentes.mjs --antigravity` |
| **Claude Desktop** | MCP `navegador-real` em `claude_desktop_config.json` | `node scripts/conectar-agentes.mjs --claude-desktop` |

`node scripts/conectar-agentes.mjs --todos` configura Antigravity, Claude Code, Codex, Cursor e Claude Desktop de uma vez. No Antigravity e no Claude Desktop o servidor é `"navegador-real": { "command": "<caminho absoluto do node>", "args": ["<clone>/integracoes/mcp/navegador.mjs"] }` (caminho absoluto porque aplicativo gráfico não herda o PATH do terminal): `~/.gemini/config/mcp_config.json` no Antigravity (Windows e macOS), e `%APPDATA%\Claude\claude_desktop_config.json` (Windows) ou `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) no Claude Desktop. No Antigravity, `--antigravity` grava apenas o servidor MCP; a skill em `~/.gemini/config/skills/browser-skill` fica à parte (no macOS pode ser ligada com `node scripts/nr-skill.mjs ligar --pasta ~/.gemini/config/skills`; no Windows usa arquivo ponte porque o Antigravity não segue junctions de pasta).

## O MCP do agente (`integracoes/mcp`)

Servidor MCP comum (stdio, Node sem dependências), **o mesmo arquivo para todo agente**, no macOS e no Windows. Fica por
cima do `bsk mcp`, que continua oficial e sem alteração. Nasceu da medição de 15/12/2026: o `bsk mcp` entrega 11
ferramentas e 43 mil letras de manual, não abre o perfil certo nem confere a pausa, e cada clique pede códigos de
leitura. Por isso os agentes caíam em script.

| Arquivo | O que faz |
|---|---|
| `navegador.mjs` | as sete ferramentas `browser_*`, a espera, a nova tentativa segura e a fila por janela |
| `perfis.mjs` | qual perfil do Chrome é cada navegador conectado e onde mora cada nome |
| `pagina.mjs` | encolhe a leitura, acha o elemento pelo nome e diz o que mudou |
| `ponte.mjs` | fala com o `bsk mcp` e chama os scripts `preparar` e `pausa` da skill |

Regras para mexer nele:

- **Neutro:** nada exclusivo de um agente. O texto para o agente é em inglês, curto, e o essencial fica nas descrições,
  porque nem todo programa repassa as instruções do servidor. O nome dos elementos segue a língua da página.
- **Sem decisão:** não escolhe caminho, não aceita aviso e não confirma por conta própria. Com dúvida, devolve a lista.
- **Nunca repete o que pode ter sido enviado.** Só tenta de novo quando a extensão garante que nada saiu, ou ao
  preencher campo, que substitui o texto.
- **Medida de 15/12/2026** (mesma tarefa, navegador isolado: fechar avisos, mudar de página, achar o produto, preencher
  quatro campos e confirmar):

  | | `bsk mcp` direto | `navegador-real` |
  |---|---|---|
  | Chamadas do agente | 20 a 31 | 5 |
  | Letras devolvidas | 86 a 113 mil | 1 a 2 mil |
  | Manual carregado | 43.659 letras | 6.394 letras |
  | Tempo do navegador | 11 a 16 s | 15 a 20 s |

  O tempo do navegador é um pouco maior, porque espera a tela assentar e confere cada campo. O ganho está nas rodadas
  do agente entre uma chamada e outra. A mesma tarefa feita por um agente de verdade, sem guia, skill nem terminal:

  | | `bsk mcp` direto (1 vez) | `navegador-real` (3 vezes) |
  |---|---|---|
  | Tempo total | 67 s | 32 a 35 s |
  | Rodadas do agente | 30 | 11 a 12 |
  | Erros no caminho | 5 | 0 |
  | Custo | US$ 0,45 | US$ 0,04 a 0,05 |

  Nas quatro vezes o painel recebeu o valor certo. É um painel falso; num painel de verdade ainda não foi medido.
- **Testes:** `node --test integracoes/mcp/*.test.mjs` (sem navegador), `evals/painel/comparar.mjs` (navegador isolado,
  com um painel que imita as armadilhas de um painel de vendedor), `evals/painel/perfis.mjs` (nomes de perfil) e
  `evals/painel/agente.mjs` (um agente novo, sem guia, na mesma tarefa; gasta da conta de quem roda).
- **Nome do perfil:** o `bsk` não tem comando para isso. O agente abre, na janela dele, o endereço
  `chrome-extension://<extensão>/profile-name?name=<nome>`; a extensão grava o nome, o mesmo do popup, e só reconecta
  para anunciá-lo quando nenhuma tarefa está aberta (`apps/extension/src/lib/profile-name.ts`). Link de página não
  chega lá. Cada nome e o perfil do Chrome dele ficam em `nomes.json`, na pasta de estado da skill, para abrir um
  perfil fechado.

## A skill (`integracoes/skill`)

É a skill `browser-skill`, **uma só para Windows e macOS e para qualquer agente**: o Chrome do dia a dia do usuário,
nos perfis em que ele já está logado, com comportamento humano. Ela é a base, escrita por princípio, sem lista de
sites:

- **entra nela** tudo o que é da ferramenta (extensão, `bsk`, scripts, perfis, gestos, ritmo, bloqueio, login,
  instalação, recuperação), inclusive todo problema, aprendizado ou lição sobre a ferramenta, venha de qual agente vier;
- **fica fora** o que é de uma finalidade (as telas de um site, o fluxo de uma tarefa, as regras de um negócio): isso é
  skill à parte, que usa esta por baixo.

O `SKILL.md` dela explica onde cada tipo de aprendizado é registrado.

### Uma fonte, sem cópias

A pasta `integracoes/skill` deste repositório é a **fonte única**. A pasta de skills de cada agente não recebe uma
cópia: recebe um atalho para ela (link simbólico no macOS e no Linux, junção no Windows). Assim cada máquina tem um
arquivo só, o agente que edita a skill está editando o repositório, e entre máquinas quem leva e traz é o Git.

```text
node scripts/nr-skill.mjs estado                   # ramo, mudanças locais, o que falta enviar e receber, ligações
node scripts/nr-skill.mjs receber                  # traz a versão do remoto
node scripts/nr-skill.mjs enviar "<o que mudou>"   # confere, faz o commit só de integracoes/skill e envia para a main
node scripts/nr-skill.mjs ligar --claude-code      # uma vez por máquina e por agente
```

Cada comando termina em `PASS` ou `FAIL`. O script roda igual no Windows e no macOS (só precisa de Node e Git).

### Rotina de quem mexe na skill (qualquer agente, qualquer máquina)

1. **Antes de mudar:** `receber`.
2. **Mudou:** `enviar "<o que mudou>"` no fim do trabalho, no mesmo turno. Mudança que fica parada numa máquina é a que
   depois conflita.
3. **Nunca** copie a pasta, edite uma cópia, nem rode `bsk install-skill` com o nome `browser-skill`: ele grava a skill
   embutida no `bsk` por cima.
4. O clone para o qual as pastas dos agentes apontam fica **na `main`**. Trabalho da extensão em outro ramo vai numa
   worktree (`.worktrees/`), para a skill em uso não mudar debaixo dos agentes.

### Por que não conflita

| Risco | Como é evitado |
|---|---|
| Cópias diferentes na mesma máquina | não há cópia: a pasta do agente é um atalho; o `ligar` recusa trocar uma cópia diferente sem `--substituir` e guarda a antiga em `skills-backup` |
| Windows e macOS reescrevendo fim de linha | `.gitattributes` mantém a skill inteira em LF; os `.ps1` guardam a marca UTF-8 do início (o `enviar` confere as duas coisas) |
| Perfis e contas de cada pessoa | `perfis.tsv` fica só na máquina: o Git ignora o arquivo, e o repositório traz só o modelo `perfis.exemplo.tsv` |
| Prova de uma máquina apagando a de outra | a tabela "Validação por máquina" tem a coluna do sistema, uma linha por prova, sempre no fim |
| Estado de uma máquina (pausas, instâncias) | fica fora da pasta: `~/Library/Application Support/browser-skill` no macOS, `%LOCALAPPDATA%\browser-skill` no Windows |
| Commit da skill recompilando e recarregando a extensão | o `instalar-extensao` da skill pula a compilação quando, desde o build instalado, só mudaram `integracoes/` e `docs/` |
| Conflito de verdade (os dois lados mudaram o mesmo trecho) | o `receber` e o `enviar` desfazem a junção, não deixam marca de conflito na skill em uso e dizem o que fazer |

### Primeira vez em cada máquina

Os mesmos comandos no macOS e no Windows, na pasta do repositório:

```text
node scripts/conectar-agentes.mjs --todos      # ou só um: --claude-code, --codex, --cursor, --antigravity, --claude-desktop
node scripts/nr-skill.mjs estado
```

Com um perfil só do Chrome com a extensão, não precisa registrar nada. Com mais de um, copie
`integracoes/skill/perfis.exemplo.tsv` para `perfis.tsv`, na mesma pasta, e preencha (seção "Registro de perfis" do
`SKILL.md`).

| | macOS | Windows |
|---|---|---|
| Scripts da skill | `scripts/<nome>.sh` | `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\<nome>.ps1` |
| Precisa de | Node 22, Git e `python3` (`xcode-select --install`) | Node 22 e Git; PowerShell 5.1 ou mais novo |
| Serviço `bsk` sempre ligado | `scripts/bsk-servico.sh install` | tarefa agendada `BrowserSkill - Daemon`, ou `bsk daemon start` |

### Agente com plugin próprio

Um agente que já recebe as ferramentas `bsk_*` por um plugin, como o DeepSeek Harness, segue a skill do plugin para
nomes e parâmetros e lê esta como regra de conduta, direto de `integracoes/skill/SKILL.md`. Não ligue as duas com o
mesmo nome: não foi testado qual o agente carregaria.

O que já foi provado e o que falta em cada agente e sistema: `docs/navegador-real/PENDENCIAS.md`.
