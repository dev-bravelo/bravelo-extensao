# Comportamento humano: o porquê e a evidência

Detalhe das regras de [Agir como uma pessoa](SKILL.md#agir-como-uma-pessoa). As regras valem para qualquer site em que
o usuário está logado; os números e os casos abaixo são o que já foi medido, com data e lugar, e servem de ponto de
partida. Achado novo (outro site, outro limite, outro sinal) entra aqui, com data.

## O que o site enxerga

O agente trabalha no perfil do usuário: para o site, cada pedido e cada clique é o usuário. O que denuncia a automação
não é o login, é o padrão. Um site com proteção costuma gravar:

| O que grava | Como uma pessoa aparece | Como a automação comum aparece |
| --- | --- | --- |
| Movimento do ponteiro | dezenas de pontos numa curva até o alvo | um ponto só, já em cima do alvo |
| Clique | botão apertado por 60 a 150 ms | apertar e soltar em 2 a 3 ms |
| Digitação | uma tecla por vez, com intervalos | texto inteiro de uma vez, sem tecla, evento marcado como não confiável |
| Rolagem | passos de roda do mouse | salto direto |
| Página | visível e em foco | escondida e sem foco |
| Chamadas de script | nenhuma vinda de fora | funções da página chamadas por código injetado |
| Ritmo | pausas, leitura, poucos passos seguidos | muitas trocas de página em sequência, pedidos em série |

Medido em 05/12/2026, numa página neutra com gravador de eventos, com o BrowserSkill da loja: página `hidden` e sem
foco (aparece por cerca de 170 ms em volta de cada clique), clique com um `mousemove` no ponto exato e 3 ms entre
apertar e soltar, `fill` sem evento de tecla e com `input` não confiável. Num teste público de detecção de robô, tudo
passou menos um item: a página viu uma função dela ser chamada por um `evaluate`.

## O que a extensão Bravelo resolve

Quatro proteções, ligadas por padrão no popup; o agente não desliga:

| Proteção | O que faz |
| --- | --- |
| Página visível | mantém a página da janela do agente visível e em foco o tempo todo |
| Entrada humana | ponteiro em curva (12 a 60 pontos), clique de 60 a 150 ms, digitação tecla a tecla no teclado ABNT2, rolagem em passos de 100 px, sem `input`/`change` fabricados |
| Scripts isolados | os scripts internos e o `evaluate` rodam num mundo isolado, que a página não enxerga |
| Pausa de antirrobô | ao cair numa página de verificação conhecida, bloqueia ações naquele site por 60 min (`permission_denied`, `data.breaker: "antibot"`) |

Medido no banco de testes do repositório (Chrome 158, 06/12/2026): clique de 2 ms para 85 a 117 ms, de 1 para 24 a 33
movimentos por clique, eventos não confiáveis de 1 para 0, foco de 63% para 100%, e o item de "script no mundo
principal" deixou de ser detectado. No uso real, em 06/12/2026 no Windows, uma tarefa longa num painel de vendedor
(campanha com 571 variações em 6 páginas, cerca de 2 h de ações) terminou sem bloqueio; cada ação leva de 1 a 3 s.

**No Mac, medido em 08/12/2026** com gravador de eventos (Chrome 158): os gestos saem humanos também fora do Windows,
com tecla apertada e solta a cada caractere (o layout ABNT2 é mantido). Números em
[Validação por máquina](#validação-por-máquina).

## Onde a extensão cede em silêncio

Nesses casos o gesto deixa de ser humano sem avisar. Evite cair neles em site vigiado:

- **Texto com mais de 120 caracteres** ou **com quebra de linha**: é colado de uma vez. Preencha em partes menores
  quando o campo for sensível.
- **Caractere sem tecla** (emoji e afins): entra como texto, sem tecla.
- **Página que demora a desenhar**: se um movimento do ponteiro leva mais de 120 ms para ser confirmado, ou o trajeto
  passa de 2 s, a extensão vai direto ao alvo, sem trajetória (`human-input.ts`). Janela minimizada sozinha não causa
  isso quando "Manter a página visível" está ligado: medido em 08/12/2026 no Mac, com a janela do agente minimizada,
  os gestos saíram iguais aos da janela aberta. Em página pesada de site real ainda não foi medido.
- **Mundo isolado indisponível** numa página: o script cai no mundo principal.
- **Pausa de antirrobô da extensão**: só conhece a página de verificação de um site. Nos outros, quem pausa é a skill
  (`scripts/pausa.sh`).

## O que o agente ainda pode estragar

A extensão cuida do gesto; nada nela limita a conduta. Tudo abaixo derruba a proteção mesmo com `gestos=humanos`:

- **Clicar, marcar ou paginar por `evaluate`**: `element.click()` gera evento não confiável, em qualquer mundo.
- **`"use main world";`**: a página volta a enxergar a chamada. Só para ler um valor global da página, em site não
  vigiado.
- **`--probe-hover`**: leva o ponteiro direto a cada elemento e depois para o canto, a cada leitura.
- **Captura de rede ligada durante as ações** e **chamadas em série à API interna** do site a partir da página.
- **Ritmo e volume**: a extensão não tem limite de velocidade. Encadear trocas de página é o padrão mais fácil de
  marcar.
- **Saltar para a página de um item num site de compras.** Medido em 09/12/2026 no site do comprador de um marketplace,
  pelas ferramentas `bsk_*` com `gestos=humanos`: abrir a página do produto pelo endereço, sem login, foi bloqueado na
  hora; logado, clicar no card poucos segundos depois de a busca carregar, sem rolar, trouxe captcha duas vezes
  seguidas. A busca aberta pelo endereço passou três vezes. Quando o dado já está na lista (título, preço, imagem),
  leia a lista e não entre no item.

O que causou bloqueio quatro vezes em 30 minutos (05/12/2026, seletor de produtos de uma campanha): marcar caixas e
virar página com `element.click()` em laço; digitar num campo de busca e mandar Enter num formulário que navegou;
captura de rede ligada mais várias chamadas à API interna; virar mais de umas cinco páginas seguidas, mesmo a cerca de
7 s por página.

## Hábitos que evitam retrabalho

- **Confirme cedo.** Em seletor de várias páginas, confirme o que já está marcado antes de ir para a próxima: um
  bloqueio recarrega a página e a seleção não confirmada se perde.
- **Leia o que já vem marcado.** Opção pré-marcada pode trocar o dado do usuário (por exemplo, "preencher com o preço
  de referência"). Leia todas antes de confirmar.
- **Grupo já decidido vai num `bsk plan`** (até cerca de 20 passos, 12 a 60 s, no máximo 16 condições `expect` por
  passo, e só sobre o que existe na página atual). Rode com `bsk --json plan --max-tokens 60` e leia um resumo: a
  resposta inteira é enorme.
- **Leitura grande vai para arquivo** (`bsk --json read` com a saída redirecionada), não pelo chat.
- **Caixa de grupo engana.** A caixa de um item com filhos (um produto com variações, por exemplo) pode ler como
  marcada com só parte dos filhos marcada. Confira os filhos antes de confirmar.
- **Lista longa, rolagem e muitos arquivos:** [listas-e-arquivos.md](listas-e-arquivos.md).
- **"Meu navegador", na aba dele:** `bsk tab borrow` move a aba do usuário para a janela do agente. Avise antes,
  devolva assim que o passo acabar e nunca feche a janela do agente com a aba dele dentro.

## Depois de um bloqueio

- A marca fica na **conta**, e dura mais que o bom comportamento: nove minutos depois de um bloqueio, um único clique
  de verdade no mesmo fluxo foi bloqueado na hora. Clique real não limpa a marca; cada tentativa a estende.
- Por isso a pausa mínima é de **60 minutos**, por site e por perfil, e o mesmo fluxo não volta por automação dentro
  dela.
- **Há passo que bloqueia sempre que é a automação que conduz**, seja qual for o gesto (visto no botão de confirmar de
  um seletor, na aba do próprio usuário e só com cliques de verdade, enquanto o usuário fez o mesmo à mão sem
  problema). Trate como passo só de gente: o agente lê, confere e prepara; o usuário clica.
- Listar abas e ler o que já está aberto não faz pedido ao site: continua seguro durante a pausa.

## Validação por máquina

Preenchida a cada prova real, com data, sistema, tipo de perfil (do dia a dia ou de teste), extensão e resultado. Sem
nome de pessoa, perfil, conta ou loja: o repositório é público. Uma linha por prova, acrescentada no
fim; a coluna Sistema diz onde foi. Sem linha de um sistema aqui, o comportamento não foi provado nele.

| Data | Sistema | Perfil | Extensão | O que foi provado | Resultado |
| --- | --- | --- | --- | --- | --- |
| 06/12/2026 | Windows | do dia a dia | Navegador Real 0.6.0 | Tarefa longa num painel de vendedor, por ferramentas `bsk_*` (não pelos scripts desta skill): campanha com 571 variações em 6 páginas, cerca de 2 h de ações | Terminou sem bloqueio; cada ação levou de 1 a 3 s. Os scripts `.ps1` desta skill ainda não rodaram em Windows |
| 08/12/2026 | macOS | do dia a dia | BrowserSkill da loja 0.6.0 | Fluxo inteiro pelos scripts (preparar, abrir, ler, clicar, preencher, rolar, pausa que recusa `abrir` e `acao`, liberar, fechar), numa página local com gravador de eventos | Fluxo funcionou. Gestos medidos: 1 movimento do ponteiro antes do clique, botão apertado por 1 ms, nenhuma tecla ao preencher 18 caracteres, 1 evento `input` não confiável, rolagem de 300 px num passo só, página visível e em foco em 14% das amostras. Confirma no Mac o que foi medido no Windows |
| 08/12/2026 | macOS | do dia a dia | Navegador Real 0.6.0 (`gestos=humanos`) | Instalação pelo script (`instalar-extensao.sh`), conexão, abrir, clicar, preencher, rolar e maximizar a janela, na mesma página local com gravador de eventos | Gestos humanos confirmados no Mac: 16 movimentos do ponteiro em 421 ms antes do clique, botão apertado por 118 ms, clique confiável; 18 caracteres com tecla apertada e solta a cada um, 145 a 265 ms entre teclas, nenhum `input` não confiável; rolagem de 300 px em 3 passos de 100; página visível e em foco em 100% das amostras. `window resize --width 7680 --height 7680` maximizou a janela. Numa primeira tentativa a janela do agente foi fechada no meio do teste e a sessão acabou ("the user has control of this tab" e depois "the session ended because the user closed the Agent Window"): abrir de novo resolveu |
| 08/12/2026 | macOS | do dia a dia | Navegador Real 0.6.0 (`gestos=humanos`) | Screenshot da área visível, de um elemento (`--ref`) e da página inteira, em `example.com` | Área visível e recorte saíram na hora, sem sync. Página inteira sem o contexto do sync voltou `permission_denied`; pelo `acao.sh`, saiu em 3 s. PNGs legíveis, no dobro da resolução da área visível (1249×691 → 2498×1382) |
| 08/12/2026 | macOS | do dia a dia | Navegador Real 0.6.0 (`gestos=humanos`) | Primeiro uso num painel de vendedor logado: ensaio só lendo e gravação da aba em vídeo | Em três sessões, num intervalo de cerca de 30 minutos: 14 trocas de tela ou de filtro por clique, 9 aberturas por endereço (`abrir` e `navigate`, quatro delas de artigos da central de ajuda), perto de 170 rolagens de 140 px e 7 gravações completas de 33 a 55 s, sem verificação nem bloqueio. **Alarme falso registrado:** no meio da primeira sessão o site pediu login de novo, também na aba do usuário; foi tratado como bloqueio (pausa de 60 min), mas era o usuário trocando de conta no Chrome dele. Lição: saída repentina da conta pode ser o próprio usuário; perguntar antes de concluir. Outros achados: a página inicial pode abrir com um anúncio em camada que o `observe` mostra só como botão "Popup" e o Esc não fecha; recarregar a extensão encerra a sessão no meio da ação ("o sync não devolveu contexto") e a gravação em curso se perde; a janela maximizada ficou em 1470×923 numa sessão e 1470×834 em outra |
| 08/12/2026 | macOS | do dia a dia | Navegador Real 0.6.0 (`gestos=humanos`) | Skill servida pelo repositório: a pasta de skills do Claude Code virou atalho para `integracoes/skill` (`nr-skill.mjs ligar --claude-code`); `preparar` sem argumento, abrir `example.com`, ler, rolar e fechar pelo caminho do atalho; `instalar-extensao.sh preparar` depois de dois commits | Tudo `PASS`. O `preparar` sem argumento usou a primeira linha do macOS no registro. Instalador: depois do commit `0f66c20c`, que também apagava um script do repositório fora da lista de exceções, ele recompilou e recarregou a extensão (build `db6ab110` → `0f66c20c`), como manda a regra; depois do commit `c72e37f0`, só de skill, não recompilou nem recarregou (build `0f66c20c` mantido). Envio, recebimento, perfis acrescentados dos dois lados e conflito na mesma linha foram ensaiados em duas cópias de teste do repositório: no conflito o script desfez a junção e não deixou marca na skill |
| 08/12/2026 | Windows | do dia a dia | Navegador Real 0.6.0 (`gestos=humanos`) | Skill servida pelo repositório (`nr-skill.mjs ligar --claude-code --codex`); `preparar.ps1` sem argumento e com o nome do perfil (PS 5.1 e 7.7), `abrir.ps1`, `observe`, `acao.ps1` (`wheel`), `pausa.ps1` (`registrar`, recusa em `acao.ps1`, `liberar`) e fechar em `example.com` | Tudo `PASS`. Corrigido no Windows: `JavaScriptSerializer` no PS 5.1 devolve `Dictionary` sem `Contains(1 arg)` (trocado para `ContainsKey`), tarefa agendada do daemon com sufixo de usuário (`BrowserSkill - Daemon (<usuário>)` via pipeline `Start-ScheduledTask` — religamento com daemon parado ainda sem ensaio ao vivo), e desempate quando há dois perfis com o mesmo nome mas só um com extensão ligada ou instalada (`Default` vs `Profile 17`). `login.ps1` e `instalar-extensao.ps1` ainda não testados em Windows |
| 15/12/2026 | macOS | do dia a dia | Navegador Real 0.7.0 (`gestos=humanos`) | Paridade do `perfil.py` (`resolver`) com `comum.ps1` quando há dois perfis homônimos no Chrome mas apenas um com extensão ligada ou instalada; leitura passiva de grade com `bsk read --selector` + `--fields-json` e fechamento com `bsk session stop` | Tudo `PASS`. O `perfil.py` passou a desempatar pelo único perfil com extensão ligada (ou instalada) antes de recusar perfis homônimos, igualando o comportamento do Windows |
| 15/12/2026 | macOS | do dia a dia | Bravelo 1.1.0 com o conserto da janela (`gestos=humanos`) | Janela do agente com a pessoa em outro programa, em tela cheia e com o Organizador Visual ligado, numa página local | Nasce sem aparecer e com 1470×834, a área útil inteira (antes, 1249×834). Abrir, ler e clicar não mexem na tela. Link ou botão que abre outra aba traz o Chrome para a frente, e a tela volta sozinha em cerca de 1 s (antes, não voltava). Causa da falha: o Chrome avisa da aba 130 a 190 ms depois do clique, e a extensão só esperava 100 ms; pelo mesmo motivo a aba ficava aberta no fim da tarefa |
