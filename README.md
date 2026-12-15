# Extensão Bravelo

Extensão de Chrome para o seu agente de IA trabalhar **no seu Chrome, nas contas em que você já entrou**, numa janela
separada e sem tomar a sua tela. Serve a Claude, Codex, Antigravity, Cursor e qualquer agente que fale MCP, no
**macOS e no Windows**.

Tudo roda no seu computador: a extensão conversa com um programa local (`bsk`), e o agente conversa com ele. Login,
senha, captcha e código de verificação continuam com você.

Baseada no [BrowserSkill](https://github.com/Tencent/BrowserSkill) 0.7.0 (Tencent, licença MIT). O Bravelo é
independente e não é afiliado à Tencent. Alguns scripts e o MCP ainda usam o nome anterior da extensão,
`navegador-real`.

## Instalar

A extensão ainda não está na loja do Chrome: ela é carregada de uma pasta, no modo do desenvolvedor.

### 1. Baixe e guarde a pasta

Baixe `bravelo-extensao-<versão>.zip` em
[Releases](https://github.com/dev-bravelo/bravelo-extensao/releases/latest), descompacte e leve a pasta
`bravelo-extensao` para um lugar fixo. O Chrome usa a extensão direto dessa pasta: se ela for movida ou apagada, a
extensão para.

- **macOS:** Documentos serve.
- **Windows:** use `%USERPROFILE%\Bravelo`. Evite Documentos e Área de Trabalho: o OneDrive pode mexer nos arquivos.

### 2. Carregue no Chrome

1. Abra o Chrome no perfil em que você usa as suas contas e digite `chrome://extensions` na barra de endereço.
2. Ligue **Modo do desenvolvedor**, no canto superior direito.
3. Clique em **Carregar sem compactação** e escolha a pasta `bravelo-extensao`.
4. Confira: aparece **Bravelo**, com o ID `imjcggnmmnfpfadmifaabjbolbhokbaj`.
5. Vai pedir para o agente enviar foto ou arquivo? Em **Detalhes**, ligue **Permitir acesso aos URLs do arquivo**.

Tem a extensão BrowserSkill? Desative-a: as duas juntas disputam as mesmas guias. Usa mais de um perfil do Chrome?
Repita em cada um, com a mesma pasta.

### 3. Instale o programa local (`bsk` 0.6.0)

É o programa oficial da Tencent, sem alteração nossa.

#### macOS

No Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/Tencent/BrowserSkill/cli-v0.6.0/install.sh | BSK_VERSION=0.6.0 sh
```

Feche e abra o Terminal e rode `bsk daemon start`.

#### Windows

No PowerShell do próprio Windows (não no WSL), instale o programa:

```powershell
$env:BSK_VERSION="0.6.0"; irm https://raw.githubusercontent.com/Tencent/BrowserSkill/cli-v0.6.0/install.ps1 | iex
```

Depois, crie a tarefa que deixa o `bsk` ligado sempre que você entra no Windows. Mantenha o nome da tarefa: é por ele
que o agente religa o serviço quando ele para.

```powershell
$exe = "$HOME\.local\bin\bsk.exe"
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$exe' daemon start --foreground`""
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "BrowserSkill - Daemon" -Action $a -Trigger $t -Settings $s
Start-ScheduledTask -TaskName "BrowserSkill - Daemon"
```

Não troque a tarefa por `bsk daemon start` no terminal de um agente: ali o Windows pode recusar, e o serviço não voltaria
depois de reiniciar o computador. Esta tarefa ainda não foi testada num Windows real; se algo falhar, abra uma
[issue](https://github.com/dev-bravelo/bravelo-extensao/issues) com o comando e o erro.

#### Confira

Clique no ícone do Bravelo: deve aparecer **Conectado**. No terminal, `bsk status` mostra o navegador.

### 4. Ligue o seu agente

Precisa do [Node](https://nodejs.org) 22 ou mais novo e do [Git](https://git-scm.com). No macOS, precisa também do
`python3`, que vem com as ferramentas de linha de comando da Apple (`xcode-select --install`). No Windows, o que faltar
se instala com `winget install OpenJS.NodeJS.LTS` e `winget install Git.Git`; abra um terminal novo depois.

Rode na sua pasta de usuário (`cd ~`), não em Documentos. Os comandos são os mesmos nos dois sistemas:

```text
git clone https://github.com/dev-bravelo/bravelo-extensao.git
cd bravelo-extensao
node scripts/conectar-agentes.mjs --todos
```

Deixe essa pasta onde está: o agente usa os arquivos dela. Para ligar só um agente, troque `--todos` por
`--claude-code`, `--codex`, `--cursor`, `--antigravity` ou `--claude-desktop`. Para outro agente que fale MCP,
`--mostrar` imprime a configuração.

Abra uma conversa nova no agente e peça **"liste os meus navegadores"**. Com mais de um perfil, peça para ele dar um
nome a cada um.

## Atualizar

Copie o conteúdo da versão nova por cima da mesma pasta e clique em recarregar no cartão do Bravelo, em
`chrome://extensions`. **Não remova a extensão:** remover apaga o nome do navegador e as preferências. Para a parte do
agente, rode `git pull` na pasta do repositório.

## Se algo não funcionar

| O que aparece | O que fazer |
|---|---|
| Popup "Desconectado" | `bsk status`; se o serviço estiver parado, no macOS `bsk daemon start`, no Windows `Start-ScheduledTask -TaskName "BrowserSkill - Daemon"` |
| Windows: `cannot start an independent Windows daemon` | crie a tarefa agendada do [passo 3](#windows) |
| Windows: "Acesso negado" ao criar a tarefa | rode os mesmos comandos num PowerShell aberto como administrador |
| `bsk` não encontrado | feche e abra o terminal; o programa fica em `~/.local/bin` |
| O Chrome sugere desativar extensões do modo do desenvolvedor | mantenha a extensão ligada |
| O agente não consegue enviar foto ou arquivo | em `chrome://extensions`, abra **Detalhes** do Bravelo e ligue **Permitir acesso aos URLs do arquivo** |
| O agente não mostra as ferramentas `browser_*` | abra uma conversa nova; as ferramentas entram só na sessão seguinte |

## O que muda em relação ao BrowserSkill

- **Gestos de pessoa:** mouse com trajetória, clique de 60 a 150 ms, digitação tecla a tecla (ç e acentos do teclado
  brasileiro), rolagem em passos e arrastar em curva. Vale também para o clique que envia arquivo e para as teclas soltas.
- **Sem tomar a tela:** a janela do agente começa minimizada e a página segue ativa.
- **Scripts em mundo isolado:** as leituras do agente não aparecem para a página.
- **Pausa de antirrobô:** caiu numa página de verificação conhecida, as ações naquele site param por 60 minutos. A
  extensão não resolve captcha.
- **MCP curto para o agente** ([integracoes/mcp](integracoes/README.md#o-mcp-do-agente-integracoesmcp)): sete
  ferramentas, que acham o elemento pelo nome que aparece na tela.
- **Nome do perfil dado pelo agente**, para ele achar o navegador certo.
- **ID fixo** em qualquer máquina, pela `key` do manifesto.

Você responde pelo uso nas suas contas: cada site tem as próprias regras sobre automação.

## Guias

| Guia | Para quê |
|---|---|
| [integracoes/README.md](integracoes/README.md) | cada agente, o MCP e a skill `browser-skill` |
| [docs/navegador-real/INSTALAR.md](docs/navegador-real/INSTALAR.md) | preferências, atualização automática, voltar atrás e publicar versão |
| [docs/navegador-real/PENDENCIAS.md](docs/navegador-real/PENDENCIAS.md) | o que já foi provado em cada sistema e o que falta |
| [docs/upstream/](docs/upstream/) | documentação original do BrowserSkill |

## Desenvolver

Node 22 ou mais novo e pnpm 10 (`corepack enable`). Os comandos são os mesmos no macOS e no Windows:

```text
pnpm install
pnpm --filter @browser-skill/extension build      # pasta apps/extension/dist/chrome-mv3, para carregar no Chrome
pnpm --filter @browser-skill/extension compile    # tipos
pnpm --filter @browser-skill/extension test       # testes da extensão
node --test integracoes/mcp/perfis.test.mjs integracoes/mcp/pagina.test.mjs integracoes/mcp/navegador.test.mjs
node scripts/bravelo-pacote.mjs <pasta>           # zip de instalação; exige tudo em commit
```

Versão nova: mude `braveloVersion` em `apps/extension/package.json`, rode tipos e testes, faça o commit, gere o zip e
publique em Releases. O `version` do mesmo arquivo é o da base BrowserSkill, que o `bsk` confere: só muda quando a base
muda.

Novidades do BrowserSkill entram por junção, e nada é enviado para lá:

```text
git remote add upstream https://github.com/Tencent/BrowserSkill.git
git remote set-url --push upstream DESLIGADO
git fetch upstream --tags
git switch -c base-<versão> origin/main
git merge ext-v<versão>
```

Cada novidade passa pelo filtro dos gestos de pessoa antes de ficar ([AGENTS.md](AGENTS.md)).

| Pasta | O que tem |
|---|---|
| `apps/extension/` | a extensão (WXT e TypeScript) |
| `crates/`, `packages/` | `bsk` (Rust), protocolo e textos compartilhados do BrowserSkill |
| `integracoes/` | o MCP do agente e a skill |
| `scripts/` | pacote, release, ligação dos agentes e `instalador/` (`.ps1` no Windows, `.sh` no macOS) |
| `evals/` | bancadas de teste em navegador isolado |

## Licença

MIT. Código original © 2026 Tencent ([LICENSE](LICENSE)); modificações do Bravelo sob a mesma licença. Toda cópia
distribuída leva o `LICENSE.txt`.
