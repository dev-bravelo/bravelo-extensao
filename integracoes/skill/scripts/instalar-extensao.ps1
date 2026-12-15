# Instala (ou atualiza) a extensao Bravelo no Chrome do dia a dia do usuario, no Windows,
# fazendo sozinho tudo o que da e parando so no passo que o Chrome nao deixa automatizar.
# Par do instalar-extensao.sh do macOS; mesma saida. Montado em 08/12/2026 SEM teste em Windows.
#
# Uso: powershell -ExecutionPolicy Bypass -File instalar-extensao.ps1 <acao> ...
#   preparar                          sem acao do usuario: codigo, compilacao, conferencia e copia
#                                     para a pasta fixa que o Chrome carrega
#   preparar -Canal <pasta|https://>  maquina sem o codigo: instala de um canal ja publicado
#                                     (pasta sincronizada entre as maquinas ou https)
#   perfil "<perfil>"                 por perfil: abre o Chrome nesse perfil, com o caminho da pasta
#                                     ja copiado, e espera o usuario carregar a extensao.
#                                     Rode em segundo plano e avise o usuario no chat na mesma hora.
#   perfil "<perfil>" -SemAbrir       so espera de novo, sem abrir outra janela
# Saida final: PASS ... ou FAIL ...; o detalhe fica em <dados>\instalar.log.
#
# O que fica com o usuario, uma vez por perfil (o Chrome oficial nao aceita por script):
#   1. abrir chrome://extensions (no Mac o Chrome nao aceitou esse endereco vindo de fora);
#   2. ligar o "Modo do desenvolvedor";
#   3. desativar (sem remover) o BrowserSkill da loja, se estiver ligado;
#   4. "Carregar sem compactacao" e colar o caminho da pasta.
# No PC de desenvolvimento, onde a extensao e implantada com nr-deploy-local.mjs, nao use `preparar`
# com -Canal: a tarefa agendada trocaria o build de desenvolvimento pela versao do canal.
#
# <dados> = %LOCALAPPDATA%\navegador-real   (pasta fixa: <dados>\extensao)
# Codigo: o repositorio onde esta skill esta; fora dele, $env:NAVEGADOR_REAL_REPO ou %USERPROFILE%\bravelo-extensao, clonado se faltar.
. (Join-Path $PSScriptRoot 'comum.ps1')

# A pasta do agente e um atalho (juncao): o alvo dela e que fica dentro do repositorio.
$skillDir = Split-Path $PSScriptRoot -Parent
$atalho = Get-Item -LiteralPath $skillDir -Force
if ($atalho.LinkType -and $atalho.Target) { $skillDir = [string](@($atalho.Target)[0]) }
$repo = Split-Path (Split-Path $skillDir -Parent) -Parent
if (-not (Test-Path -LiteralPath (Join-Path $repo 'apps\extension\package.json'))) { $repo = Join-Path $env:USERPROFILE 'bravelo-extensao' }
if ($env:NAVEGADOR_REAL_REPO) { $repo = $env:NAVEGADOR_REAL_REPO }
$dados = Join-Path $env:LOCALAPPDATA 'navegador-real'
$canalLocal = Join-Path $dados 'canal-local'
$pasta = Join-Path $dados 'extensao'
$log = Join-Path $dados 'instalar.log'
$esperaS = 600
if ($env:NR_INSTALAR_ESPERA) { $esperaS = [int]$env:NR_INSTALAR_ESPERA }
New-Item -ItemType Directory -Force $dados | Out-Null

function Passo([string]$msg) {
  Add-Content -LiteralPath $log -Value ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8
  Write-Output $msg
}

# Roda um programa com a saida no log; devolve $true quando sai com 0.
function Rodar([string]$exe, [string[]]$argumentos, [string]$em) {
  if ($em) { Push-Location $em }
  try {
    & $exe @argumentos 2>&1 | ForEach-Object { "$_" } | Add-Content -LiteralPath $log -Encoding UTF8
    return ($LASTEXITCODE -eq 0)
  } finally { if ($em) { Pop-Location } }
}

function Final-Preparar {
  if (-not (Test-Path -LiteralPath (Join-Path $pasta 'manifest.json'))) { Falhar "a pasta $pasta ficou sem manifest.json" }
  $build = '?'
  try { $build = (Get-Content -LiteralPath (Join-Path $pasta 'nr-build.json') -Raw | ConvertFrom-Json).build } catch { }
  Write-Output "PASS extensao pronta em `"$pasta`" (build $build); falta carregar em cada perfil: instalar-extensao.ps1 perfil `"<perfil>`""
}

