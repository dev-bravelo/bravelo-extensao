# Origem da skill

Skill do Bravelo (`browser-skill`) montada em 2026-12-04 sobre a skill oficial do CLI do
[BrowserSkill](https://github.com/Tencent/BrowserSkill), da Tencent, licença MIT ([LICENSE](LICENSE), preservada).

| | |
| --- | --- |
| Versão | CLI, serviço e texto oficial 0.6.0, protocolo 2.0; a extensão Bravelo 1.1.0 usa a base 0.7.0 (protocolo 2.1), que aceita o `bsk` 0.6.0 |
| Tag | `cli-v0.6.0`, commit `84e3a245ad27e0482ec2763d623ac6e0fd885f92` |
| Pasta de origem | `crates/bsk-cli/skill/` |
| Cópia sem alteração | `references/` inteira e, no `SKILL.md`, as seções Safety, Workflow e References |
| Nossa | O resto do `SKILL.md` (o que a skill é, passo inicial, fluxo, agir como uma pessoa, login, regras, instalar a extensão, preparo, fonte e atualização, recuperação), `comportamento-humano.md`, `listas-e-arquivos.md`, `zip-collector.js`, `perfis.exemplo.tsv` e os scripts: no macOS `perfil.py`, `preparar.sh`, `abrir.sh`, `acao.sh`, `pausa.sh`, `login.sh`, `instalar-extensao.sh`, `bsk-servico.sh`; no Windows `comum.ps1` e os pares `.ps1` |
| Fora daqui | A seção MCP do original (os nomes e parâmetros das ferramentas `bsk_*` são assunto da skill de cada harness); o link "Dialogs" foi acrescentado à lista de referências |

## O que a skill é

- Serve à extensão Bravelo (antes Navegador Real, ID fixo `imjcggnmmnfpfadmifaabjbolbhokbaj`) e ao BrowserSkill da loja
  (`hhcmgoofomhgciiibhipgmgkgnoenaoi`). O CLI e o serviço `bsk` seguem os oficiais, sem alteração.
- Vale para macOS e Windows e para qualquer agente, e é conceitual: o que é de um site ou de uma finalidade fica em
  skill à parte.
- O perfil é achado pelos arquivos do Chrome (nome do perfil, extensão ligada, identificador da instância), sem depender
  do nome digitado no popup.
- A pausa depois de um bloqueio é da skill (`pausa.sh`, `pausa.ps1`), por site e por perfil.
- Só o carregamento da extensão no Chrome fica com o usuário.

## Conferência da cópia oficial

| Arquivo | SHA-256 (cópia da tag) |
| --- | --- |
| `SKILL.md` | `720db742b877bad4e85550e0b7388787f552d25216a5f8a5cb7d9b1033042280` |
| `LICENSE` | `45426ad9507fe1b922121f5af6a4669096e721980b4426609a4384da410f5114` |
| `references/cooperation.md` | `bd31e0398fb694319d59bb67cd1142359fb2225e309f01136afbc132986b0f8c` |
| `references/debugging.md` | `dbb18ccf52ba5e01b4f48ed7fb4c7be9bcca80a4995e75b973a2ed7773245400` |
| `references/environment.md` | `41ec42d4ab376630983c171eb51d585d27cb7e8925b1c1c0b167cb3d72a3d980` |
| `references/extraction.md` | `c9b9ae763553bf9d480bad15cc588dde5d1b648ec0239f3b8b33882b7bdb0e37` |
| `references/files.md` | `f17b84b457282ae77589d025390ce3988e67a5a1257de4465058f4f16ed1f915` |
| `references/help-and-recovery.md` | `6f847398dd04717fc200f31795c5ea8e9008cffc3765d5f2bbbede6ba4cd783f` |
| `references/interaction-details.md` | `46e48ec2dc2f542777d28a33d64b487473abc3c958179b0a38e011a865440f7e` |
| `references/native-dialogs.md` | `e4e25c173b7f65b3dd6b146e40e7d851c64c8f582047c3de8066f6b95a00abb9` |
| `references/recipes.md` | `3c8f73e1c4ba56c4c4aab283b92cb49f278591db2546af3af0350fe93c693443` |
| `references/screenshots-and-canvas.md` | `4faa8b40f86dede1f03d0c36f73eea6901772e8c5c265dca0e217c0381a64634` |
| `references/step-and-cache.md` | `fdc629896fe66e5087e395857d6c9131e40f72ab17a9d1645e90c8a28d14509a` |
| `references/tabs-and-profiles.md` | `5e2993a62cdc0324bd32ee76c1ffe576db3117a7646c845b6c61a7bb9d4cbd20` |
| `references/video.md` | `3668e255ccc3e4c1e08145993e9ac2c7db58bb65e793e7c205926c93b23e640c` |

## Instalação: o que dá e o que não dá para automatizar (08/12/2026)

Com fonte oficial e prova no macOS (Chrome 158). Serve para não repetir a pesquisa.

| Caminho | Situação | Como foi conferido |
| --- | --- | --- |
| `--load-extension` na linha de comando | Morto no Chrome de marca desde a versão 137; religar a chave antiga (`--disable-features=DisableLoadExtensionCommandLineSwitch`) também não carrega | Prova em perfil temporário sem janela: nenhum dos dois carregou; aviso oficial do Chromium (abril/2025) |
| Protocolo de depuração (`Extensions.loadUnpacked`) | Instala sem clique, por porta ou canal direto, sem flag extra, mas **só até o Chrome fechar**: ao reabrir, a extensão e o registro somem, com ou sem modo desenvolvedor | Prova em perfil temporário sem janela. Não provado com janela. No Chrome do dia a dia a conexão de depuração só existe se o usuário ligar `chrome://inspect/#remote-debugging` e clicar em Permitir a cada conexão |
| Arquivo `External Extensions/<id>.json` (Mac, por usuário, sem senha) ou registro do Windows | Funciona só para extensão hospedada na loja do Chrome; o Chrome mostra uma caixa e o usuário ativa | Documentação oficial |
| Política `ExtensionInstallForcelist` / `ExtensionSettings` | Instala sem clique e sem a loja só em máquina gerenciada (domínio, MDM ou Chrome Enterprise Core); o usuário não consegue desligar a extensão | Definição da política no código do Chromium |
| Editar `Secure Preferences` ou ligar a depuração remota pelos arquivos do perfil | Recusado: é a técnica de programa malicioso, o Chrome protege esses arquivos e a documentação avisa que distribuir fora dos métodos oficiais marca o programa como indesejado | Documentação oficial; não testado de propósito |
| Loja do Chrome (pública, não listada ou privada) | Único caminho de um clique para leigo, com atualização automática. As três visibilidades passam pela mesma revisão | Documentação oficial. As permissões do Navegador Real são idênticas às do BrowserSkill já aprovado na loja (conferido nos dois manifestos) |

Ainda não provado: automação dos cliques em `chrome://extensions` (Acessibilidade no Mac, UI Automation no Windows),
abrir `chrome://extensions` por AppleScript no Chrome 158 e arrastar a pasta da extensão para a página em vez de usar
a janela de arquivos.
