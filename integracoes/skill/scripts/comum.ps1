# Funcoes comuns dos scripts .ps1 da skill browser-skill (Windows). Par dos scripts .sh do macOS.
# Montado em 08/12/2026 SEM teste em Windows: a logica espelha a do macOS, validada la.
# Compativel com o PowerShell 5.1 do Windows (sem ??, sem ternario, sem &&).
# Uso: . (Join-Path $PSScriptRoot 'comum.ps1')

# 'Continue': no PowerShell 5.1, texto no stderr de um programa nativo vira erro fatal com 'Stop'.
$ErrorActionPreference = 'Continue'
$env:BSK_AUTO_START = '0'

if ($env:BSK_BIN) { $script:Bsk = $env:BSK_BIN } else { $script:Bsk = Join-Path $env:USERPROFILE '.local\bin\bsk.exe' }
if ($env:BROWSER_SKILL_ESTADO) { $script:Estado = $env:BROWSER_SKILL_ESTADO } else { $script:Estado = Join-Path $env:LOCALAPPDATA 'browser-skill' }
# So o Chrome do dia a dia (pasta padrao).
$script:ChromeDir = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
$script:IdReal = 'imjcggnmmnfpfadmifaabjbolbhokbaj'
$script:IdLoja = 'hhcmgoofomhgciiibhipgmgkgnoenaoi'
$script:Perfis = Join-Path (Split-Path $PSScriptRoot -Parent) 'perfis.tsv'

# Escreve direto na saida do processo: Write-Output dentro de uma funcao cujo retorno esta sendo
# atribuido (`$x = Funcao`) iria para a variavel, e a linha FAIL se perderia no `exit`.
function Dizer([string]$texto) { [Console]::Out.WriteLine($texto) }
function Falhar([string]$msg) { Dizer "FAIL $msg"; exit 1 }

# Roda o bsk e devolve so o stdout, linha a linha (para ler JSON e tabelas: um aviso no stderr nao
# pode entrar no meio). O codigo de saida fica em $LASTEXITCODE. Quem precisa de lista usa @(...).
function Rodar-Bsk {
  & $script:Bsk @args 2>$null | ForEach-Object { "$_" }
}

# Igual, mas com o stderr junto: para quando a mensagem de erro do bsk e o que interessa.
function Rodar-Bsk-Tudo {
  & $script:Bsk @args 2>&1 | ForEach-Object { "$_" }
}

# JSON grande do Chrome: o ConvertFrom-Json do 5.1 falha com chaves que so mudam na caixa.
function Ler-Json([string]$caminho) {
  $texto = [IO.File]::ReadAllText($caminho, [Text.Encoding]::UTF8)
  if ($PSVersionTable.PSVersion.Major -ge 6) { return ($texto | ConvertFrom-Json -AsHashtable) }
  Add-Type -AssemblyName System.Web.Extensions
  $s = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $s.MaxJsonLength = [int]::MaxValue
  return $s.DeserializeObject($texto)
}

# Desce por chaves de um dicionario; $null quando alguma falta.
function Obter($obj, [string[]]$chaves) {
  foreach ($c in $chaves) {
    if ($null -eq $obj -or -not ($obj -is [System.Collections.IDictionary]) -or -not $obj.ContainsKey($c)) { return $null }
    $obj = $obj[$c]
  }
  return $obj
}

# Perfis do Chrome do usuario: pasta -> nome.
function Ler-Perfis {
  $arquivo = Join-Path $script:ChromeDir 'Local State'
  if (-not (Test-Path -LiteralPath $arquivo)) { Falhar 'Chrome sem Local State; ele esta instalado e ja foi aberto?' }
  $cache = Obter (Ler-Json $arquivo) @('profile', 'info_cache')
  $mapa = @{}
  if ($cache) {
    foreach ($pasta in @($cache.Keys)) {
      $nome = Obter $cache[$pasta] @('name')
      if (-not $nome) { $nome = $pasta }
      $mapa[$pasta] = [string]$nome
    }
  }
  return $mapa
}

