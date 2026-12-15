# Passo inicial de toda tarefa (Windows): deixa o Chrome do dia a dia do usuario pronto, no perfil pedido.
# Par do preparar.sh do macOS; mesma saida. Montado em 08/12/2026 SEM teste em Windows.
#   1. servico bsk respondendo (liga a tarefa agendada "BrowserSkill - Daemon" se estiver parado);
#   2. acha o perfil pelo nome que o usuario usa no Chrome (ou por um apelido de ..\perfis.tsv);
#   3. confere qual extensao esta ligada nesse perfil (Navegador Real ou BrowserSkill da loja);
#   4. descobre sozinho qual navegador conectado e esse perfil, lendo os arquivos do Chrome
#      (o nome no popup da extensao so e usado como ultimo recurso, se essa leitura nao achar);
#   5. se o perfil estiver fechado, ou o Chrome inteiro, abre.
# So o Chrome do dia a dia (pasta padrao).
#
# Uso: powershell -ExecutionPolicy Bypass -File preparar.ps1 [perfil]      (padrao: a primeira linha do Windows em ..\perfis.tsv)
# Saida final:
#   PASS perfil="<nome>" navegador=<id> gestos=<humanos|instantaneos> nome=<nome no popup ou ->
#   FAIL <o que falta ou o que pedir ao usuario>      (nao repita igual)
. (Join-Path $PSScriptRoot 'comum.ps1')

$pedido = ''
if ($args.Count -ge 1 -and $args[0]) { $pedido = [string]$args[0] }
if (-not $pedido) { $pedido = Perfil-Padrao }
if (-not $pedido) { Falhar 'nenhum perfil registrado para o Windows em perfis.tsv: registre um (secao Registro de perfis do SKILL.md) ou passe o nome do perfil' }
$espera = 30
if ($env:BSK_PREPARAR_ESPERA) { $espera = [int]$env:BSK_PREPARAR_ESPERA }
$mapa = Join-Path $script:Estado 'instancias.tsv'

if (-not (Test-Path -LiteralPath $script:Bsk)) { Falhar "bsk nao encontrado em $($script:Bsk); veja Preparo no SKILL.md" }

