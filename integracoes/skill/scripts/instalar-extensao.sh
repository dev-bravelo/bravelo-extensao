#!/bin/bash
# Instala (ou atualiza) a extensão Bravelo no Chrome do dia a dia do usuário, no macOS,
# fazendo sozinho tudo o que dá e parando só no passo que o Chrome não deixa automatizar.
#
# Uso:
#   instalar-extensao.sh preparar            sem ação do usuário: código, compilação, conferência e
#                                            cópia para a pasta fixa que o Chrome carrega
#   instalar-extensao.sh preparar --canal <pasta|https://...>
#                                            máquina sem o código: instala de um canal já publicado
#   instalar-extensao.sh perfil "<perfil>"   por perfil: abre o Chrome nesse perfil, com o caminho da
#                                            pasta já copiado, e espera o usuário carregar a extensão.
#                                            Rode em segundo plano (run_in_background) e avise o
#                                            usuário no chat na mesma hora.
#   instalar-extensao.sh perfil "<perfil>" --sem-abrir
#                                            só espera de novo, sem abrir outra janela (a anterior
#                                            expirou e o usuário ainda vai fazer os cliques)
# Saída final: PASS … ou FAIL …; o detalhe fica em <dados>/instalar.log.
#
# O que fica com o usuário, uma vez por perfil (o Chrome oficial não aceita por script: a opção de
# linha de comando --load-extension saiu no Chrome 137, e a página chrome://extensions não é
# automatizável):
#   1. abrir chrome://extensions (o Chrome não aceita esse endereço vindo de fora);
#   2. ligar o "Modo do desenvolvedor";
#   3. desativar (sem remover) o BrowserSkill da loja, se estiver ligado;
#   4. "Carregar sem compactação" e escolher a pasta (Cmd+Shift+G, colar, Enter).
# Versão nova: rode `preparar` de novo; a extensão já carregada se recarrega sozinha em ~5 s.
#
# <dados> = ~/Library/Application Support/navegador-real   (pasta fixa: <dados>/extensao)
# Código: o repositório onde esta skill está; fora dele, $NAVEGADOR_REAL_REPO ou ~/bravelo-extensao, clonado se faltar.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# A pasta do agente é um atalho: -P acha o repositório de verdade.
DESTE="$(cd -P "$HERE/../../.." && pwd -P)"
[[ -f "$DESTE/apps/extension/package.json" ]] || DESTE="$HOME/bravelo-extensao"
REPO="${NAVEGADOR_REAL_REPO:-$DESTE}"
DADOS="${NR_DATA_DIR:-$HOME/Library/Application Support/navegador-real}"
CANAL="$DADOS/canal"
PASTA="$DADOS/extensao"
LOG="$DADOS/instalar.log"
ESPERA_S="${NR_INSTALAR_ESPERA:-600}"
ID_REAL="imjcggnmmnfpfadmifaabjbolbhokbaj"
FORA_DA_EXTENSAO=(':(exclude)integracoes' ':(exclude)docs' ':(exclude)README.md' ':(exclude)AGENTS.md' ':(exclude)CLAUDE.md' ':(exclude).gitattributes' ':(exclude).gitignore' ':(exclude)scripts/nr-skill.mjs' ':(exclude)scripts/conectar-agentes.mjs')

die() { echo "FAIL $*"; exit 1; }
passo() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >>"$LOG"; echo "$*"; }
rodar() { "$@" >>"$LOG" 2>&1; }

[[ "$(uname -s)" == Darwin ]] || die "só macOS; no Windows use scripts\\instalar-extensao.ps1"
mkdir -p "$DADOS"

final_preparar() {
  local build
  [[ -f "$PASTA/manifest.json" ]] || die "a pasta $PASTA ficou sem manifest.json"
  build="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("build",""))' "$PASTA/nr-build.json" 2>/dev/null || true)"
  echo "PASS extensão pronta em \"$PASTA\" (build ${build:-?}); falta carregar em cada perfil: instalar-extensao.sh perfil \"<perfil>\""
}

# Máquina sem o código: instala direto de um canal já publicado (pasta sincronizada ou https).
# Aqui o agendamento de atualização do instalador do repositório fica ligado, porque o canal é externo.
do_canal() {
  local canal="$1" inst
  case "$canal" in
    http://*|https://*)
      inst="$(mktemp -t nr-instalar)"
      if [[ -n "${NR_CANAL_TOKEN:-}" ]]; then
        curl -fsSL -H "Authorization: Bearer $NR_CANAL_TOKEN" -o "$inst" "${canal%/}/instalar-navegador-real.sh" || die "não consegui baixar o instalador do canal"
      else
        curl -fsSL -o "$inst" "${canal%/}/instalar-navegador-real.sh" || die "não consegui baixar o instalador do canal"
      fi ;;
    *)
      inst="$canal/instalar-navegador-real.sh"
      [[ -f "$inst" ]] || die "o canal $canal não tem instalar-navegador-real.sh" ;;
  esac
  sem_sessao_aberta
  passo "instalando a partir do canal $canal"
  rodar /bin/bash "$inst" --canal "$canal" --pasta "$PASTA" --sem-abrir || die "a instalação pelo canal falhou; veja $DADOS/atualizar.log"
  final_preparar
}

