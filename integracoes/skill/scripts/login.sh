#!/bin/bash
# Traz a tela de login até o usuário e espera ele entrar. Rode em segundo plano (run_in_background)
# e avise o usuário no chat na mesma hora.
#
# Uso: login.sh <sessão> <url de destino> [site]
#   O critério de conclusão é o endereço de destino, ancorado no começo (^https://host/caminho).
#   Não use url_contains: o endereço de login costuma levar o destino escrito dentro dele
#   (?next=https%3A%2F%2Fseller.shopee.com.br...) e daria o login por feito antes de o usuário entrar.
# Saída final: "PASS completed|continued" (siga com abrir/observe) ou "FAIL cancelled|timed_out|…"
# (pare e conte ao usuário; não peça de novo).
set -euo pipefail

BSK="${BSK_BIN:-$HOME/.local/bin/bsk}"
SID="${1:-}"
DEST="${2:-}"
SITE="${3:-o site}"
TIMEOUT="${BSK_LOGIN_PRAZO:-5m}"
export BSK_AUTO_START=0

die() { echo "FAIL $*"; exit 1; }
[[ -n "$SID" && -n "$DEST" ]] || die "uso: login.sh <sessão> <url de destino> [site]"

criteria="$(python3 -c '
import json, re, sys
from urllib.parse import urlsplit
u = urlsplit(sys.argv[1])
if u.scheme not in ("http", "https") or not u.netloc:
    sys.exit(1)
path = u.path if u.path not in ("", "/") else "/"
pattern = "^" + re.escape(f"{u.scheme}://{u.netloc}{path}")
print(json.dumps({"any": [{"url_matches": pattern}], "stable_for_ms": 2000}))
' "$DEST")" || die "destino inválido: $DEST"

out="$("$BSK" request-help --session "$SID" --title "Login em $SITE" \
  --prompt "Entre na sua conta em $SITE. Quando a página de destino abrir, a tarefa segue sozinha." \
  --completion-criteria "$criteria" --timeout "$TIMEOUT" --json 2>&1)" || true

outcome="$(printf '%s' "$out" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print("erro"); sys.exit(0)
print(d.get("outcome") or d.get("status") or "desconhecido")
')"
case "$outcome" in
  completed|continued) echo "PASS $outcome" ;;
  erro) die "request-help falhou: $(printf '%s\n' "$out" | head -1)" ;;
  *) die "$outcome" ;;
esac
