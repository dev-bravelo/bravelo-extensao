#!/bin/bash
# Navegador Real (macOS): instala a extensão a partir do canal de distribuição e deixa a atualização automática.
#   1. grava <dados>/canal.conf e copia o atualizador para lá;
#   2. instala a versão do canal em <dados>/extensao (pasta fixa: o Chrome carrega sempre ela);
#   3. agenda com launchd (~/Library/LaunchAgents/com.navegador-real.atualizar.plist) a atualização de hora em hora;
#   4. explica o único passo no Chrome: carregar a pasta uma vez (o caminho já fica copiado).
# <dados> = ~/Library/Application Support/navegador-real
# Uso: bash instalar-navegador-real.sh [--canal <pasta|https://...>] [--pasta <pasta>] [--sem-tarefa] [--horas 1]
#      [--sem-abrir] [--rotulo com.navegador-real.atualizar]
# Sem --canal, o canal é a pasta onde este script está (ex.: o canal sincronizado no OneDrive).
# Também precisa, para os agentes usarem o navegador: o bsk (CLI/serviço) e um agente com a skill/MCP.
# Compatível com o bash 3.2 do macOS.

set -eu

AQUI="$(cd "$(dirname "$0")" && pwd)"
CANAL="$AQUI"
PASTA=""
SEM_TAREFA=0
HORAS=1
SEM_ABRIR=0
ROTULO="com.navegador-real.atualizar"
while [ $# -gt 0 ]; do
  case "$1" in
    --canal) CANAL="$2"; shift 2 ;;
    --pasta) PASTA="$2"; shift 2 ;;
    --sem-tarefa) SEM_TAREFA=1; shift ;;
    --horas) HORAS="$2"; shift 2 ;;
    --sem-abrir) SEM_ABRIR=1; shift ;;
    --rotulo) ROTULO="$2"; shift 2 ;;
    *) echo "parametro desconhecido: $1" >&2; exit 2 ;;
  esac
done

MAC=0
[ "$(uname -s)" = "Darwin" ] && MAC=1
if [ "$MAC" -eq 1 ]; then
  BASE="${NR_DATA_DIR:-$HOME/Library/Application Support/navegador-real}"
else
  BASE="${NR_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/navegador-real}"
fi
[ -z "$PASTA" ] && PASTA="$BASE/extensao"
mkdir -p "$BASE"
case "$CANAL" in http://*|https://*) WEB=1 ;; *) WEB=0; CANAL="$(cd "$CANAL" && pwd)" ;; esac

# 1. Configuração e atualizador fora do canal.
printf 'canal=%s\npasta=%s\n' "$CANAL" "$PASTA" > "$BASE/canal.conf"
UPD="$BASE/atualizar-navegador-real.sh"
if [ "$WEB" -eq 1 ]; then
  if [ -n "${NR_CANAL_TOKEN:-}" ]; then
    curl -fsSL -H "Authorization: Bearer $NR_CANAL_TOKEN" -o "$UPD" "${CANAL%/}/atualizar-navegador-real.sh"
  else
    curl -fsSL -o "$UPD" "${CANAL%/}/atualizar-navegador-real.sh"
  fi
else
  cp "$CANAL/atualizar-navegador-real.sh" "$UPD"
fi
chmod +x "$UPD"

# 2. Instala ou atualiza.
if ! /bin/bash "$UPD" --canal "$CANAL" --pasta "$PASTA"; then
  echo "A instalacao falhou; veja $BASE/atualizar.log" >&2
  exit 1
fi

# 3. Agendamento (launchd, só no macOS).
if [ "$SEM_TAREFA" -eq 0 ]; then
  if [ "$MAC" -eq 1 ]; then
    xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
    PLIST="$HOME/Library/LaunchAgents/$ROTULO.plist"
    mkdir -p "$HOME/Library/LaunchAgents"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xml "$ROTULO")</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$(xml "$UPD")</string></array>
  <key>StartInterval</key><integer>$((HORAS * 3600))</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$(xml "$BASE/launchd.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$BASE/launchd.log")</string>
</dict>
</plist>
EOF
    launchctl bootout "gui/$(id -u)/$ROTULO" >/dev/null 2>&1 || true
    if ! launchctl bootstrap "gui/$(id -u)" "$PLIST" >/dev/null 2>&1; then
      launchctl unload "$PLIST" >/dev/null 2>&1 || true
      launchctl load -w "$PLIST"
    fi
    echo "Agendado: $ROTULO a cada $HORAS h (launchd)."
  else
    echo "Fora do macOS: agendamento nao configurado (rode o atualizador pelo cron se precisar)."
  fi
fi

# 4. Passo único no Chrome.
if command -v pbcopy >/dev/null 2>&1; then printf '%s' "$PASTA" | pbcopy; fi
echo ""
echo "Falta um passo no Chrome, uma vez so (no perfil que vai usar):"
echo "  1. chrome://extensions  ->  ligar \"Modo do desenvolvedor\" (canto superior direito)"
echo "  2. se o BrowserSkill da loja estiver instalado, DESATIVAR (nao remover)"
echo "  3. \"Carregar sem compactacao\"  ->  escolher a pasta (caminho ja copiado; no seletor, Cmd+Shift+G e colar):"
echo "     $PASTA"
echo "  4. conferir o ID imjcggnmmnfpfadmifaabjbolbhokbaj no card do Bravelo"
echo "Depois disso as versoes novas entram sozinhas. Nunca remova a extensao (perde preferencias e pareamento)."
if ! command -v bsk >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/bsk" ]; then
  echo ""
  echo "Aviso: o bsk (CLI/servico do navegador) nao foi encontrado; os agentes precisam dele (ver README do repositorio)."
fi
if [ "$SEM_ABRIR" -eq 0 ] && [ "$MAC" -eq 1 ]; then open -a "Google Chrome" >/dev/null 2>&1 || true; fi
exit 0