function Do-Canal([string]$canal) {
  if ($canal -match '^https?://') {
    $inst = Join-Path $env:TEMP 'instalar-navegador-real.ps1'
    $headers = @{}
    if ($env:NR_CANAL_TOKEN) { $headers['Authorization'] = "Bearer $env:NR_CANAL_TOKEN" }
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      Invoke-WebRequest -Uri ($canal.TrimEnd('/') + '/instalar-navegador-real.ps1') -Headers $headers -OutFile $inst -UseBasicParsing
    } catch { Falhar 'nao consegui baixar o instalador do canal' }
  } else {
    $inst = Join-Path $canal 'instalar-navegador-real.ps1'
    if (-not (Test-Path -LiteralPath $inst)) { Falhar "o canal $canal nao tem instalar-navegador-real.ps1" }
  }
  Passo "instalando a partir do canal $canal"
  Sem-Sessao-Aberta
  if (-not (Rodar 'powershell.exe' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $inst, '-Canal', $canal, '-Pasta', $pasta, '-SemAbrir') '')) {
    Falhar "a instalacao pelo canal falhou; veja $dados\atualizar.log"
  }
  Final-Preparar
}

# Instalar por cima recarrega a extensao ja carregada e derruba toda sessao aberta, de qualquer conversa
# (aconteceu em 08/12/2026). Por isso a instalacao na pasta fixa nao roda com sessao aberta.
function Sem-Sessao-Aberta {
  if ($env:NR_MESMO_COM_SESSAO -eq '1') { return }
  $linhas = @(Rodar-Bsk session list | Select-Object -Skip 1 | Where-Object { @(([string]$_).Trim() -split '\s+' | Where-Object { $_ }).Count -ge 2 })
  if ($linhas.Count -gt 0) { Falhar "ha $($linhas.Count) sessao(oes) aberta(s) no navegador (bsk session list): instalar agora recarrega a extensao e derruba essas sessoes. Espere fecharem; so com o aceite do usuario rode de novo com NR_MESMO_COM_SESSAO=1" }
}

function Preparar([string]$canal) {
  if ($canal) { Do-Canal $canal; return }
  $falta = @(@('git', 'node', 'pnpm') | Where-Object { -not (Get-Command $_ -ErrorAction SilentlyContinue) })
  if ($falta.Count -gt 0) { Falhar "faltam ferramentas: $($falta -join ' ') (Node 22+ e pnpm 10: corepack enable)" }

  if (-not (Test-Path -LiteralPath (Join-Path $repo '.git'))) {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Falhar "nao achei o repositorio em $repo nem o git para clona-lo" }
    Passo "clonando o repositorio em $repo"
    if (-not (Rodar 'git' @('clone', 'https://github.com/dev-bravelo/bravelo-extensao.git', $repo) '')) { Falhar "clone falhou; veja $log" }
  } elseif (-not (Rodar 'git' @('-C', $repo, 'pull', '--ff-only') '')) {
    Passo 'aviso: nao atualizei o repositorio (sem rede ou alteracao local); sigo com o que esta no disco'
  }

  $sha = (& git -C $repo rev-parse --short=8 HEAD).Trim()
  $versao = (Get-Content -LiteralPath (Join-Path $repo 'apps\extension\package.json') -Raw | ConvertFrom-Json).version
  $nome = "navegador-real-$versao-$sha"
  $release = Join-Path (Join-Path $dados 'release') $nome

  # Commit que so mexeu na skill, na documentacao ou nos scripts da skill nao muda a extensao: nao recompila
  # nem reinstala, porque reinstalar recarrega a extensao e encerra as sessoes abertas. Vale so para build de
  # release (id "<commit>-<carimbo>"); build de desenvolvimento ("-dev-") segue o caminho normal.
  # A lista abaixo e do que NAO entra na extensao; qualquer outro arquivo alterado recompila.
  $foraDaExtensao = @(':(exclude)integracoes', ':(exclude)docs', ':(exclude)README.md', ':(exclude)AGENTS.md', ':(exclude)CLAUDE.md', ':(exclude).gitattributes', ':(exclude).gitignore', ':(exclude)scripts/nr-skill.mjs', ':(exclude)scripts/conectar-agentes.mjs')
  $instalado = ''
  if (Test-Path -LiteralPath (Join-Path $pasta 'manifest.json')) {
    try {
      $b = [string](Get-Content -LiteralPath (Join-Path $pasta 'nr-build.json') -Raw | ConvertFrom-Json).build
      if ($b -match '^([0-9a-f]{7,40})-[0-9a-z]+$') { $instalado = $Matches[1] }
    } catch { }
  }
  if ($instalado) {
    & git -C $repo cat-file -e "$instalado^{commit}" 2>$null
    if ($LASTEXITCODE -eq 0) {
      & git -C $repo diff --quiet $instalado HEAD -- . @foraDaExtensao 2>$null
      if ($LASTEXITCODE -eq 0) {
        Passo "a extensao instalada ja tem o codigo atual: do commit $instalado ate $sha so mudaram a skill e a documentacao"
        Final-Preparar
        return
      }
    }
  }

  if (-not (Test-Path -LiteralPath (Join-Path $release 'manifest.json'))) {
    Passo "compilando $nome (alguns minutos na primeira vez)"
    # pnpm e um .cmd no Windows: passa pelo cmd para o PowerShell 5.1 achar.
    if (-not (Rodar 'cmd.exe' @('/c', 'pnpm', 'install', '--frozen-lockfile', '--filter', '@browser-skill/extension...') $repo)) { Falhar "pnpm install falhou; veja $log" }
    if (-not (Rodar 'node' @('scripts/nr-release.mjs') $repo)) { Falhar "a compilacao falhou; veja $log" }
    if (-not (Test-Path -LiteralPath (Join-Path $release 'manifest.json'))) { Falhar "a compilacao terminou sem gerar $release; veja $log" }
  }

  if (-not (Rodar 'node' @('scripts/nr-publish.mjs', '--release', $release, '--canal', $canalLocal) $repo)) { Falhar "nao consegui publicar no canal local; veja $log" }
  # Sem tarefa agendada: o canal e local, entao atualizar e rodar este `preparar` de novo.
  $inst = Join-Path $canalLocal 'instalar-navegador-real.ps1'
  Sem-Sessao-Aberta
  if (-not (Rodar 'powershell.exe' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $inst, '-Canal', $canalLocal, '-Pasta', $pasta, '-SemTarefa', '-SemAbrir') '')) {
    Falhar "a instalacao na pasta fixa falhou; veja $dados\atualizar.log"
  }
  Final-Preparar
}

