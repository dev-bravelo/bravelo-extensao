#!/usr/bin/env python3
"""Lê, sem alterar nada, os arquivos do Chrome do dia a dia para a skill browser-skill (macOS).

  perfil.py listar [--todos]
      perfis em uso (os registrados em perfis.tsv para este sistema), um por linha: "<pasta>\t<nome>\t<extensão ligada>\t<gestos>";
      com --todos, todos os perfis do Chrome, com uma 5ª coluna "em uso" ou "legado" (só para diagnóstico)
  perfil.py resolver <nome ou apelido> [perfis.tsv]
      "<pasta>\t<nome>\t<id da extensão>\t<gestos>"; sai com 1 e o motivo em stderr quando não dá
  perfil.py instancia <pasta> <id da extensão> <id> [<id>...]
      entre os navegadores conectados dados, o que pertence a esse perfil (vazio se nenhum)
  perfil.py padrao [perfis.tsv]
      o apelido do perfil padrão: a primeira linha deste sistema no registro; sai com 1 se não há nenhuma

Só o Chrome do dia a dia (pasta padrão). perfis.tsv: "<apelido>\t<perfil no Chrome>\t<sistema>\t<harness>\t<observação>";
linha de outro sistema (macos, windows, linux) é ignorada; harness e observação são para os agentes.
"gestos": humanos = extensão Bravelo (trajetória de mouse, tecla a tecla); instantaneos = BrowserSkill
da loja (ponteiro teleportado, texto colado); - = nenhuma das duas ligada no perfil.
Nunca imprime conteúdo dos arquivos da extensão: ali também fica o segredo do pareamento.
"""
import json
import os
import re
import sys

CHROME = os.path.expanduser("~/Library/Application Support/Google/Chrome")
SISTEMA = {"darwin": "macos", "win32": "windows"}.get(sys.platform, "linux")
TSV_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "perfis.tsv")
NAVEGADOR_REAL = "imjcggnmmnfpfadmifaabjbolbhokbaj"
LOJA = "hhcmgoofomhgciiibhipgmgkgnoenaoi"


def falhar(msg):
    print(msg, file=sys.stderr)
    sys.exit(1)


def perfis():
    try:
        with open(os.path.join(CHROME, "Local State"), encoding="utf-8") as f:
            cache = json.load(f).get("profile", {}).get("info_cache", {})
    except (OSError, ValueError):
        falhar("Chrome sem Local State; ele está instalado e já foi aberto?")
    return {pasta: (info.get("name") or pasta) for pasta, info in cache.items()}


def extensoes(pasta):
    """Estado de cada extensão no perfil: 'ligada', 'desligada' ou None (ausente)."""
    settings = {}
    for nome in ("Preferences", "Secure Preferences"):
        try:
            with open(os.path.join(CHROME, pasta, nome), encoding="utf-8") as f:
                settings.update(json.load(f).get("extensions", {}).get("settings", {}))
        except (OSError, ValueError):
            continue
    estado = {}
    for ext in (NAVEGADOR_REAL, LOJA):
        item = settings.get(ext)
        if not isinstance(item, dict) or not any(k in item for k in ("path", "location", "manifest")):
            estado[ext] = None
        elif item.get("disable_reasons") or item.get("state") == 0:
            estado[ext] = "desligada"
        else:
            estado[ext] = "ligada"
    return estado


def escolher(pasta, nome):
    """(id da extensão em uso, gestos) ou (None, motivo)."""
    estado = extensoes(pasta)
    real, loja = estado[NAVEGADOR_REAL], estado[LOJA]
    if real == "ligada" and loja == "ligada":
        return None, (
            f'no perfil "{nome}" a extensão Bravelo e o BrowserSkill da loja estão ligados e disputam as abas: '
            "peça ao usuário para desativar (sem remover) o BrowserSkill da loja em chrome://extensions"
        )
    if real == "ligada":
        return NAVEGADOR_REAL, "humanos"
    if loja == "ligada":
        return LOJA, "instantaneos"
    if real == "desligada" or loja == "desligada":
        return None, (
            f'a extensão está desativada no perfil "{nome}": peça ao usuário para ativá-la em chrome://extensions '
            "(o Chrome leva alguns segundos para gravar a mudança)"
        )
    return None, f'o perfil "{nome}" não tem a extensão instalada: veja Instalar a extensão no SKILL.md'