# Estado de cada extensao no perfil: 'ligada', 'desligada' ou 'ausente'.
function Ler-Extensoes([string]$pasta) {
  $settings = @{}
  foreach ($nome in @('Preferences', 'Secure Preferences')) {
    $arquivo = Join-Path (Join-Path $script:ChromeDir $pasta) $nome
    if (-not (Test-Path -LiteralPath $arquivo)) { continue }
    try { $s = Obter (Ler-Json $arquivo) @('extensions', 'settings') } catch { continue }
    if ($s) { foreach ($k in @($s.Keys)) { $settings[$k] = $s[$k] } }
  }
  $estado = @{}
  foreach ($ext in @($script:IdReal, $script:IdLoja)) {
    $item = $settings[$ext]
    if (-not ($item -is [System.Collections.IDictionary]) -or (-not $item.ContainsKey('path') -and -not $item.ContainsKey('location') -and -not $item.ContainsKey('manifest'))) { $estado[$ext] = 'ausente'; continue }
    $motivos = Obter $item @('disable_reasons')
    $desligada = $false
    if ($null -ne $motivos) {
      if ($motivos -is [System.Collections.IEnumerable] -and -not ($motivos -is [string])) { $desligada = (@($motivos).Count -gt 0) }
      else { $desligada = ([int]$motivos -ne 0) }
    }
    $st = Obter $item @('state')
    if ($null -ne $st -and [int]$st -eq 0) { $desligada = $true }
    if ($desligada) { $estado[$ext] = 'desligada' } else { $estado[$ext] = 'ligada' }
  }
  return $estado
}

function Ler-Apelidos {
  $mapa = @{}
  if (Test-Path -LiteralPath $script:Perfis) {
    foreach ($linha in [IO.File]::ReadAllLines($script:Perfis, [Text.Encoding]::UTF8)) {
      if ($linha.StartsWith('#') -or -not $linha.Trim()) { continue }
      $p = $linha.Split("`t")
      # Colunas: apelido, perfil no Chrome, sistema, harness, observacao. Linha de outro sistema fica de fora.
      if ($p.Length -ge 3 -and $p[2].Trim() -and $p[2].Trim().ToLowerInvariant() -ne 'windows') { continue }
      if ($p.Length -ge 2 -and $p[0].Trim() -and $p[1].Trim()) { $mapa[$p[0].Trim().ToLowerInvariant()] = $p[1].Trim() }
    }
  }
  return $mapa
}

# Perfil padrao: a primeira linha do Windows no registro; sem registro, o unico perfil com a extensao ligada; senao, vazio.
function Perfil-Padrao {
  $linhas = @()
  if (Test-Path -LiteralPath $script:Perfis) { $linhas = [IO.File]::ReadAllLines($script:Perfis, [Text.Encoding]::UTF8) }
  foreach ($linha in $linhas) {
    if ($linha.StartsWith('#') -or -not $linha.Trim()) { continue }
    $p = $linha.Split("`t")
    if ($p.Length -ge 3 -and $p[2].Trim() -and $p[2].Trim().ToLowerInvariant() -ne 'windows') { continue }
    if ($p.Length -ge 2 -and $p[0].Trim() -and $p[1].Trim()) { return $p[0].Trim() }
  }
  $nomes = Ler-Perfis
  $ligados = @($nomes.Keys | Where-Object { (Ler-Extensoes $_)[$script:IdReal] -eq 'ligada' })
  if ($ligados.Count -eq 1) { return $nomes[$ligados[0]] }
  return ''
}

# Acha o perfil pelo nome (ou apelido) e devolve @{ Pasta; Nome; Real; Loja } ou $null com o motivo em $script:Motivo.
function Achar-Perfil([string]$pedido) {
  $nome = $pedido
  $apelidos = Ler-Apelidos
  if ($apelidos.ContainsKey($pedido.ToLowerInvariant())) { $nome = $apelidos[$pedido.ToLowerInvariant()] }
  $todos = Ler-Perfis
  $achados = @($todos.Keys | Where-Object { $todos[$_].ToLowerInvariant() -eq $nome.ToLowerInvariant() })
  if ($achados.Count -eq 0) {
    $script:Motivo = "o Chrome do usuario nao tem o perfil `"$nome`"; perfis em uso: " + ((@($apelidos.Values) | Sort-Object -Unique) -join ', ')
    return $null
  }
  if ($achados.Count -gt 1) {
    $comLigada = @()
    $comInstalada = @()
    foreach ($pasta in $achados) {
      $e = Ler-Extensoes $pasta
      if ($e[$script:IdReal] -eq 'ligada' -or $e[$script:IdLoja] -eq 'ligada') { $comLigada += $pasta }
      if ($e[$script:IdReal] -ne 'ausente' -or $e[$script:IdLoja] -ne 'ausente') { $comInstalada += $pasta }
    }
    if ($comLigada.Count -eq 1) {
      $achados = $comLigada
    } elseif ($comInstalada.Count -eq 1) {
      $achados = $comInstalada
    } else {
      $script:Motivo = "ha $($achados.Count) perfis chamados `"$nome`" no Chrome; peca ao usuario para renomear um deles"
      return $null
    }
  }
  $pasta = $achados[0]
  $estado = Ler-Extensoes $pasta
  return @{ Pasta = $pasta; Nome = $todos[$pasta]; Real = $estado[$script:IdReal]; Loja = $estado[$script:IdLoja] }
}

