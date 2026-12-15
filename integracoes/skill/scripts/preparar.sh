#!/bin/bash
# Passo inicial de toda tarefa: deixa o Chrome do dia a dia do usuário pronto, no perfil pedido.
#   1. serviço bsk respondendo (liga pelo launchd se estiver parado);
#   2. acha o perfil pelo nome que o usuário usa no Chrome (ou por um apelido de ../perfis.tsv);
#   3. confere qual extensão está ligada nesse perfil (Navegador Real ou BrowserSkill da loja);
#   4. descobre sozinho qual navegador conectado é esse perfil, lendo os arquivos do Chrome
#      (o nome no popup da extensão só é usado como último recurso, se essa leitura não achar);
#   5. se o perfil estiver fechado, ou o Chrome inteiro, abre em segundo plano e devolve a tela.
# Só o Chrome do dia a dia (pasta padrão).
#
# Uso: preparar.sh [perfil]        (padrão: a primeira linha deste sistema em ../perfis.tsv; `perfil.py listar` mostra os perfis em uso)
# Saída: uma linha no fim, o resto é contexto.
#   PASS perfil="<nome>" navegador=<id> gestos=<humanos|instantaneos> nome=<nome no popup ou ->
#   FAIL <o que falta ou o que pedir ao usuário>      (não repita igual)
# Use sempre o navegador=<id> em `--browser`; o nome do popup é só enfeite.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BSK="${BSK_BIN:-$HOME/.local/bin/bsk}"
PERFIS="$HERE/../perfis.tsv"
PEDIDO="${1:-}"
ESTADO="${BROWSER_SKILL_ESTADO:-$HOME/Library/Application Support/browser-skill}"
MAPA="$ESTADO/instancias.tsv"   # id do navegador, pasta do perfil, extensão: só para quando a leitura do disco não acha
WAIT_S="${BSK_PREPARAR_ESPERA:-30}"
export BSK_AUTO_START=0

die() { echo "FAIL $*"; exit 1; }

# Sem perfil pedido, vale o padrão do registro: a primeira linha deste sistema.
if [[ -z "$PEDIDO" ]]; then
  PEDIDO="$(python3 "$HERE/perfil.py" padrao "$PERFIS" 2>/dev/null || true)"
  [[ -n "$PEDIDO" ]] || die "nenhum perfil registrado para este sistema em perfis.tsv: registre um (seção Registro de perfis do SKILL.md) ou passe o nome do perfil"
fi

browsers_json() { "$BSK" browsers --json 2>/dev/null || echo "[]"; }

# Ids dos navegadores conectados, separados por espaço.
# Lista "id<TAB>nome no popup" dos navegadores conectados; vazia se o serviço não responder direito.
navegadores() {
  browsers_json | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
except ValueError:
    sys.exit(0)
items = data.get("browsers", data) if isinstance(data, dict) else data
for b in items if isinstance(items, list) else []:
    if isinstance(b, dict) and b.get("instance_id"):
        print("{}\t{}".format(b["instance_id"], (b.get("label") or "").replace("\t", " ")))
' || true
}

# Ids dos navegadores conectados, separados por espaço.
conectados() { navegadores | cut -f1 | sort | tr '\n' ' ' | sed 's/ $//'; }

nome_no_popup() { navegadores | awk -F'\t' -v i="$1" '$1 == i {n = $2} END {print (n == "" ? "-" : n)}'; }

# Último recurso: entre os ids dados, o único cujo nome no popup é o do perfil (ou o apelido pedido).
pelo_nome() {
  navegadores | python3 -c '
import sys
ids, nomes = set(sys.argv[1].split()), {n.casefold() for n in sys.argv[2:] if n}
achados = [l.split("\t")[0] for l in sys.stdin.read().splitlines()
           if "\t" in l and l.split("\t")[0] in ids and l.split("\t")[1].strip().casefold() in nomes]
print(achados[0] if len(achados) == 1 else "")
' "$1" "$NOME" "$PEDIDO" || true
}

guardar() { mkdir -p "$ESTADO"; printf '%s\t%s\t%s\n' "$1" "$DIR" "$EXT" >>"$MAPA"; }

# Id do navegador conectado que é este perfil, ou nada.
achar() {
  local ids id="" c
  ids="$(conectados)"
  [[ -n "$ids" ]] || return 0
  # shellcheck disable=SC2086
  id="$(python3 "$HERE/perfil.py" instancia "$DIR" "$EXT" $ids)"
  if [[ -z "$id" && -f "$MAPA" ]]; then
    for c in $ids; do
      if awk -F'\t' -v i="$c" -v d="$DIR" -v e="$EXT" '$1 == i && $2 == d && $3 == e {f = 1} END {exit !f}' "$MAPA"; then
        id="$c"; break
      fi
    done
  fi
  printf '%s' "$id"
}

