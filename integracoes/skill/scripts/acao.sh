#!/bin/bash
# Roda uma ação de página (rolar, navegar, clicar, tecla) já com o contexto que o BrowserSkill exige.
#
# Uso: acao.sh <sessão> <comando bsk> [argumentos...]
#   acao.sh abcd wheel --delta-y 150
#   acao.sh abcd navigate "https://exemplo.com/painel/produtos"
#   acao.sh abcd click @e12
#
# Cada chamada faz `bsk cooperate sync` e passa `--context` e `--observation` novos. Sem isso a ação
# volta com "requires the context returned by the latest cooperate sync" ou "requires an unused
# strict observation" (04/12/2026). A observação vale para uma ação só, por isso o sync a cada vez.
# Seletor largo (`body`) pode casar dois elementos: prefira a ref `@eN` ou a ação sem alvo.
#
# Antes de agir, confere a pausa de antirrobô (pausa.sh). Comando que leva a um endereço (`navigate`,
# `open`, `tab create`) é julgado pelo destino, então sair de um site em pausa continua possível; os
# demais, pelo site da aba do agente. Em pausa, a ação não é enviada.
# Clicar, preencher e enviar seguem as regras de confirmação do SKILL.md; este script não decide.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BSK="${BSK_BIN:-$HOME/.local/bin/bsk}"
export BSK_AUTO_START=0
SID="${1:-}"
[[ -n "$SID" && $# -ge 2 ]] || { echo "FAIL uso: acao.sh <sessão> <comando bsk> [argumentos...]"; exit 1; }
shift

# Primeiro argumento que é um endereço: com http(s) em qualquer caixa, ou sem esquema (site.com/caminho).
destino() {
  local a
  for a in "$@"; do
    case "$a" in
      -*|@*) continue ;;
      [Hh][Tt][Tt][Pp]://*) printf 'http://%s' "${a#*://}"; return 0 ;;
      [Hh][Tt][Tt][Pp][Ss]://*) printf 'https://%s' "${a#*://}"; return 0 ;;
    esac
    if [[ "$a" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]+)?(/.*)?$ ]]; then printf 'https://%s' "$a"; return 0; fi
  done
  return 0
}

# As leituras abaixo levam `|| true`: sob `set -e`, um bsk que falha encerraria o script sem a linha FAIL.
instance="$("$BSK" session list 2>/dev/null | awk -v s="$SID" 'NR > 1 && $1 == s {print $2; exit}' || true)"
if [[ -n "$instance" ]]; then
  alvo=""
  case "$1" in
    navigate|open|tab) alvo="$(destino "${@:2}")" ;;
    *) alvo="$("$BSK" tab list --session "$SID" 2>/dev/null | awk '$2 == "agent" {print $NF; exit}' || true)" ;;
  esac
  if [[ "$alvo" == http* ]]; then
    rc=0
    pausa="$("$HERE/pausa.sh" conferir "$instance" "$alvo")" || rc=$?
    if [[ "$rc" -eq 1 ]]; then echo "FAIL $pausa: ação não enviada; não insista, use outra rota ou espere"; exit 1; fi
  fi
fi

read -r ctx obs < <("$BSK" cooperate sync --session "$SID" --json 2>/dev/null | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
    print(d["context_id"], d["observation_id"])
except Exception:
    print("", "")
') || true
[[ -n "${ctx:-}" && -n "${obs:-}" ]] || { echo "FAIL sessão $SID: o sync não devolveu contexto (a sessão existe? bsk session list)"; exit 1; }

# Aba nova traz o Chrome inteiro para a frente. A extensão esconde a janela de novo; devolver a tela ao programa em
# que o usuário estava só dá por aqui, e só quando foi este clique que abriu a aba.
CHROME="com.google.Chrome"
na_frente() { lsappinfo info -only bundleid "$(lsappinfo front 2>/dev/null)" 2>/dev/null | sed -n 's/.*bundleID="\([^"]*\)".*/\1/p' || true; }
abas() { "$BSK" tab list --session "$SID" 2>/dev/null | awk '$2 == "agent"' | wc -l | tr -d ' ' || true; }
dono=""; tinha=0
if [[ "$1" == click ]]; then dono="$(na_frente)"; tinha="$(abas)"; fi

rc=0
"$BSK" "$@" --session "$SID" --context "$ctx" --observation "$obs" || rc=$?
if [[ -n "$dono" && "$dono" != "$CHROME" && "$(na_frente)" == "$CHROME" && "$(abas)" -gt "$tinha" ]]; then
  open -b "$dono" >/dev/null 2>&1 || true
fi
exit "$rc"
