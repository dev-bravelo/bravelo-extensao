#!/bin/bash
# Mantém o serviço do BrowserSkill (`bsk daemon`) ligado desde o login do macOS, pelo launchd,
# para a extensão do Chrome ficar "Conectado" sem depender de um comando do agente.
#
# Uso: bsk-servico.sh install | status | restart | uninstall
#
# O serviço roda em primeiro plano (`--foreground`), dono do launchd: assim ele não se
# atualiza sozinho (só avisa versão nova) e reinicia se cair. Atualizar: `bsk update --yes
# --no-restart-daemon` e depois `bsk-servico.sh restart`.
set -euo pipefail

LABEL="com.devbravelo.bsk-daemon"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/bsk-daemon.launchd.log"
BSK="${BSK_BIN:-$HOME/.local/bin/bsk}"
# Sem uso, o serviço sairia em 10 min e o launchd o religaria; um prazo longo evita a troca.
IDLE="${BSK_SERVICE_DAEMON_IDLE:-720h}"
DOMAIN="gui/$(id -u)"

die() { echo "FAIL $*" >&2; exit 1; }

wait_ready() {
  for _ in $(seq 1 30); do
    if BSK_AUTO_START=0 "$BSK" status --json >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}

case "${1:-status}" in
  install)
    [ "$(uname -s)" = Darwin ] || die "só macOS; no Windows use uma tarefa agendada"
    [ -x "$BSK" ] || die "bsk não encontrado em $BSK (instale pelo install.sh oficial)"
    # Um serviço em segundo plano iniciado fora do launchd disputaria a porta 52800.
    if ! launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      BSK_AUTO_START=0 "$BSK" daemon stop >/dev/null 2>&1 || true
    fi
    mkdir -p "$(dirname "$PLIST")" "$(dirname "$LOG")"
    cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Gerado por browser-skill/scripts/bsk-servico.sh install. Não editar à mão: mude o script e rode install. -->
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$BSK</string>
    <string>daemon</string>
    <string>start</string>
    <string>--foreground</string>
    <string>--daemon-idle</string>
    <string>$IDLE</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
    launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    wait_ready || die "serviço não respondeu em 15 s; veja $LOG"
    echo "PASS serviço $LABEL ligado ($("$BSK" --version))"
    ;;
  status)
    if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      launchctl print "$DOMAIN/$LABEL" | grep -E "^\s+(state|pid) =" || true
    else
      echo "serviço $LABEL não instalado"
    fi
    BSK_AUTO_START=0 "$BSK" status || true
    ;;
  restart)
    launchctl kickstart -k "$DOMAIN/$LABEL"
    wait_ready || die "serviço não voltou em 15 s; veja $LOG"
    echo "PASS serviço reiniciado ($("$BSK" --version))"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
    rm -f "$PLIST"
    echo "PASS serviço $LABEL removido"
    ;;
  *)
    die "uso: $0 install | status | restart | uninstall"
    ;;
esac