# Instalar por cima recarrega a extensão já carregada e derruba toda sessão aberta, de qualquer conversa
# (aconteceu em 08/12/2026). Por isso a instalação na pasta fixa não roda com sessão aberta.
sem_sessao_aberta() {
  [[ "${NR_MESMO_COM_SESSAO:-}" == 1 ]] && return 0
  local n
  n="$(BSK_AUTO_START=0 "${BSK_BIN:-$HOME/.local/bin/bsk}" session list 2>/dev/null | awk 'NR > 1 && NF >= 2' | wc -l | tr -d ' ' || true)"
  [[ "${n:-0}" -eq 0 ]] || die "há $n sessão(ões) aberta(s) no navegador (bsk session list): instalar agora recarrega a extensão e derruba essas sessões. Espere fecharem; só com o aceite do usuário rode de novo com NR_MESMO_COM_SESSAO=1"
}

preparar() {
  if [[ "${1:-}" == --canal ]]; then
    [[ -n "${2:-}" ]] || die "uso: instalar-extensao.sh preparar --canal <pasta|https://...>"
    do_canal "$2"; return
  fi
  local falta=""
  for t in git node pnpm; do command -v "$t" >/dev/null 2>&1 || falta="$falta $t"; done
  [[ -z "$falta" ]] || die "faltam ferramentas:$falta (Node 22+ e pnpm 10: corepack enable)"

  if [[ ! -e "$REPO/.git" ]]; then
    passo "clonando o repositório em $REPO"
    rodar git clone https://github.com/dev-bravelo/bravelo-extensao.git "$REPO" || die "clone falhou; veja $LOG"
  else
    rodar git -C "$REPO" pull --ff-only || passo "aviso: não atualizei o repositório (sem rede ou alteração local); sigo com o que está no disco"
  fi

  local sha versao nome release
  sha="$(git -C "$REPO" rev-parse --short=8 HEAD)"
  versao="$(node -p "require('$REPO/apps/extension/package.json').version")"
  nome="navegador-real-$versao-$sha"
  release="$DADOS/release/$nome"

  # Commit que só mexeu na skill, na documentação ou nos scripts da skill não muda a extensão: não recompila
  # nem reinstala, porque reinstalar recarrega a extensão e encerra as sessões abertas. Vale só para build de
  # release (id "<commit>-<carimbo>"); build de desenvolvimento ("-dev-") segue o caminho normal.
  # A lista abaixo é do que NÃO entra na extensão; qualquer outro arquivo alterado recompila.
  local instalado=""
  if [[ -f "$PASTA/manifest.json" ]]; then
    instalado="$(python3 -c '
import json, re, sys
m = re.fullmatch(r"([0-9a-f]{7,40})-[0-9a-z]+", str(json.load(open(sys.argv[1])).get("build", "")))
print(m.group(1) if m else "")
' "$PASTA/nr-build.json" 2>/dev/null || true)"
  fi
  if [[ -n "$instalado" ]] && git -C "$REPO" cat-file -e "$instalado^{commit}" 2>/dev/null \
     && git -C "$REPO" diff --quiet "$instalado" HEAD -- . "${FORA_DA_EXTENSAO[@]}" 2>/dev/null; then
    passo "a extensão instalada já tem o código atual: do commit $instalado até $sha só mudaram a skill e a documentação"
    final_preparar; return
  fi

  if [[ ! -f "$release/manifest.json" ]]; then
    passo "compilando $nome (alguns minutos na primeira vez)"
    (cd "$REPO" && rodar pnpm install --frozen-lockfile --filter '@browser-skill/extension...') || die "pnpm install falhou; veja $LOG"
    (cd "$REPO" && rodar node scripts/nr-release.mjs) || die "a compilação falhou; veja $LOG"
    [[ -f "$release/manifest.json" ]] || die "a compilação terminou sem gerar $release; veja $LOG"
  fi

  (cd "$REPO" && rodar node scripts/nr-publish.mjs --release "$release" --canal "$CANAL") || die "não consegui publicar no canal local; veja $LOG"
  # O instalador do repositório confere o hash do zip, o SHA256SUMS de dentro e a identidade da extensão.
  # Sem agendamento: o canal é local, então atualizar é rodar este `preparar` de novo.
  sem_sessao_aberta
  rodar /bin/bash "$CANAL/instalar-navegador-real.sh" --canal "$CANAL" --pasta "$PASTA" --sem-tarefa --sem-abrir || die "a instalação na pasta fixa falhou; veja $DADOS/atualizar.log"
  final_preparar
}

