<#
  Navegador Real: atualiza a extensão instalada a partir do canal de distribuição.
  Canal = pasta (ex.: OneDrive sincronizado) ou endereço https com latest.json e o zip.
  Lê latest.json; se o build é outro, baixa o zip, confere o hash, confere o SHA256SUMS de dentro e a identidade
  (mesma chave da extensão instalada), copia por cima da pasta que o Chrome carrega e grava nr-build.json por último.
  A extensão percebe o nr-build.json novo e se recarrega sozinha em até ~5 s, quando não há ação em andamento.
  Uso: atualizar-navegador-real.ps1 [-Canal <pasta|https://...>] [-Pasta <pasta instalada>] [-Forcar]
  Sem parâmetros, usa %LOCALAPPDATA%\navegador-real\canal.json (gravado pelo instalador).
  Canal https privado: token em $env:NR_CANAL_TOKEN (vai como "Authorization: Bearer").
#>
param([string]$Canal, [string]$Pasta, [switch]$Forcar)

$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'navegador-real'
New-Item -ItemType Directory -Force $base | Out-Null
$cfgFile = Join-Path $base 'canal.json'
if ((-not $Canal -or -not $Pasta) -and (Test-Path $cfgFile)) {
  $cfg = Get-Content $cfgFile -Raw | ConvertFrom-Json
  if (-not $Canal) { $Canal = $cfg.canal }
  if (-not $Pasta) { $Pasta = $cfg.pasta }
}
if (-not $Canal) { throw 'Informe -Canal (pasta do canal ou https://...).' }
if (-not $Pasta) { $Pasta = Join-Path $base 'extensao' }
$log = Join-Path $base 'atualizar.log'

function Log([string]$msg) {
  Add-Content -Path $log -Value ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8
  Write-Output $msg
}

$web = $Canal -match '^https?://'
# PowerShell 5.1 em Windows mais antigo não liga TLS 1.2 sozinho (GitHub e a maioria dos servidores exigem).
if ($web) { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 }
$headers = @{}
if ($web -and $env:NR_CANAL_TOKEN) { $headers['Authorization'] = "Bearer $env:NR_CANAL_TOKEN" }
function Buscar([string]$nome, [string]$destino) {
  if ($web) {
    Invoke-WebRequest -Uri ($Canal.TrimEnd('/') + '/' + $nome) -Headers $headers -OutFile $destino -UseBasicParsing
  } else {
    Copy-Item -LiteralPath (Join-Path $Canal $nome) -Destination $destino -Force
  }
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('nr-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
$codigo = 0
try {
  Buscar 'latest.json' (Join-Path $tmp 'latest.json')
  $latest = Get-Content (Join-Path $tmp 'latest.json') -Raw | ConvertFrom-Json
  $nb = Join-Path $Pasta 'nr-build.json'
  $instalado = $null
  if (Test-Path $nb) { $instalado = (Get-Content $nb -Raw | ConvertFrom-Json).build }
  if (($instalado -eq $latest.build) -and -not $Forcar) {
    Write-Output "Ja esta na versao do canal: $instalado"
  } else {
    $zip = Join-Path $tmp $latest.file
    Buscar $latest.file $zip
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $latest.sha256) { throw "hash do zip nao confere ($hash)" }
    $novo = Join-Path $tmp 'pacote'
    Expand-Archive -LiteralPath $zip -DestinationPath $novo
    foreach ($linha in Get-Content (Join-Path $novo 'SHA256SUMS')) {
      if (-not $linha) { continue }
      $esperado = $linha.Substring(0, 64)
      $rel = $linha.Substring(66)
      $real = (Get-FileHash -LiteralPath (Join-Path $novo $rel) -Algorithm SHA256).Hash.ToLower()
      if ($real -ne $esperado) { throw "SHA256SUMS nao confere: $rel" }
    }
    $mNovo = Get-Content (Join-Path $novo 'manifest.json') -Raw | ConvertFrom-Json
    if ($mNovo.name -notin 'Bravelo', 'Navegador Real' -or -not $mNovo.key) { throw 'o pacote nao e do Navegador Real' }
    $mAtual = Join-Path $Pasta 'manifest.json'
    if (Test-Path $mAtual) {
      $atual = Get-Content $mAtual -Raw | ConvertFrom-Json
      if ($atual.key -ne $mNovo.key) { throw "a pasta $Pasta tem outra extensao; nada foi copiado" }
    }
    New-Item -ItemType Directory -Force $Pasta | Out-Null
    $raiz = (Resolve-Path $novo).Path.TrimEnd('\')
    Get-ChildItem -LiteralPath $raiz -Recurse -File | Where-Object { $_.Name -ne 'nr-build.json' } | ForEach-Object {
      $destino = Join-Path $Pasta $_.FullName.Substring($raiz.Length + 1)
      New-Item -ItemType Directory -Force (Split-Path $destino) | Out-Null
      Copy-Item -LiteralPath $_.FullName -Destination $destino -Force
    }
    Copy-Item -LiteralPath (Join-Path $raiz 'nr-build.json') -Destination $nb -Force
    Log ("atualizado: {0} -> {1} ({2})" -f $(if ($instalado) { $instalado } else { 'nada' }), $latest.build, $latest.name)
  }
} catch {
  Log ('erro: ' + $_.Exception.Message)
  $codigo = 1
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
exit $codigo