pronto() { echo "PASS perfil=\"$NOME\" navegador=$1 gestos=$GESTOS nome=$(nome_no_popup "$1")"; exit 0; }

front_pid() { lsappinfo info -only pid "$(lsappinfo front 2>/dev/null)" 2>/dev/null | sed -n 's/.*pid *= *\([0-9][0-9]*\).*/\1/p' | head -1; }
pid_name() { ps -p "$1" -o comm= 2>/dev/null | sed 's|.*/||'; }

# Se o Chrome tomou a frente ao abrir o perfil, devolve a frente ao app que estava lá.
give_focus_back() {
  local prev="$1" now
  [[ -n "$prev" && "$(pid_name "$prev")" != "Google Chrome" ]] || return 0
  for _ in $(seq 1 24); do
    now="$(front_pid)"
    if [[ -n "$now" && "$now" != "$prev" && "$(pid_name "$now")" == "Google Chrome" ]]; then
      osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $prev) to true" >/dev/null 2>&1 || true
    fi
    sleep 0.25
  done
}

[[ "$(uname -s)" == Darwin ]] || die "só macOS; no Windows use scripts\\preparar.ps1"
[[ -x "$BSK" ]] || die "bsk não encontrado em $BSK; veja Preparo no SKILL.md"

# 1. Serviço respondendo; se não, liga pelo launchd.
if ! "$BSK" status --json >/dev/null 2>&1; then
  if launchctl print "gui/$(id -u)/com.devbravelo.bsk-daemon" >/dev/null 2>&1; then
    "$HERE/bsk-servico.sh" restart >/dev/null || die "serviço parado e não voltou; veja ~/Library/Logs/bsk-daemon.launchd.log"
  else
    "$HERE/bsk-servico.sh" install >/dev/null || die "serviço não instalado e a instalação falhou"
  fi
  echo "serviço religado"
fi

# 2 e 3. Perfil do Chrome do usuário e a extensão ligada nele.
erro="$(mktemp -t bsk-perfil)"
trap 'rm -f "$erro"' EXIT
linha="$(python3 "$HERE/perfil.py" resolver "$PEDIDO" "$PERFIS" 2>"$erro")" || die "$(cat "$erro")"
IFS=$'\t' read -r DIR NOME EXT GESTOS <<<"$linha"
[[ -n "$DIR" && -n "$EXT" ]] || die "não consegui ler o perfil \"$PEDIDO\" no Chrome"
[[ "$GESTOS" == humanos ]] || echo "aviso: o perfil \"$NOME\" usa o BrowserSkill da loja (gestos instantâneos); veja Agir como uma pessoa no SKILL.md"

# 4. Já conectado: nada a abrir.
id="$(achar)"
[[ -z "$id" ]] || pronto "$id"

# 5. Abre o perfil em segundo plano. Com o Chrome aberto, o processo novo só entrega o pedido
#    ao que já roda e sai; com ele fechado, o Chrome sobe nesse perfil.
antes=" $(conectados) "
prev="$(front_pid || true)"
open -g -n -a "Google Chrome" --args --profile-directory="$DIR" || die "não consegui abrir o Chrome"
give_focus_back "$prev" &
echo "abrindo o perfil \"$NOME\" ($DIR) em segundo plano"

for _ in $(seq 1 "$WAIT_S"); do
  id="$(achar)"
  if [[ -n "$id" ]]; then wait || true; pronto "$id"; fi
  sleep 1
done
wait || true

# A leitura do disco não achou: se abrir o perfil trouxe exatamente um navegador novo, é ele.
todos="$(conectados)"
novos=""
for c in $todos; do [[ "$antes" == *" $c "* ]] || novos="$novos $c"; done
novos="${novos# }"
if [[ -n "$novos" && "$novos" != *" "* ]]; then
  guardar "$novos"
  pronto "$novos"
fi
# Último recurso, e só depois de abrir o perfil: o nome que o usuário escreveu no popup da extensão,
# entre os navegadores novos (ou entre todos, se nenhum é novo), quando só um tem esse nome.
id="$(pelo_nome "${novos:-$todos}")"
if [[ -n "$id" ]]; then
  guardar "$id"
  pronto "$id"
fi
[[ -z "$novos" ]] || die "abrir o perfil \"$NOME\" trouxe mais de um navegador novo ($novos) e não deu para saber qual é ele: peça ao usuário para escrever o nome \"$NOME\" em \"Navegador atual\" no popup da extensão desse perfil e rode de novo"
[[ -z "$todos" ]] || die "o perfil \"$NOME\" abriu, mas não deu para saber qual dos navegadores conectados é ele: peça ao usuário para conferir se o popup da extensão desse perfil mostra \"Conectado\" e para escrever o nome \"$NOME\" em \"Navegador atual\"; depois rode de novo"
die "o perfil \"$NOME\" abriu, mas a extensão dele não conectou em ${WAIT_S}s: peça ao usuário para ligar a conexão no popup da extensão nesse perfil"
