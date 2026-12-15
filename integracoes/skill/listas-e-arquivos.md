# Listas longas, rolagem e muitos arquivos

Técnicas da ferramenta para ler lista grande e trazer arquivos, sem a janela "Salvar como" do sistema. Princípios, não
receita de um site. Origem: uso real no Windows em 02/12 e 05/12/2026, pelas ferramentas `bsk_*`; **ainda não refeito pelo CLI nem no macOS**. Ao refazer, registre em
[Validação por máquina](comportamento-humano.md#validação-por-máquina).

**Antes de usar:** várias destas técnicas rodam script na página, buscam arquivos em série ou ligam a captura de rede.
Em site vigiado isso contraria [Agir como uma pessoa](SKILL.md#agir-como-uma-pessoa): ali, leia só o que a tela mostra,
prefira a API ou a exportação do próprio site, e use o que está abaixo só com a página parada e o aceite do usuário.

## Ler uma lista longa ou que carrega aos poucos

- **Rolagem de verdade carrega mais; rolagem por script pode não carregar.** `scrollBy` e `scrollTo` dentro de um
  `evaluate` movem a página sem disparar o carregamento. Role com o gesto de roda (`scripts/acao.sh <id> wheel
  --delta-y <px>`), espere a página assentar e leia a contagem.
- **Lista virtualizada:** as linhas longe da área visível saem da página, então uma leitura no fim só vê um trecho.
  Leia a cada trecho rolado e junte, ou instale um coletor uma vez (um `MutationObserver` que guarda cada item num
  `Map`, pela chave do link) e leia o `Map` no fim. Rolar de volta para cima recupera o que saiu do topo.
- **Confira a cobertura** contra o total que a própria página informa. Faltou, role mais, ou no outro sentido.
- **Leia de forma passiva primeiro** (`bsk read`, `bsk extract`) e traga pouco: endereço assinado de mídia é longo e
  enche a conversa. Leitura grande vai para arquivo.
- **Endereço assinado de mídia expira** em horas: baixe logo depois de coletar.

## Salvar muitos arquivos de uma vez

Não salve um arquivo por chamada, nem tente tirar o conteúdo como texto pelo retorno do `evaluate` (ele só aparece na
conversa). Faça os bytes saírem pelo download do próprio navegador, numa passada:

1. Num `evaluate`, busque cada endereço guardado pelo coletor (4 ou 5 em paralelo). Antes, confira com um arquivo só se
   o servidor de mídia responde a esse tipo de busca.
2. Monte um ZIP na memória (sem compressão), crie um `Blob` e acrescente à página um link visível com `download`.
   Devolva só contagens, nomes e falhas, nunca os dados.
3. Leia a página de novo e clique no link com o gesto normal.
4. Pegue o arquivo na pasta de downloads do navegador. A captura de download num link desses pode estourar o prazo
   mesmo com o arquivo salvo, às vezes como temporário do tamanho do `Blob`: confira o tamanho, copie para a pasta da
   tarefa com o nome certo, extraia e apague a sobra da pasta de downloads (ver também o caso de download em
   [Recuperação](SKILL.md#recuperação)).

O coletor e o empacotador estão em [zip-collector.js](zip-collector.js): dois blocos, um para cada `evaluate`. Ajuste
o seletor ao site.

## Achar o endereço de um arquivo sem baixar

- **Botão de download:** ligue a captura de rede, acrescente uma regra de bloqueio para o servidor do arquivo, clique
  no botão e leia o pedido bloqueado na lista da captura. Depois busque esse endereço (ele costuma ser assinado, com
  prazo). Desligue a captura antes de agir de novo.
- **Texto grande gerado na página:** regra de resposta simulada (status 200) para um endereço inventado do próprio
  site, envio do conteúdo em pedaços de cerca de 45 mil caracteres a partir de um `evaluate`, exportação da captura e
  remontagem pela ordem dos pedidos. Pare a captura e apague a exportação no fim.
- Página que chama `http://127.0.0.1` faz o Chrome mostrar o pedido de permissão de rede local: evite.

## Conferir o que foi salvo

Monte os arquivos em folhas de contato numeradas e olhe as folhas, não arquivo por arquivo. Para recortar, use caixas
em fração da imagem, que servem para qualquer resolução. Numa postagem com várias imagens, a grade costuma mostrar só
a primeira: abra a postagem para pegar as outras.
