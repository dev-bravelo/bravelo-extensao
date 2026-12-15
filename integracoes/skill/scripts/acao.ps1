# Roda uma acao de pagina (rolar, navegar, clicar, tecla) ja com o contexto que o BrowserSkill exige (Windows).
# Par do acao.sh do macOS. Montado em 08/12/2026 SEM teste em Windows.
#
# Uso: powershell -ExecutionPolicy Bypass -File acao.ps1 <sessao> <comando bsk> [argumentos...]
#   acao.ps1 abcd wheel --delta-y 150
#   acao.ps1 abcd navigate "https://exemplo.com/painel/produtos"
#   acao.ps1 abcd click '@e12'        (aspas simples: @ tem sentido proprio no PowerShell)
#
# Cada chamada faz `bsk cooperate sync` e passa --context e --observation novos.
# Antes de agir, confere a pausa de antirrobo (pausa.ps1). Comando que leva a um endereco (navigate,
# open, tab create) e julgado pelo destino; os demais, pelo site da aba do agente. Em pausa, a acao
# nao e enviada. Confirmacao do usuario: regras do SKILL.md.
. (Join-Path $PSScriptRoot 'comum.ps1')

if ($args.Count -lt 2) { Falhar 'uso: acao.ps1 <sessao> <comando bsk> [argumentos...]' }
$sid = [string]$args[0]
$comando = @($args[1..($args.Count - 1)] | ForEach-Object { [string]$_ })

$instancia = ''
foreach ($l in (Rodar-Bsk session list | Select-Object -Skip 1)) {
  $c = "$l".Trim() -split '\s+'
  if ($c.Length -ge 2 -and $c[0] -eq $sid) { $instancia = $c[1]; break }
}
if ($instancia) {
  $alvo = ''
  if (@('navigate', 'open', 'tab') -contains $comando[0]) {
    # Primeiro argumento que e um endereco: com http(s) em qualquer caixa, ou sem esquema (site.com/caminho).
    foreach ($a in @($comando | Select-Object -Skip 1)) {
      if ($a -match '^[-@]') { continue }
      if ($a -match '^https?://') { $alvo = $a; break }
      if ($a -match '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]+)?(/.*)?$') { $alvo = "https://$a"; break }
    }
  } else {
    foreach ($l in (Rodar-Bsk tab list --session $sid)) {
      $c = "$l".Trim() -split '\s+'
      if ($c.Length -ge 2 -and $c[1] -eq 'agent') { $alvo = $c[-1]; break }
    }
  }
  if ("$alvo" -like 'http*') {
    $pausa = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'pausa.ps1') conferir $instancia $alvo) | Select-Object -Last 1
    if ($LASTEXITCODE -eq 1) { Falhar "${pausa}: acao nao enviada; nao insista, use outra rota ou espere" }
  }
}

$sync = @(Rodar-Bsk cooperate sync --session $sid --json) -join "`n"
$ctx = ''; $obs = ''
try { $d = $sync | ConvertFrom-Json; $ctx = $d.context_id; $obs = $d.observation_id } catch { }
if (-not $ctx -or -not $obs) { Falhar "sessao ${sid}: o sync nao devolveu contexto (a sessao existe? bsk session list)" }

& $script:Bsk @comando --session $sid --context $ctx --observation $obs
exit $LASTEXITCODE