estado_do_perfil() {  # imprime "real=<ligada|desligada|ausente> loja=<…> pasta=<Profile N> nome=<nome>"
  python3 - "$HERE/perfil.py" "$1" "$HERE/../perfis.tsv" <<'PY'
import importlib.util
import sys

spec = importlib.util.spec_from_file_location("perfil", sys.argv[1])
perfil = importlib.util.module_from_spec(spec)
spec.loader.exec_module(perfil)
pedido = sys.argv[2]
nome = perfil.apelidos(sys.argv[3]).get(pedido.casefold(), pedido)
achados = [(p, n) for p, n in perfil.perfis().items() if n.casefold() == nome.casefold()]
if len(achados) != 1:
    print("erro=" + ("perfil não existe no Chrome" if not achados else "nome de perfil repetido"))
    sys.exit(0)
pasta, nome = achados[0]
estado = perfil.extensoes(pasta)
print(f"real={estado[perfil.NAVEGADOR_REAL] or 'ausente'}\tloja={estado[perfil.LOJA] or 'ausente'}\tpasta={pasta}\tnome={nome}")
PY
}

campo() { printf '%s\n' "$1" | tr '\t' '\n' | sed -n "s/^$2=//p" | head -1; }

perfil() {
  local pedido="${1:-}" abrir=1 linha dir nome real loja prep
  [[ -n "$pedido" ]] || die "uso: instalar-extensao.sh perfil \"<perfil>\" [--sem-abrir]"
  [[ "${2:-}" != --sem-abrir ]] || abrir=0
  [[ -f "$PASTA/manifest.json" ]] || die "a extensão ainda não está na pasta fixa: rode antes instalar-extensao.sh preparar"

  linha="$(estado_do_perfil "$pedido")"
  [[ "$linha" != erro=* ]] || die "\"$pedido\": ${linha#erro=} (perfis: $(python3 "$HERE/perfil.py" listar | cut -f2 | tr '\n' ',' | sed 's/,$//'))"
  dir="$(campo "$linha" pasta)"; nome="$(campo "$linha" nome)"
  real="$(campo "$linha" real)"; loja="$(campo "$linha" loja)"

  if [[ "$real" != ligada || "$loja" == ligada ]]; then
    printf '%s' "$PASTA" | pbcopy
    # Este é um passo do usuário, então a janela vem para a frente (como na tela de login).
    # O Chrome não abre endereço chrome:// vindo de fora (08/12/2026, Chrome 158: abriu "Nova guia"),
    # por isso o primeiro passo do usuário é digitar o endereço.
    if [[ "$abrir" -eq 1 ]]; then
      open -n -a "Google Chrome" --args --profile-directory="$dir" || die "não consegui abrir o Chrome no perfil \"$nome\""
    fi
    passo "aguardando o usuário no perfil \"$nome\" (até $((ESPERA_S / 60)) min)"
    echo "PEÇA AO USUÁRIO, na janela do Chrome do perfil \"$nome\":"
    echo "  1. digitar chrome://extensions na barra de endereço e apertar Enter"
    echo "  2. ligar \"Modo do desenvolvedor\" (canto superior direito)"
    [[ "$loja" != ligada ]] || echo "  3. desligar a chave do \"BrowserSkill\" da loja (sem remover)"
    [[ "$real" != ausente ]] || echo "  4. \"Carregar sem compactação\" -> Cmd+Shift+G -> Cmd+V (o caminho já está copiado) -> Enter -> Selecionar"
    [[ "$real" != desligada ]] || echo "  4. ligar a chave do \"Bravelo\" (antes \"Navegador Real\"), que já está na lista"
    local ok=0
    for _ in $(seq 1 $((ESPERA_S / 3))); do
      sleep 3
      linha="$(estado_do_perfil "$pedido")"
      if [[ "$(campo "$linha" real)" == ligada && "$(campo "$linha" loja)" != ligada ]]; then ok=1; break; fi
    done
    [[ "$ok" -eq 1 ]] || die "o perfil \"$nome\" não ficou com a extensão Bravelo ligada em $((ESPERA_S / 60)) min (real=$(campo "$linha" real), loja=$(campo "$linha" loja)); pare e conte ao usuário, sem pedir de novo"
  fi

  # `|| true`: sob `set -e` e `pipefail`, o FAIL do preparo encerraria este script sem repassar o motivo.
  prep="$("$HERE/preparar.sh" "$nome" | tail -1)" || true
  [[ "$prep" == PASS* ]] || die "extensão carregada no perfil \"$nome\", mas ainda sem conexão: ${prep#FAIL }"
  passo "perfil \"$nome\" pronto"
  echo "$prep"
}

case "${1:-}" in
  preparar) shift; preparar "$@" ;;
  perfil) shift; perfil "$@" ;;
  *) die "uso: instalar-extensao.sh preparar [--canal <pasta|https://...>] | perfil \"<perfil>\"" ;;
esac
