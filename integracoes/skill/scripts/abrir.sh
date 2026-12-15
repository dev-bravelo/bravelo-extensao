#!/bin/bash
# Abre uma URL no perfil do Chrome do dia a dia do usuário, já contornando o que falhou na prática,
# e diz onde a aba parou.
#
# Uso: abrir.sh <perfil> <url> [escopo]
# Saída final:
#   PASS sessão=<id> estado=<pronta|login|verificacao|carregando> gestos=<humanos|instantaneos> navegador=<id> url=<endereço sem a consulta>
#   FAIL <motivo>
#   pronta       página carregada, sem tela de login: siga com observe/read/extract na sessão;
#   login        caiu em tela de login: rode scripts/login.sh com a sessão e o destino;
#   verificacao  a página parece uma verificação de antirrobô (captcha, "atividade incomum", acesso
#                negado): leia a página; se for mesmo, pare, registre com pausa.sh e avise o usuário;
#   carregando   ainda carregando depois de ~20 s: observe de novo antes de concluir.
# Site em pausa (pausa.sh) não é aberto: o FAIL diz até quando.
#
# O que este script evita (04/12/2026, painel de vendedor que redireciona):
#   - `bsk open` em site que redireciona falha com "shared page control or observation changed"
#     e deixa a aba do agente em about:blank; `bsk sync` ali dá "page interaction coverage is
#     unavailable". Aqui a sessão é achada e a aba navega de novo.
#   - página com camada de carregamento lida cedo demais parece vazia ou "sem login".
#   - `bsk tab list --scope` não lista a aba do agente; só `--session` lista.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BSK="${BSK_BIN:-$HOME/.local/bin/bsk}"
PERFIL="${1:-}"
URL="${2:-}"
SCOPE="${3:-tarefa}"
export BSK_AUTO_START=0

die() { echo "FAIL $*"; exit 1; }
[[ -n "$PERFIL" && -n "$URL" ]] || die "uso: abrir.sh <perfil> <url> [escopo]"

# `|| true`: sob `set -e` e `pipefail`, o FAIL do preparo encerraria este script antes de repassar o motivo.
prep="$("$HERE/preparar.sh" "$PERFIL" | tail -1)" || true
[[ "$prep" == PASS* ]] || die "${prep#FAIL }"
instance="$(printf '%s\n' "$prep" | grep -o 'navegador=[0-9a-f]*' | cut -d= -f2 || true)"
gestos="$(printf '%s\n' "$prep" | grep -o 'gestos=[a-z]*' | cut -d= -f2 || true)"
[[ -n "$instance" ]] || die "o preparo não devolveu o navegador: $prep"

rc=0
pausa="$("$HERE/pausa.sh" conferir "$instance" "$URL")" || rc=$?
# 1 = em pausa; 2 = endereço sem site (arquivo local, about:), que não tem pausa a conferir.
[[ "$rc" -ne 1 ]] || die "${pausa}: houve bloqueio de antirrobô nesse site; não abra nem insista, use outra rota ou espere"

sessoes() { "$BSK" session list 2>/dev/null | awk -v i="$instance" 'NR > 1 && $2 == i {print $1}' || true; }
antes=" $(sessoes | tr '\n' ' ')"
out="$("$BSK" open "$URL" --browser "$instance" --scope "$SCOPE" 2>&1)" || true
sid="$(printf '%s\n' "$out" | grep -o 'session=[a-z0-9]*' | head -1 | cut -d= -f2 || true)"
if [[ -z "$sid" ]]; then
  # O open falhou no meio. A sessão desta tarefa é a que nasceu agora neste navegador; se nenhuma
  # nasceu, é a que o escopo pedido resolve (pela aba do agente). Nunca a sessão de outra tarefa.
  novas=""
  for s in $(sessoes); do [[ "$antes" == *" $s "* ]] || novas="$novas $s"; done
  novas="${novas# }"
  if [[ -n "$novas" && "$novas" != *" "* ]]; then
    sid="$novas"
  else
    aba="$("$BSK" cooperate sync --scope "$SCOPE" --json 2>/dev/null | python3 -c '
import json, sys
try:
    print(json.load(sys.stdin).get("tab_id") or "")
except Exception:
    print("")
' || true)"
    if [[ -n "$aba" ]]; then
      for s in $(sessoes); do
        if "$BSK" tab list --session "$s" 2>/dev/null | awk -v t="$aba" '$1 == t && $2 == "agent" {f = 1} END {exit !f}'; then sid="$s"; break; fi
      done
    fi
  fi
fi
[[ -n "$sid" ]] || die "o open não criou sessão: $(printf '%s\n' "$out" | head -1)"

tab_url() { "$BSK" tab list --session "$sid" 2>/dev/null | awk '$2 == "agent" {print $NF; exit}' || true; }

url="$(tab_url)"
if [[ -z "$url" || "$url" == "about:blank" ]]; then
  "$BSK" navigate "$URL" --session "$sid" >/dev/null 2>&1 || die "sessão $sid: a aba ficou em branco e não navegou"
fi

obs="$(mktemp -t bsk-obs)"
trap 'rm -f "$obs"' EXIT
# Pronta: sem camada de carregamento cobrindo tudo, com conteúdo além do título (painéis pesados
# ficam um tempo só com o título) e igual em duas leituras seguidas (página curta também conta).
state="carregando"
prev=-1
for _ in 1 2 3 4 5 6 7 8; do
  sleep 2.5   # `bsk wait-ms` não aceita --session; com ele a espera falhava em silêncio
  "$BSK" observe --session "$sid" >"$obs" 2>/dev/null || true
  n="$(wc -l <"$obs" | tr -d ' ')"
  if ! grep -q -E '(mask|modal) cover=100%' "$obs" && [[ "$n" -gt 5 && "$n" -eq "$prev" ]]; then
    state="pronta"; break
  fi
  prev="$n"
done
url="$(tab_url)"
base="${url%%[?#]*}"   # sem consulta nem fragmento: é ali que viajam destino embutido e token
# Login: campo de senha na página, ou endereço de login (host ou segmento inteiro do caminho, para
# não casar /authors nem /blog/login-seguro).
if grep -q -i -E 'textbox "(senha|password)' "$obs" ||
  [[ "$base" =~ ^https?://(accounts|login|signin|auth|sso)\. ]] ||
  [[ "$base" =~ /(login|log-in|signin|sign-in|sign_in|auth|sso|oauth2?|authorize)(/|$) ]]; then
  state="login"
fi
# Sinais genéricos de verificação de antirrobô, por comportamento da página e não por lista de sites.
# É só um aviso: quem confirma é o agente, lendo a página. O endereço de verificação vale sempre; o
# texto não troca `login` por `verificacao`, porque tela de login comum traz captcha.
if [[ "$base" =~ (captcha|/challenge|/verify|/verification|/blocked|bot-check|security-check|unusual) ]]; then
  state="verificacao"
elif [[ "$state" != login ]] &&
  grep -q -i -E 'captcha|n[ãa]o sou um rob[ôo]|not a robot|verify (that )?you are (a )?human|verifica[çc][ãa]o de seguran[çc]a|atividade (incomum|suspeita)|unusual (traffic|activity)|acesso negado|access denied|too many requests|muitas (solicita[çc][õo]es|tentativas)|page unavailable' "$obs"; then
  state="verificacao"
fi
echo "PASS sessão=$sid estado=$state gestos=${gestos:-instantaneos} navegador=$instance url=$base"