def apelidos(caminho):
    """apelido (minúsculas) -> perfil no Chrome, só das linhas deste sistema (sistema vazio vale em qualquer um)."""
    mapa = {}
    if not caminho:
        return mapa
    try:
        with open(caminho, encoding="utf-8") as f:
            for linha in f:
                if linha.startswith("#") or not linha.strip():
                    continue
                partes = linha.rstrip("\n").split("\t")
                sistema = partes[2].strip().casefold() if len(partes) > 2 else ""
                if sistema and sistema != SISTEMA:
                    continue
                if len(partes) >= 2 and partes[0].strip() and partes[1].strip():
                    mapa[partes[0].strip().casefold()] = partes[1].strip()
    except OSError:
        pass
    return mapa


def padrao(tsv):
    """Apelido da primeira linha deste sistema no registro (os dicionários do Python guardam a ordem de entrada)."""
    for apelido in apelidos(tsv):
        print(apelido)
        return
    ligados = [nome for pasta, nome in perfis().items() if extensoes(pasta)[NAVEGADOR_REAL] == "ligada"]
    if len(ligados) == 1:
        print(ligados[0])
        return
    falhar(f"nenhum perfil registrado para {SISTEMA} em perfis.tsv: registre um (seção Registro de perfis do SKILL.md)")


def em_uso(tsv):
    """Nomes dos perfis registrados em perfis.tsv (2ª coluna), em minúsculas."""
    return {nome.casefold() for nome in apelidos(tsv).values()}


def resolver(pedido, tsv):
    todos = perfis()
    nome = apelidos(tsv).get(pedido.casefold(), pedido)
    achados = [(p, n) for p, n in todos.items() if n.casefold() == nome.casefold()]
    if not achados:
        nomes = ", ".join(sorted(n for n in todos.values() if n.casefold() in em_uso(tsv or TSV_PADRAO))) or "nenhum"
        falhar(f'o Chrome do usuário não tem o perfil "{nome}"; perfis em uso: {nomes}')
    if len(achados) > 1:
        com_ligada = [(p, n) for p, n in achados if "ligada" in extensoes(p).values()]
        com_instalada = [(p, n) for p, n in achados if any(v is not None for v in extensoes(p).values())]
        if len(com_ligada) == 1:
            achados = com_ligada
        elif len(com_instalada) == 1:
            achados = com_instalada
        else:
            falhar(f'há {len(achados)} perfis chamados "{nome}" no Chrome; peça ao usuário para renomear um deles')
    pasta, nome = achados[0]
    ext, gestos = escolher(pasta, nome)
    if ext is None:
        falhar(gestos)
    print(f"{pasta}\t{nome}\t{ext}\t{gestos}")


def instancia(pasta, ext, ids):
    base = os.path.join(CHROME, pasta, "Local Extension Settings", ext)
    dados = []
    try:
        for arquivo in sorted(os.listdir(base)):
            caminho = os.path.join(base, arquivo)
            if os.path.isfile(caminho):
                try:
                    with open(caminho, "rb") as f:
                        dados.append(f.read())
                except OSError:
                    continue
    except OSError:
        return
    validos = [i for i in ids if re.fullmatch(r"[0-9a-f]{6,64}", i)]
    # O id fica gravado como texto JSON ("4af57579"); a forma sem aspas cobre bloco comprimido.
    for forma in ('"{}"', "{}"):
        for i in validos:
            agulha = forma.format(i).encode()
            if any(agulha in d for d in dados):
                print(i)
                return


def listar(todos=False, tsv=TSV_PADRAO):
    registrados = em_uso(tsv)
    for pasta, nome in sorted(perfis().items(), key=lambda par: par[1].casefold()):
        situacao = "em uso" if nome.casefold() in registrados else "legado"
        if not todos and situacao == "legado":
            continue
        ext, gestos = escolher(pasta, nome)
        rotulo = {NAVEGADOR_REAL: "Bravelo", LOJA: "BrowserSkill da loja"}.get(ext)
        if rotulo is None:
            estados = set(extensoes(pasta).values())
            rotulo = (
                "as duas ligadas (desativar a da loja)" if estados == {"ligada"}
                else "extensão desativada" if "desligada" in estados
                else "sem extensão"
            )
        linha = f"{pasta}\t{nome}\t{rotulo}\t{gestos if ext else '-'}"
        print(f"{linha}\t{situacao}" if todos else linha)


def main(argv):
    if len(argv) >= 2 and argv[1] == "listar":
        listar(todos="--todos" in argv[2:])
    elif len(argv) >= 3 and argv[1] == "resolver":
        resolver(argv[2], argv[3] if len(argv) > 3 else "")
    elif len(argv) >= 5 and argv[1] == "instancia":
        instancia(argv[2], argv[3], argv[4:])
    elif len(argv) >= 2 and argv[1] == "padrao":
        padrao(argv[2] if len(argv) > 2 else TSV_PADRAO)
    else:
        falhar(__doc__.strip())


if __name__ == "__main__":
    main(sys.argv)
