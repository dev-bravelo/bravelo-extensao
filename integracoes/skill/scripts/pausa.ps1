# Pausa por site depois de um bloqueio de antirrobo (Windows). Par do pausa.sh; mesma saida.
# Montado em 08/12/2026 SEM teste em Windows.
# Vale para qualquer site: quem decide que houve bloqueio e o agente, lendo a pagina; este script
# so guarda e cobra a pausa. A pausa e do par navegador + site (o bloqueio marca a conta daquele perfil).
#
# Uso: powershell -ExecutionPolicy Bypass -File pausa.ps1 <acao> ...
#   registrar <navegador> <url> [minutos] [motivo...]   padrao 60 min; repetir so estende, nunca encurta
#   conferir  <navegador> <url>      exit 0 "LIVRE site=..."  |  exit 1 "PAUSA site=... ate=... motivo=..."
#                                    exit 2 = endereco sem site (uso errado), nao e pausa
#   listar
#   liberar   <navegador> <url>      so a pedido do usuario
. (Join-Path $PSScriptRoot 'comum.ps1')

New-Item -ItemType Directory -Force $script:Estado | Out-Null
$arquivo = Join-Path $script:Estado 'pausas.tsv'
$epoca = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
$agora = [int64]([DateTime]::UtcNow - $epoca).TotalSeconds

function Uso { Write-Output 'FAIL uso: pausa.ps1 registrar|conferir|liberar <navegador> <url> [minutos] [motivo] | pausa.ps1 listar'; exit 2 }

function Site([string]$url) {
  if ($url -notmatch '://') { $url = "https://$url" }
  try { $h = ([Uri]$url).Host.ToLowerInvariant() } catch { $h = '' }
  if (-not $h) { Dizer "FAIL endereco invalido: $url"; exit 2 }
  $partes = $h.Split('.')
  if ($partes.Length -le 2 -or $partes[-1] -match '^\d+$') { return $h }
  # loja.exemplo.com.br -> exemplo.com.br ; painel.exemplo.com -> exemplo.com
  $n = 2
  if ($partes[-1].Length -eq 2 -and @('com', 'co', 'net', 'org', 'gov', 'edu', 'ind') -contains $partes[-2]) { $n = 3 }
  return ($partes[($partes.Length - $n)..($partes.Length - 1)] -join '.')
}

function Ler {
  $linhas = @()
  if (Test-Path -LiteralPath $arquivo) {
    foreach ($l in [IO.File]::ReadAllLines($arquivo, [Text.Encoding]::UTF8)) {
      $p = $l.Split("`t")
      if ($p.Length -ge 4 -and $p[2] -match '^\d+$' -and [int64]$p[2] -gt $agora) {
        $motivo = ''
        if ($p.Length -ge 5) { $motivo = $p[4] }
        $linhas += , @($p[0], $p[1], $p[2], $p[3], $motivo)
      }
    }
  }
  return , $linhas
}

function Gravar($linhas) {
  $texto = @($linhas | ForEach-Object { $_ -join "`t" })
  [IO.File]::WriteAllLines($arquivo, [string[]]$texto, (New-Object Text.UTF8Encoding($false)))
}

function Hora([string]$e) { return $epoca.AddSeconds([int64]$e).ToLocalTime().ToString('dd/MM HH:mm') }

if ($args.Count -lt 1) { Uso }
$acao = [string]$args[0]
$linhas = Ler

if ($acao -eq 'listar') {
  foreach ($p in $linhas) {
    $m = $p[4]; if (-not $m) { $m = '-' }
    Write-Output "PAUSA navegador=$($p[0]) site=$($p[1]) ate=$(Hora $p[2]) desde=$($p[3]) motivo=$m"
  }
  if ($linhas.Count -eq 0) { Write-Output 'nenhuma pausa ativa' }
  exit 0
}
if ($args.Count -lt 3 -or @('registrar', 'conferir', 'liberar') -notcontains $acao) { Uso }
$navegador = [string]$args[1]
$alvo = Site ([string]$args[2])
$atual = $null
foreach ($p in $linhas) { if ($p[0] -eq $navegador -and $p[1] -eq $alvo) { $atual = $p; break } }
$outras = @($linhas | Where-Object { -not ($_[0] -eq $navegador -and $_[1] -eq $alvo) })

if ($acao -eq 'conferir') {
  if ($atual) {
    $m = $atual[4]; if (-not $m) { $m = '-' }
    Write-Output "PAUSA site=$alvo ate=$(Hora $atual[2]) motivo=$m"
    exit 1
  }
  Write-Output "LIVRE site=$alvo"
  exit 0
}
if ($acao -eq 'registrar') {
  $minutos = 60
  $resto = @()
  if ($args.Count -gt 3) { $resto = @($args[3..($args.Count - 1)]) }
  if ($resto.Count -gt 0 -and "$($resto[0])" -match '^\d+$') {
    $minutos = [int]$resto[0]
    if ($resto.Count -gt 1) { $resto = @($resto[1..($resto.Count - 1)]) } else { $resto = @() }
  }
  if ($minutos -lt 1) { Write-Output 'FAIL a pausa precisa de pelo menos 1 minuto (o padrao e 60)'; exit 2 }
  $motivo = (($resto -join ' ') -replace "[`t`r`n]", ' ')
  $ate = $agora + $minutos * 60
  if ($atual) {
    # Registrar de novo so estende: encurtar seria um jeito de furar o `liberar`, que e do usuario.
    if ([int64]$atual[2] -gt $ate) { $ate = [int64]$atual[2] }
    if (-not $motivo) { $motivo = $atual[4] }
  }
  $nova = @($navegador, $alvo, "$ate", (Get-Date -Format 'yyyy-MM-dd HH:mm'), $motivo)
  Gravar (@($outras) + , $nova)
  Write-Output "PASS pausa site=$alvo ate=$(Hora "$ate")"
  exit 0
}
Gravar $outras
if ($atual) { Write-Output "PASS liberado site=$alvo" } else { Write-Output "LIVRE site=$alvo (nao havia pausa)" }
exit 0