# 1. Servico respondendo.
[void](Rodar-Bsk status --json)
if ($LASTEXITCODE -ne 0) {
  $tarefas = @(Get-ScheduledTask -TaskName 'BrowserSkill - Daemon*' -ErrorAction SilentlyContinue)
  $tarefa = $tarefas | Where-Object { $_.TaskName -like "*($($env:USERNAME))*" } | Select-Object -First 1
  if (-not $tarefa) { $tarefa = $tarefas | Select-Object -First 1 }
  if (-not $tarefa) { Falhar 'o servico bsk esta parado e nao ha a tarefa agendada "BrowserSkill - Daemon": ligue o servico (bsk daemon start) e rode de novo' }
  try { $tarefa | Start-ScheduledTask -ErrorAction Stop }
  catch { Falhar "nao consegui iniciar a tarefa agendada `"$($tarefa.TaskName)`": $($_.Exception.Message)" }
  $ok = $false
  foreach ($i in 1..30) { Start-Sleep -Milliseconds 500; [void](Rodar-Bsk status --json); if ($LASTEXITCODE -eq 0) { $ok = $true; break } }
  if (-not $ok) { Falhar 'o servico bsk nao voltou em 15 s depois de ligar a tarefa agendada' }
  Write-Output 'servico religado'
}

# 2 e 3. Perfil e extensao.
$p = Resolver-Perfil $pedido
if ($null -eq $p) { Falhar $script:Motivo }
if ($p.Gestos -ne 'humanos') { Write-Output "aviso: o perfil `"$($p.Nome)`" usa o BrowserSkill da loja (gestos instantaneos); veja Agir como uma pessoa no SKILL.md" }

function Achar {
  $conectados = Ler-Conectados
  $ids = @($conectados | ForEach-Object { $_.instance_id })
  if ($ids.Count -eq 0) { return '' }
  $id = Achar-Instancia $p.Pasta $p.Ext $ids
  if (-not $id -and (Test-Path -LiteralPath $mapa)) {
    foreach ($linha in [IO.File]::ReadAllLines($mapa)) {
      $c = $linha.Split("`t")
      if ($c.Length -ge 3 -and $c[1] -eq $p.Pasta -and $c[2] -eq $p.Ext -and ($ids -contains $c[0])) { $id = $c[0]; break }
    }
  }
  return $id
}

function Pronto([string]$id) {
  $nome = '-'
  $b = Ler-Conectados | Where-Object { $_.instance_id -eq $id } | Select-Object -First 1
  if ($b -and $b.label) { $nome = $b.label }
  Write-Output "PASS perfil=`"$($p.Nome)`" navegador=$id gestos=$($p.Gestos) nome=$nome"
  exit 0
}

# 4. Ja conectado: nada a abrir.
$id = Achar
if ($id) { Pronto $id }

# 5. Abre o perfil. Com o Chrome aberto, o processo novo so entrega o pedido ao que ja roda.
$antes = @(Ler-Conectados | ForEach-Object { $_.instance_id })
try { Start-Process 'chrome.exe' -ArgumentList ('--profile-directory="' + $p.Pasta + '"') -ErrorAction Stop }
catch { Falhar 'nao consegui abrir o Chrome' }
Write-Output "abrindo o perfil `"$($p.Nome)`" ($($p.Pasta))"

foreach ($i in 1..$espera) {
  $id = Achar
  if ($id) { Pronto $id }
  Start-Sleep -Seconds 1
}

# A leitura do disco nao achou: se abrir o perfil trouxe exatamente um navegador novo, e ele.
function Guardar([string]$id) {
  New-Item -ItemType Directory -Force $script:Estado | Out-Null
  Add-Content -LiteralPath $mapa -Value ("{0}`t{1}`t{2}" -f $id, $p.Pasta, $p.Ext)
}
$todos = @(Ler-Conectados)
$novos = @($todos | ForEach-Object { $_.instance_id } | Where-Object { $antes -notcontains $_ })
if ($novos.Count -eq 1) { Guardar $novos[0]; Pronto $novos[0] }
# Ultimo recurso, e so depois de abrir o perfil: o nome que o usuario escreveu no popup da extensao,
# entre os navegadores novos (ou entre todos, se nenhum e novo), quando so um tem esse nome.
$nomes = @($p.Nome.ToLowerInvariant(), $pedido.ToLowerInvariant())
$candidatos = $todos
if ($novos.Count -gt 0) { $candidatos = @($todos | Where-Object { $novos -contains $_.instance_id }) }
$peloNome = @($candidatos | Where-Object { $_.label -and ($nomes -contains ([string]$_.label).Trim().ToLowerInvariant()) })
if ($peloNome.Count -eq 1) { Guardar $peloNome[0].instance_id; Pronto $peloNome[0].instance_id }
if ($novos.Count -eq 0 -and $todos.Count -gt 0) { Falhar "o perfil `"$($p.Nome)`" abriu, mas nao deu para saber qual dos navegadores conectados e ele: peca ao usuario para conferir se o popup da extensao desse perfil mostra `"Conectado`" e para escrever o nome `"$($p.Nome)`" em `"Navegador atual`"; depois rode de novo" }
if ($novos.Count -gt 1) { Falhar "abrir o perfil `"$($p.Nome)`" trouxe mais de um navegador novo ($($novos -join ' ')) e nao deu para saber qual e ele: peca ao usuario para escrever o nome `"$($p.Nome)`" em `"Navegador atual`" no popup da extensao desse perfil e rode de novo" }
Falhar "o perfil `"$($p.Nome)`" abriu, mas a extensao dele nao conectou em ${espera}s: peca ao usuario para ligar a conexao no popup da extensao nesse perfil"
