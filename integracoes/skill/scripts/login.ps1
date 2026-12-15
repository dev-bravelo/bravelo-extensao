# Traz a tela de login ate o usuario e espera ele entrar (Windows). Par do login.sh; mesma saida.
# Montado em 08/12/2026 SEM teste em Windows. Rode em segundo plano e avise o usuario no chat na hora.
#
# Uso: powershell -ExecutionPolicy Bypass -File login.ps1 <sessao> <url de destino> [site]
#   O criterio de conclusao e o endereco de destino, ancorado no comeco (^https://host/caminho).
#   Nao use url_contains: o endereco de login costuma levar o destino escrito dentro dele.
# Saida final: "PASS completed|continued" ou "FAIL cancelled|timed_out|..." (pare e conte ao usuario).
. (Join-Path $PSScriptRoot 'comum.ps1')

if ($args.Count -lt 2) { Falhar 'uso: login.ps1 <sessao> <url de destino> [site]' }
$sid = [string]$args[0]
$destino = [string]$args[1]
$site = 'o site'
if ($args.Count -ge 3 -and $args[2]) { $site = [string]$args[2] }
$prazo = '5m'
if ($env:BSK_LOGIN_PRAZO) { $prazo = $env:BSK_LOGIN_PRAZO }

try { $u = [Uri]$destino } catch { $u = $null }
if ($null -eq $u -or @('http', 'https') -notcontains $u.Scheme -or -not $u.Host) { Falhar "destino invalido: $destino" }
$caminho = $u.AbsolutePath
if (-not $caminho) { $caminho = '/' }
$padrao = '^' + [regex]::Escape("$($u.Scheme)://$($u.Authority)$caminho")
$criterio = (@{ any = @(@{ url_matches = $padrao }); stable_for_ms = 2000 } | ConvertTo-Json -Depth 5 -Compress)
# Ate o PowerShell 7.2, as aspas de um argumento JSON se perdem ao chamar um programa nativo: cada
# aspa vira \" e so as barras que vem logo antes de uma aspa sao dobradas (regra da linha de comando
# do Windows). Dobrar todas as barras estragaria o padrao: seller\\.site viraria seller\\\\.site.
if ($PSVersionTable.PSVersion -lt [Version]'7.3') { $criterio = [regex]::Replace($criterio, '(\\*)"', '$1$1\"') }

$saida = @(Rodar-Bsk-Tudo request-help --session $sid --title "Login em $site" --prompt "Entre na sua conta em $site. Quando a pagina de destino abrir, a tarefa segue sozinha." --completion-criteria $criterio --timeout $prazo --json) -join "`n"
$resultado = 'erro'
try {
  # So o objeto JSON: um aviso do bsk no stderr pode vir antes ou depois dele.
  $json = $saida
  if ($saida -match '(?s)\{.*\}') { $json = $Matches[0] }
  $d = $json | ConvertFrom-Json
  if ($d.outcome) { $resultado = $d.outcome } elseif ($d.status) { $resultado = $d.status } else { $resultado = 'desconhecido' }
} catch { }
if (@('completed', 'continued') -contains $resultado) { Write-Output "PASS $resultado"; exit 0 }
if ($resultado -eq 'erro') { Falhar ("request-help falhou: " + (($saida -split "`n") | Select-Object -First 1)) }
Falhar $resultado