# Completa o perfil com a extensao em uso e os gestos; $null (e $script:Motivo) quando nao da para usar.
function Resolver-Perfil([string]$pedido) {
  $p = Achar-Perfil $pedido
  if ($null -eq $p) { return $null }
  $n = $p.Nome
  if ($p.Real -eq 'ligada' -and $p.Loja -eq 'ligada') {
    $script:Motivo = "no perfil `"$n`" a extensao Bravelo e o BrowserSkill da loja estao ligados e disputam as abas: peca ao usuario para desativar (sem remover) o BrowserSkill da loja em chrome://extensions"
    return $null
  }
  if ($p.Real -eq 'ligada') { $p.Ext = $script:IdReal; $p.Gestos = 'humanos'; return $p }
  if ($p.Loja -eq 'ligada') { $p.Ext = $script:IdLoja; $p.Gestos = 'instantaneos'; return $p }
  if ($p.Real -eq 'desligada' -or $p.Loja -eq 'desligada') {
    $script:Motivo = "a extensao esta desativada no perfil `"$n`": peca ao usuario para ativa-la em chrome://extensions (o Chrome leva alguns segundos para gravar a mudanca)"
  } else {
    $script:Motivo = "o perfil `"$n`" nao tem a extensao instalada: veja Preparo no SKILL.md"
  }
  return $null
}

# Navegadores conectados ao servico (lista de objetos com instance_id, label...).
function Ler-Conectados {
  $saida = @(Rodar-Bsk browsers --json) -join "`n"
  if ($LASTEXITCODE -ne 0 -or -not $saida) { return @() }
  try { $dados = $saida | ConvertFrom-Json } catch { return @() }
  if ($dados.PSObject.Properties.Name -contains 'browsers') { $dados = $dados.browsers }
  return @($dados | Where-Object { $_.instance_id })
}

# Texto bruto de um arquivo aberto pelo Chrome (leitura compartilhada); '' quando nao da.
function Ler-Bruto([string]$caminho) {
  try {
    $compartilhar = [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
    $fs = New-Object IO.FileStream($caminho, [IO.FileMode]::Open, [IO.FileAccess]::Read, $compartilhar)
    try {
      $buf = New-Object byte[] $fs.Length
      [void]$fs.Read($buf, 0, $buf.Length)
      return [Text.Encoding]::GetEncoding(28591).GetString($buf)
    } finally { $fs.Dispose() }
  } catch { return '' }
}

# Entre os ids conectados, o que pertence a extensao deste perfil ('' se nenhum).
# Nunca imprime o conteudo desses arquivos: ali tambem fica o segredo do pareamento.
function Achar-Instancia([string]$pasta, [string]$ext, [string[]]$ids) {
  $base = Join-Path (Join-Path (Join-Path $script:ChromeDir $pasta) 'Local Extension Settings') $ext
  if (-not (Test-Path -LiteralPath $base)) { return '' }
  $dados = @(Get-ChildItem -LiteralPath $base -File -ErrorAction SilentlyContinue | ForEach-Object { Ler-Bruto $_.FullName })
  $validos = @($ids | Where-Object { $_ -match '^[0-9a-f]{6,64}$' })
  foreach ($forma in @('"{0}"', '{0}')) {
    foreach ($i in $validos) {
      $agulha = $forma -f $i
      foreach ($d in $dados) { if ($d -and $d.Contains($agulha)) { return $i } }
    }
  }
  return ''
}
