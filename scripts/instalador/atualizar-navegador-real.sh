#!/bin/bash
# Navegador Real (macOS): atualiza a extensão instalada a partir do canal de distribuição.
# Canal = pasta (ex.: OneDrive sincronizado) ou endereço https com latest.json e o zip.
# Lê latest.json; se o build é outro, baixa o zip, confere o hash, confere o SHA256SUMS de dentro e a identidade
# (mesma chave da extensão instalada), copia por cima da pasta que o Chrome carrega e grava nr-build.json por último.
# A extensão percebe o nr-build.json novo e se recarrega sozinha em até ~5 s, quando não há ação em andamento.
# Uso: atualizar-navegador-real.sh [--canal <pasta|https://...>] [--pasta <pasta instalada>] [--forcar]
# Sem parâmetros, usa <dados>/canal.conf (gravado pelo instalador).
# Canal https privado: token em NR_CANAL_TOKEN (vai como "Authorization: Bearer").
# Compatível com o bash 3.2 do macOS.

set -u

if [ "$(uname -s)" = "Darwin" ]; then
  BASE="${NR_DATA_DIR:-$HOME/Library/Application Support/navegador-real}"
else
  BASE="${NR_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/navegador-real}"
fi
mkdir -p "$BASE"
CONF="$BASE/canal.conf"
LOG="$BASE/atualizar.log"
CANAL=""
PASTA=""
FORCAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --canal) CANAL="$2"; shift 2 ;;
    --pasta) PASTA="$2"; shift 2 ;;
    --forcar) FORCAR=1; shift ;;
    *) echo "parametro desconhecido: $1" >&2; exit 2 ;;
  esac
done
if [ -f "$CONF" ]; then
  [ -z "$CANAL" ] && CANAL="$(sed -n 's/^canal=//p' "$CONF" | head -n 1)"
  [ -z "$PASTA" ] && PASTA="$(sed -n 's/^pasta=//p' "$CONF" | head -n 1)"
fi
[ -z "$PASTA" ] && PASTA="$BASE/extensao"
if [ -z "$CANAL" ]; then echo "Informe --canal (pasta do canal ou https://...)." >&2; exit 2; fi

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "$LOG"
  echo "$1"
}

# Lê um campo de texto de um JSON: plutil (macOS) > python3 > sed (campos simples, como os nossos).
json_get() {
  local file="$1" key="$2" v=""
  if command -v plutil >/dev/null 2>&1; then
    v="$(plutil -extract "$key" raw -o - "$file" 2>/dev/null)" && { printf '%s' "$v"; return 0; }
  fi
  if command -v python3 >/dev/null 2>&1; then
    v="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8-sig")).get(sys.argv[2], ""))' "$file" "$key" 2>/dev/null)" && { printf '%s' "$v"; return 0; }
  fi
  tr -d '\r\n' < "$file" | sed -n 's/.*"'"$key"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
}

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else sha256sum "$1" | awk '{print $1}'; fi
}

extrair() {
  if command -v ditto >/dev/null 2>&1; then ditto -x -k "$1" "$2"
  elif command -v unzip >/dev/null 2>&1; then unzip -q "$1" -d "$2"
  else python3 -m zipfile -e "$1" "$2"; fi
}

buscar() {
  case "$CANAL" in
    http://*|https://*)
      if [ -n "${NR_CANAL_TOKEN:-}" ]; then
        curl -fsSL -H "Authorization: Bearer $NR_CANAL_TOKEN" -o "$2" "${CANAL%/}/$1"
      else
        curl -fsSL -o "$2" "${CANAL%/}/$1"
      fi ;;
    *) cp "$CANAL/$1" "$2" ;;
  esac
}

TMP="$(mktemp -d "${TMPDIR:-/tmp}/nr.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

falhar() { log "erro: $1"; exit 1; }

buscar latest.json "$TMP/latest.json" || falhar "nao consegui ler latest.json do canal ($CANAL)"
BUILD="$(json_get "$TMP/latest.json" build)"
ARQ="$(json_get "$TMP/latest.json" file)"
HASH="$(json_get "$TMP/latest.json" sha256)"
NOME="$(json_get "$TMP/latest.json" name)"
[ -n "$BUILD" ] && [ -n "$ARQ" ] && [ -n "$HASH" ] || falhar "latest.json incompleto"

INSTALADO=""
[ -f "$PASTA/nr-build.json" ] && INSTALADO="$(json_get "$PASTA/nr-build.json" build)"
if [ "$INSTALADO" = "$BUILD" ] && [ "$FORCAR" -eq 0 ]; then
  echo "Ja esta na versao do canal: $INSTALADO"
  exit 0
fi

buscar "$ARQ" "$TMP/pacote.zip" || falhar "nao consegui baixar $ARQ"
REAL="$(sha256 "$TMP/pacote.zip")"
[ "$REAL" = "$HASH" ] || falhar "hash do zip nao confere ($REAL)"
mkdir -p "$TMP/pacote"
extrair "$TMP/pacote.zip" "$TMP/pacote" || falhar "nao consegui extrair o zip"

while IFS= read -r linha || [ -n "$linha" ]; do
  linha="${linha%$'\r'}"
  [ -z "$linha" ] && continue
  esperado="${linha:0:64}"
  rel="${linha:66}"
  [ -f "$TMP/pacote/$rel" ] || falhar "SHA256SUMS cita arquivo ausente: $rel"
  [ "$(sha256 "$TMP/pacote/$rel")" = "$esperado" ] || falhar "SHA256SUMS nao confere: $rel"
done < "$TMP/pacote/SHA256SUMS"

case "$(json_get "$TMP/pacote/manifest.json" name)" in
  Bravelo | "Navegador Real") ;;
  *) falhar "o pacote nao e da extensao Bravelo" ;;
esac
CHAVE="$(json_get "$TMP/pacote/manifest.json" key)"
[ -n "$CHAVE" ] || falhar "o pacote nao tem a chave da extensao"
if [ -f "$PASTA/manifest.json" ]; then
  [ "$(json_get "$PASTA/manifest.json" key)" = "$CHAVE" ] || falhar "a pasta $PASTA tem outra extensao; nada foi copiado"
fi

mkdir -p "$PASTA" || falhar "nao consegui criar $PASTA"
# Sem pipe: uma cópia que falha encerra antes do nr-build.json (a extensão continua na versão anterior).
while IFS= read -r rel; do
  rel="${rel#./}"
  mkdir -p "$PASTA/$(dirname "$rel")" && cp "$TMP/pacote/$rel" "$PASTA/$rel" || falhar "copia falhou: $rel (nr-build.json mantido)"
done < <(cd "$TMP/pacote" && find . -type f ! -name nr-build.json)
cp "$TMP/pacote/nr-build.json" "$PASTA/nr-build.json" || falhar "nao consegui gravar nr-build.json"
log "atualizado: ${INSTALADO:-nada} -> $BUILD ($NOME)"
exit 0
