<#
  Navegador Real: instala a extensão neste PC a partir do canal de distribuição e deixa a atualização automática.
  1. grava a configuração em %LOCALAPPDATA%\navegador-real\canal.json e copia o atualizador para lá;
  2. instala a versão do canal em %LOCALAPPDATA%\navegador-real\extensao (pasta fixa: o Chrome carrega sempre ela);
  3. agenda "Navegador Real - atualizar" (a cada hora, sem janela) para trazer as versões novas;
  4. explica o único passo no Chrome: carregar a pasta uma vez (o caminho já fica copiado).
  Uso: powershell -ExecutionPolicy Bypass -File instalar-navegador-real.ps1 [-Canal <pasta|https://...>] [-Pasta <pasta>]
       [-SemTarefa] [-Horas 1] [-SemAbrir]
  Sem -Canal, o canal é a pasta onde este script está (ex.: o canal sincronizado no OneDrive).
  Também precisa, para os agentes usarem o navegador: Harness com o plugin de navegador e o bsk (CLI/serviço).
#>
param(
  [string]$Canal = $PSScriptRoot,
  [string]$Pasta = (Join-Path $env:LOCALAPPDATA 'navegador-real\extensao'),
  [switch]$SemTarefa,
  [int]$Horas = 1,
  [switch]$SemAbrir,
  [string]$NomeTarefa = 'Navegador Real - atualizar'
)

$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'navegador-real'
New-Item -ItemType Directory -Force $base | Out-Null
$web = $Canal -match '^https?://'
if (-not $web) { $Canal = (Resolve-Path $Canal).Path }

# 1. Configuração e atualizador fora do canal.
[ordered]@{ canal = $Canal; pasta = $Pasta } | ConvertTo-Json | Set-Content -Path (Join-Path $base 'canal.json') -Encoding UTF8
$upd = Join-Path $base 'atualizar-navegador-real.ps1'
if ($web) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $headers = @{}
  if ($env:NR_CANAL_TOKEN) { $headers['Authorization'] = "Bearer $env:NR_CANAL_TOKEN" }
  Invoke-WebRequest -Uri ($Canal.TrimEnd('/') + '/atualizar-navegador-real.ps1') -Headers $headers -OutFile $upd -UseBasicParsing
} else {
  Copy-Item -LiteralPath (Join-Path $Canal 'atualizar-navegador-real.ps1') -Destination $upd -Force
}

# 2. Instala ou atualiza.
& $upd -Canal $Canal -Pasta $Pasta
if ($LASTEXITCODE -ne 0) { throw "a instalacao falhou; veja $base\atualizar.log" }

# 3. Tarefa agendada, sem janela (wscript roda o PowerShell oculto).
if (-not $SemTarefa) {
  $vbs = Join-Path $base 'atualizar-oculto.vbs'
  $cmd = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""' + $upd + '""'
  Set-Content -Path $vbs -Encoding ASCII -Value ('CreateObject("WScript.Shell").Run "' + $cmd + '", 0, True')
  $acao = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $vbs + '"')
  $gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours $Horas) -RepetitionDuration (New-TimeSpan -Days 3650)
  $config = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  Register-ScheduledTask -TaskName $NomeTarefa -Action $acao -Trigger $gatilho -Settings $config -Description 'Atualiza a extensao Navegador Real a partir do canal' -Force | Out-Null
  Write-Output "Tarefa agendada: '$NomeTarefa' a cada $Horas h."
}

# 4. Passo único no Chrome.
Set-Clipboard -Value $Pasta
Write-Output ''
Write-Output 'Falta um passo no Chrome, uma vez so (no perfil que vai usar):'
Write-Output '  1. chrome://extensions  ->  ligar "Modo do desenvolvedor" (canto superior direito)'
Write-Output '  2. se o BrowserSkill da loja estiver instalado, DESATIVAR (nao remover)'
Write-Output '  3. "Carregar sem compactacao"  ->  colar o caminho (ja copiado):'
Write-Output "     $Pasta"
Write-Output '  4. conferir o ID imjcggnmmnfpfadmifaabjbolbhokbaj no card do Bravelo'
Write-Output 'Depois disso as versoes novas entram sozinhas. Nunca remova a extensao (perde preferencias e pareamento).'
if (-not (Get-Command bsk -ErrorAction SilentlyContinue)) {
  Write-Output ''
  Write-Output 'Aviso: o bsk (CLI/servico do navegador) nao foi encontrado neste PC; os agentes precisam dele.'
}
if (-not $SemAbrir) { Start-Process 'chrome.exe' 'chrome://extensions' -ErrorAction SilentlyContinue }
exit 0
