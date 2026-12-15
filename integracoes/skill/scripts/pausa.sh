#!/bin/bash
# Pausa por site depois de um bloqueio de antirrobô. Vale para qualquer site: quem decide que houve
# bloqueio é o agente, lendo a página (sinais no SKILL.md); este script só guarda e cobra a pausa.
# A pausa é do par navegador + site: o bloqueio marca a conta logada naquele perfil, não o site todo.
#
# Uso:
#   pausa.sh registrar <navegador> <url> [minutos] [motivo...]   padrão 60 min; repetir só estende, nunca encurta
#   pausa.sh conferir  <navegador> <url>      exit 0 "LIVRE site=…"  |  exit 1 "PAUSA site=… até=… motivo=…"
#                                             exit 2 = endereço sem site (uso errado), não é pausa
#   pausa.sh listar                           pausas ainda ativas
#   pausa.sh liberar   <navegador> <url>      só a pedido do usuário
# <navegador> é o id devolvido pelo preparar.sh (navegador=<id>). O abrir.sh e o acao.sh já conferem.
# Guarda em ~/Library/Application Support/browser-skill/pausas.tsv (fora da skill: é estado, não regra).
set -euo pipefail

ESTADO="${BROWSER_SKILL_ESTADO:-$HOME/Library/Application Support/browser-skill}"
mkdir -p "$ESTADO"

exec python3 - "$ESTADO/pausas.tsv" "$@" <<'PY'
import os
import sys
import time
from urllib.parse import urlsplit

arquivo, args = sys.argv[1], sys.argv[2:]
SEGUNDO_NIVEL = {"com", "co", "net", "org", "gov", "edu", "ind"}


def uso():
    print("FAIL uso: pausa.sh registrar|conferir|liberar <navegador> <url> [minutos] [motivo] | pausa.sh listar")
    sys.exit(2)


def site(url):
    host = (urlsplit(url if "://" in url else "https://" + url).hostname or "").lower()
    if not host:
        print(f"FAIL endereço inválido: {url}")
        sys.exit(2)
    partes = host.split(".")
    if len(partes) <= 2 or partes[-1].isdigit():
        return host
    # loja.exemplo.com.br -> exemplo.com.br ; painel.exemplo.com -> exemplo.com
    n = 3 if len(partes[-1]) == 2 and partes[-2] in SEGUNDO_NIVEL else 2
    return ".".join(partes[-n:])


def ler():
    linhas = []
    try:
        with open(arquivo, encoding="utf-8") as f:
            for linha in f:
                p = linha.rstrip("\n").split("\t")
                if len(p) >= 4 and p[2].isdigit():
                    linhas.append(p + [""] * (5 - len(p)))
    except OSError:
        pass
    agora = int(time.time())
    return [p for p in linhas if int(p[2]) > agora]


def gravar(linhas):
    tmp = arquivo + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for p in linhas:
            f.write("\t".join(p) + "\n")
    os.replace(tmp, arquivo)


def hora(epoch):
    return time.strftime("%d/%m %H:%M", time.localtime(int(epoch)))


if not args:
    uso()
acao = args[0]
if acao == "listar":
    ativas = ler()
    for p in ativas:
        print(f"PAUSA navegador={p[0]} site={p[1]} até={hora(p[2])} desde={p[3]} motivo={p[4] or '-'}")
    if not ativas:
        print("nenhuma pausa ativa")
    sys.exit(0)
if len(args) < 3 or acao not in ("registrar", "conferir", "liberar"):
    uso()
navegador, alvo = args[1], site(args[2])
linhas = ler()
atual = next((p for p in linhas if p[0] == navegador and p[1] == alvo), None)

if acao == "conferir":
    if atual:
        print(f"PAUSA site={alvo} até={hora(atual[2])} motivo={atual[4] or '-'}")
        sys.exit(1)
    print(f"LIVRE site={alvo}")
elif acao == "registrar":
    minutos = 60
    resto = args[3:]
    if resto and resto[0].isdigit():
        minutos, resto = int(resto[0]), resto[1:]
    if minutos < 1:
        print("FAIL a pausa precisa de pelo menos 1 minuto (o padrão é 60)")
        sys.exit(2)
    motivo = " ".join(resto).replace("\t", " ").replace("\n", " ")
    ate = int(time.time()) + minutos * 60
    if atual:
        # Registrar de novo só estende: encurtar seria um jeito de furar o `liberar`, que é do usuário.
        ate = max(ate, int(atual[2]))
        motivo = motivo or atual[4]
    linhas = [p for p in linhas if p is not atual]
    linhas.append([navegador, alvo, str(ate), time.strftime("%Y-%m-%d %H:%M"), motivo])
    gravar(linhas)
    print(f"PASS pausa site={alvo} até={hora(ate)}")
else:
    gravar([p for p in linhas if p is not atual])
    print(f"PASS liberado site={alvo}" if atual else f"LIVRE site={alvo} (não havia pausa)")
PY