function Perfil([string]$pedido, [bool]$abrir) {
  if (-not $pedido) { Falhar 'uso: instalar-extensao.ps1 perfil "<perfil>" [-SemAbrir]' }
  if (-not (Test-Path -LiteralPath (Join-Path $pasta 'manifest.json'))) { Falhar 'a extensao ainda nao esta na pasta fixa: rode antes instalar-extensao.ps1 preparar' }
  $p = Achar-Perfil $pedido
  if ($null -eq $p) { Falhar $script:Motivo }
  $nome = $p.Nome

  if ($p.Real -ne 'ligada' -or $p.Loja -eq 'ligada') {
    Set-Clipboard -Value $pasta
    # Este e um passo do usuario, entao a janela vem para a frente (como na tela de login).
    if ($abrir) {
      try { Start-Process 'chrome.exe' -ArgumentList @(('--profile-directory="' + $p.Pasta + '"'), 'chrome://extensions') -ErrorAction Stop }
      catch { Falhar "nao consegui abrir o Chrome no perfil `"$nome`"" }
    }
    Passo "aguardando o usuario no perfil `"$nome`" (ate $([int]($esperaS / 60)) min)"
    Write-Output "PECA AO USUARIO, na janela do Chrome do perfil `"$nome`":"
    Write-Output '  1. se a tela Extensoes nao abriu sozinha: digitar chrome://extensions na barra de endereco e apertar Enter'
    Write-Output '  2. ligar "Modo do desenvolvedor" (canto superior direito)'
    if ($p.Loja -eq 'ligada') { Write-Output '  3. desligar a chave do "BrowserSkill" da loja (sem remover)' }
    if ($p.Real -eq 'ausente') { Write-Output '  4. "Carregar sem compactacao" -> colar o caminho (ja copiado) na barra de endereco da janela -> Selecionar pasta' }
    if ($p.Real -eq 'desligada') { Write-Output '  4. ligar a chave do "Bravelo" (antes "Navegador Real"), que ja esta na lista' }
    $ok = $false
    foreach ($i in 1..([int]($esperaS / 3))) {
      Start-Sleep -Seconds 3
      $p = Achar-Perfil $pedido
      if ($null -ne $p -and $p.Real -eq 'ligada' -and $p.Loja -ne 'ligada') { $ok = $true; break }
    }
    if (-not $ok) { Falhar "o perfil `"$nome`" nao ficou com a extensao Bravelo ligada em $([int]($esperaS / 60)) min; pare e conte ao usuario, sem pedir de novo" }
  }

  $prep = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'preparar.ps1') $nome) | Select-Object -Last 1
  if ("$prep" -notmatch '^PASS') { Falhar ("extensao carregada no perfil `"$nome`", mas ainda sem conexao: " + ("$prep" -replace '^FAIL ', '')) }
  Passo "perfil `"$nome`" pronto"
  Write-Output $prep
}

$acao = ''
if ($args.Count -ge 1) { $acao = [string]$args[0] }
if ($acao -eq 'preparar') {
  $canal = ''
  if ($args.Count -ge 3 -and @('-Canal', '--canal') -contains [string]$args[1]) { $canal = [string]$args[2] }
  Preparar $canal
} elseif ($acao -eq 'perfil') {
  $pedido = ''
  if ($args.Count -ge 2) { $pedido = [string]$args[1] }
  $abrir = -not ($args.Count -ge 3 -and @('-SemAbrir', '--sem-abrir') -contains [string]$args[2])
  Perfil $pedido $abrir
} else {
  Falhar 'uso: instalar-extensao.ps1 preparar [-Canal <pasta|https://...>] | perfil "<perfil>"'
}
