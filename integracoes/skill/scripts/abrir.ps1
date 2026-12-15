# Abre uma URL no perfil do Chrome do dia a dia do usuario e diz onde a aba parou (Windows).
# Par do abrir.sh do macOS; mesma saida. Montado em 08/12/2026 SEM teste em Windows.
#
# Uso: powershell -ExecutionPolicy Bypass -File abrir.ps1 <perfil> <url> [escopo]
# Saida final:
#   PASS sessao=<id> estado=<pronta|login|verificacao|carregando> gestos=<humanos|instantaneos> navegador=<id> url=<endereco sem a consulta>
#   FAIL <motivo>
# Estados: os mesmos do abrir.sh (pronta, login, verificacao, carregando). Site em pausa nao e aberto.
. (Join-Path $PSScriptRoot 'comum.ps1')

if ($args.Count -lt 2) { Falhar 'uso: abrir.ps1 <perfil> <url> [escopo]' }
$perfil = [string]$args[0]
$url = [string]$args[1]
$escopo = 'tarefa'
if ($args.Count -ge 3 -and $args[2]) { $escopo = [string]$args[2] }

$prep = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'preparar.ps1') $perfil) | Select-Object -Last 1
if ("$prep" -notmatch '^PASS') { Falhar ("$prep" -replace '^FAIL ', '') }
$instancia = ''
$gestos = 'instantaneos'
if ("$prep" -match 'navegador=([0-9a-f]+)') { $instancia = $Matches[1] }
if ("$prep" -match 'gestos=([a-z]+)') { $gestos = $Matches[1] }
if (-not $instancia) { Falhar "o preparo nao devolveu o navegador: $prep" }

$pausa = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'pausa.ps1') conferir $instancia $url) | Select-Object -Last 1
# 1 = em pausa; 2 = endereco sem site (arquivo local, about:), que nao tem pausa a conferir.
if ($LASTEXITCODE -eq 1) { Falhar "${pausa}: houve bloqueio de antirrobo nesse site; nao abra nem insista, use outra rota ou espere" }

# Sessoes deste navegador (ids).
function Sessoes {
  foreach ($l in (Rodar-Bsk session list | Select-Object -Skip 1)) {
    $c = "$l".Trim() -split '\s+'
    if ($c.Length -ge 2 -and $c[1] -eq $instancia) { $c[0] }
  }
}
$antes = @(Sessoes)
$saida = @(Rodar-Bsk-Tudo open $url --browser $instancia --scope $escopo) -join "`n"
$sid = ''
if ($saida -match 'session=([a-z0-9]+)') { $sid = $Matches[1] }
if (-not $sid) {
  # O open falhou no meio. A sessao desta tarefa e a que nasceu agora neste navegador; se nenhuma
  # nasceu, e a que o escopo pedido resolve (pela aba do agente). Nunca a sessao de outra tarefa.
  $agora = @(Sessoes)
  $novas = @($agora | Where-Object { $antes -notcontains $_ })
  if ($novas.Count -eq 1) { $sid = $novas[0] }
  else {
    $aba = ''
    try { $aba = [string]((@(Rodar-Bsk cooperate sync --scope $escopo --json) -join "`n") | ConvertFrom-Json).tab_id } catch { }
    if ($aba) {
      foreach ($s in $agora) {
        foreach ($l in (Rodar-Bsk tab list --session $s)) {
          $c = "$l".Trim() -split '\s+'
          if ($c.Length -ge 2 -and $c[0] -eq $aba -and $c[1] -eq 'agent') { $sid = $s; break }
        }
        if ($sid) { break }
      }
    }
  }
}
if (-not $sid) { Falhar ("o open nao criou sessao: " + (($saida -split "`n") | Select-Object -First 1)) }

function Url-Da-Aba {
  foreach ($l in (Rodar-Bsk tab list --session $sid)) {
    $c = "$l".Trim() -split '\s+'
    if ($c.Length -ge 2 -and $c[1] -eq 'agent') { return $c[-1] }
  }
  return ''
}

$atual = Url-Da-Aba
if (-not $atual -or $atual -eq 'about:blank') {
  [void](Rodar-Bsk navigate $url --session $sid)
  if ($LASTEXITCODE -ne 0) { Falhar "sessao ${sid}: a aba ficou em branco e nao navegou" }
}

# Pronta: sem camada de carregamento cobrindo tudo, com conteudo alem do titulo e igual em duas leituras seguidas.
$estado = 'carregando'
$anterior = -1
$obs = @()
foreach ($i in 1..8) {
  Start-Sleep -Milliseconds 2500
  $obs = @(Rodar-Bsk observe --session $sid)
  $texto = $obs -join "`n"
  $n = $obs.Count
  if ($texto -notmatch '(mask|modal) cover=100%' -and $n -gt 5 -and $n -eq $anterior) { $estado = 'pronta'; break }
  $anterior = $n
}
$texto = $obs -join "`n"
$atual = Url-Da-Aba
$base = ("$atual" -split '[?#]')[0]   # sem consulta nem fragmento: e ali que viajam destino embutido e token
# Login: campo de senha na pagina, ou endereco de login (host ou segmento inteiro do caminho, para
# nao casar /authors nem /blog/login-seguro).
if ($texto -match 'textbox "(senha|password)' -or $base -match '^https?://(accounts|login|signin|auth|sso)\.' -or $base -match '/(login|log-in|signin|sign-in|sign_in|auth|sso|oauth2?|authorize)(/|$)') { $estado = 'login' }
# Sinais genericos de verificacao de antirrobo, por comportamento da pagina e nao por lista de sites.
# O endereco de verificacao vale sempre; o texto nao troca login por verificacao, porque tela de
# login comum traz captcha.
$sinais = '(?i)captcha|n[ãa]o sou um rob[ôo]|not a robot|verify (that )?you are (a )?human|verifica[çc][ãa]o de seguran[çc]a|atividade (incomum|suspeita)|unusual (traffic|activity)|acesso negado|access denied|too many requests|muitas (solicita[çc][õo]es|tentativas)|page unavailable'
if ($base -match '(captcha|/challenge|/verify|/verification|/blocked|bot-check|security-check|unusual)') { $estado = 'verificacao' }
elseif ($estado -ne 'login' -and $texto -match $sinais) { $estado = 'verificacao' }
Write-Output "PASS sessao=$sid estado=$estado gestos=$gestos navegador=$instancia url=$base"
