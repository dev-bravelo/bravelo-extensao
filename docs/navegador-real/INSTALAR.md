# Extensão Bravelo: preferências, atualização automática e publicação

Para instalar pela primeira vez, siga o [README](../../README.md#instalar). Até a 0.6.0 a extensão se chamava Navegador
Real; o ID é o mesmo (`imjcggnmmnfpfadmifaabjbolbhokbaj`), e os scripts e pastas de dados guardam o nome antigo.

## Preferências de uma instalação nova

| Preferência (popup) | Padrão | Efeito |
|---|---|---|
| Manter a página visível | ligado | foco emulado na sessão inteira: a página não fica oculta nem pisca a cada ação |
| Entrada humana | ligado | mouse com trajetória, clique de 60 a 150 ms, digitação tecla a tecla, rolagem em passos |
| Disjuntor de antirrobô | ligado | página de verificação conhecida: 60 min sem ações naquele site (ler e sair continuam liberados) |
| Scripts isolados | ligado | `evaluate` e scripts internos num mundo isolado; `"use main world";` no início do script volta ao mundo da página |
| Confirmar antes de tomar guias emprestadas | desligado | o agente pega uma aba já aberta sem perguntar na tela |
| Permitir solicitações de ajuda humana | desligado | o agente não pede ajuda na tela; avisa no chat |
| Abrir janelas do agente minimizadas | ligado | a janela do agente não toma a tela |

Num perfil onde a pessoa já mexeu nas chaves, vale o que ela escolheu. Enquanto a extensão não consegue ler a
configuração salva, as duas confirmações ficam ligadas.

O Chrome mostra a barra "começou a depurar este navegador" enquanto o agente trabalha. É o aviso dele para qualquer
extensão com essa permissão.

## Atualização automática (opcional)

Para manter várias máquinas na mesma versão. O **canal** é uma pasta sua, sincronizada entre elas (OneDrive, Google
Drive, Dropbox) ou servida por `https://`, com `latest.json`, o zip e os instaladores. Não há canal padrão.

**Publicar no canal**, na máquina que tem o código:

```text
node scripts/nr-release.mjs
node scripts/nr-publish.mjs --canal <pasta do canal>
```

A pasta também pode vir da variável `NR_CANAL`. O `latest.json` é gravado por último: quem atualiza no meio da
publicação ainda vê a versão anterior inteira.

**Instalar em cada máquina**, de dentro da pasta do canal:

| | macOS | Windows |
|---|---|---|
| Comando | `bash instalar-navegador-real.sh` | `powershell -ExecutionPolicy Bypass -File instalar-navegador-real.ps1` |
| Pasta para carregar no Chrome | `~/Library/Application Support/navegador-real/extensao` | `%LOCALAPPDATA%\navegador-real\extensao` |
| Atualiza de hora em hora por | `launchd`, `com.navegador-real.atualizar` | tarefa agendada "Navegador Real - atualizar" |
| Atualizar na hora | `bash ~/Library/Application\ Support/navegador-real/atualizar-navegador-real.sh` | `powershell -ExecutionPolicy Bypass -File %LOCALAPPDATA%\navegador-real\atualizar-navegador-real.ps1` |

Depois, uma vez por perfil do Chrome: modo do desenvolvedor, **Carregar sem compactação** e a pasta da tabela (o
instalador já copia o caminho). As versões seguintes entram sozinhas: o atualizador confere o hash do zip, o `SHA256SUMS`
de dentro e a chave da extensão, copia por cima e grava o `nr-build.json` por último; a extensão se recarrega em cerca de
5 s, quando não há ação em andamento. O registro fica em `atualizar.log`, na mesma pasta de dados.

- Canal `https://` fechado: token na variável `NR_CANAL_TOKEN`. Não grave o token em arquivo do repositório.
- Na máquina em que você desenvolve a extensão, não instale a tarefa: ela trocaria o seu build pelo do canal. Ali, use
  `node scripts/nr-deploy-local.mjs <pasta instalada>`.
- Atualizador instalado antes da 1.0.0 só aceita o nome "Navegador Real" e recusa a versão nova: rode uma vez o
  instalador novo.

## Publicar uma versão em Releases

```text
node scripts/bravelo-pacote.mjs <pasta>
gh release create bravelo-<versão> <pasta>/bravelo-extensao-<versão>.zip --title "Bravelo <versão>" --notes "<o que mudou>"
```

O `bravelo-pacote` recusa árvore com mudança sem commit. O zip leva o guia de instalação, `SHA256SUMS`, `LICENSE.txt` e
`AVISOS.txt`.

## Voltar atrás

1. Em `chrome://extensions`, desative o Bravelo.
2. Reative a extensão que você usava, se havia uma.
3. `bsk status` volta a listar o navegador dela. Nenhum dado do perfil muda com a troca.

Remover o Bravelo apaga só o que é dele: preferências, nome do navegador, pareamento com o `bsk` e uma pausa de antirrobô
em curso. A chave fixa preserva só o ID.

## Bancada (para quem desenvolve)

[evals/stealth/README.md](../../evals/stealth/README.md) mede os sinais que uma página vê;
`evals/painel/` roda uma tarefa inteira num painel falso. As duas usam Chrome for Testing, perfil temporário e um `bsk`
isolado na porta 52899, sem tocar no seu Chrome.
