// Entende a leitura da página que a extensão devolve (texto "VOM", um elemento por linha) para três coisas:
// encolher o texto que vai ao agente, achar um elemento pelo nome que se vê na tela e dizer o que mudou.

const LINHA = /^( *)(?:(@e\d+) )?([\w-]+)(?: ("(?:[^"\\]|\\.)*"))?(.*)$/;
const CAMPOS = new Set(["textbox", "searchbox", "combobox", "spinbutton", "slider"]);
const MARCA = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
// Caixa feita só de desenho: o nome do desenho vem igual nos dois estados em muitos painéis, então não prova nada.
const ICONE_DE_CAIXA =
  /^(checkbox|radio)(?:[-_ ](?:un)?(?:checked|check|selected|indeterminate|blank|empty|outlined?))+$/i;
const FORTES = new Set(["heading", "dialog", "alertdialog", "alert", "status"]);

export const normal = (t) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Trecho inteiro: "Modelo 1" não casa com "Modelo 10", nem "5" com "15,90". */
function contem(texto, trecho) {
  for (let i = texto.indexOf(trecho); i >= 0; i = texto.indexOf(trecho, i + 1)) {
    const antes = texto[i - 1] ?? " ";
    const depois = texto[i + trecho.length] ?? " ";
    const letra = /[\p{L}\p{N}]/u;
    const decimal = /^[.,]\d/.test(texto.slice(i + trecho.length)) && /\d$/.test(trecho);
    if (
      !(letra.test(antes) && letra.test(trecho[0])) &&
      !(letra.test(depois) && letra.test(trecho.at(-1))) &&
      !decimal
    )
      return true;
  }
  return false;
}

export function ler(vom) {
  const raiz = { papel: "raiz", nome: "", extra: "", filhos: [], pai: null, nivel: -1 };
  let camada = raiz;
  let pilha = [raiz];
  const avisos = [];
  for (const linha of vom.split("\n")) {
    if (!linha.trim() || /^@(vom|view|layers) /.test(linha)) continue;
    if (/^ *@(warning|more|continued)\b/.test(linha)) {
      avisos.push(linha.trim());
      continue;
    }
    const topo = linha.match(/^L(\d+) (\S+)(.*)$/);
    if (topo) {
      camada = { papel: "camada", nome: topo[2], extra: topo[3], filhos: [], pai: raiz, nivel: 0 };
      raiz.filhos.push(camada);
      pilha = [camada];
      continue;
    }
    const m = linha.match(LINHA);
    if (!m) continue;
    const nivel = m[1].length + 1;
    while (pilha.length > 1 && pilha.at(-1).nivel >= nivel) pilha.pop();
    let nome = "";
    try {
      nome = m[4] ? JSON.parse(m[4]) : "";
    } catch {
      nome = m[4].slice(1, -1);
    }
    const no = {
      ref: m[2],
      papel: m[3],
      nome,
      extra: m[5].replace(/ \[ctx: .*\](?= |$)/, ""),
      filhos: [],
      pai: pilha.at(-1),
      nivel,
    };
    const caixa = no.ref && !MARCA.has(no.papel) && nome.match(ICONE_DE_CAIXA);
    if (caixa) Object.assign(no, { nome: caixa[1].toLowerCase(), icone: nome });
    no.pai.filhos.push(no);
    pilha.push(no);
  }
  return { raiz, avisos };
}

export function* todos(no) {
  yield no;
  for (const f of no.filhos) yield* todos(f);
}

const temRef = (no) => Boolean(no.ref) || no.filhos.some(temRef);
const dica = (no) =>
  no.icone ?? no.extra.match(/placeholder=("(?:[^"\\]|\\.)*")/)?.[1]?.slice(1, -1) ?? "";
const textoDe = (no) => normal([...todos(no)].map((n) => `${n.nome} ${n.extra}`).join(" "));

/** Um elemento que dá para usar, como aparece ao agente: [Editar @e3], [field Preço value="10" @e4]. */
function peca(no) {
  const extra = no.extra
    .replace(/ placeholder="(?:[^"\\]|\\.)*"/, (p) =>
      no.nome && p.includes(`"${no.nome}"`) ? "" : p,
    )
    .replace("[filled] ", "")
    .trim();
  if (no.icone)
    return `[${no.nome} state=unknown icon="${no.icone}"${extra ? ` ${extra}` : ""} ${no.ref}]`;
  const tipo = CAMPOS.has(no.papel)
    ? "field "
    : MARCA.has(no.papel)
      ? `${no.papel} `
      : no.papel === "link"
        ? "link "
        : "";
  return `[${tipo}${no.nome || no.papel}${extra ? ` ${extra}` : ""} ${no.ref}]`;
}

function emLinha(no) {
  if (no.ref) {
    const dentro = no.filhos.filter(temRef).map(emLinha).join(" ");
    return dentro ? `${peca(no)} ${dentro}` : peca(no);
  }
  if (!temRef(no) && no.nome && no.nome.length < 200) return no.nome;
  return no.filhos.length ? no.filhos.map(emLinha).filter(Boolean).join(" ") : no.nome;
}

/** Página em linhas curtas: tabela vira uma linha por item e o texto repetido nos recipientes some. */
export function resumir({ raiz, avisos }) {
  const saida = [];
  const andar = (no, fundo) => {
    const recuo = "  ".repeat(Math.min(fundo, 4));
    if (no.papel === "camada") {
      if (/occluded/.test(no.extra))
        return saida.push("(the rest of the page is covered by the layer above)");
      if (no.nome !== "page") saida.push(`== layer on top of the page (${no.nome})`);
      for (const f of no.filhos) andar(f, fundo);
      return;
    }
    if (no.papel === "row") {
      const celulas = no.filhos.map((f) => emLinha(f).replace(/\s+/g, " ").trim());
      return saida.push(`${recuo}| ${celulas.join(" | ")}`);
    }
    if (no.papel === "RootWebArea") {
      saida.push(`# ${no.nome}`);
      for (const f of no.filhos) andar(f, fundo);
      return;
    }
    if (no.ref) {
      saida.push(recuo + peca(no));
      for (const f of no.filhos) if (temRef(f)) andar(f, fundo + 1);
      return;
    }
    if (
      !temRef(no) &&
      no.papel !== "table" &&
      no.nome &&
      no.nome.length < 200 &&
      !no.filhos.some((f) => f.papel === "row")
    )
      return saida.push(`${recuo}${no.papel === "heading" ? "## " : ""}${no.nome}`);
    if (FORTES.has(no.papel) && no.nome) saida.push(`${recuo}## ${no.nome.slice(0, 160)}`);
    if (!no.filhos.length && no.nome) return saida.push(recuo + no.nome);
    for (const f of no.filhos) andar(f, fundo);
  };
  for (const f of raiz.filhos) andar(f, 0);
  // Botões de página (1 2 3 …) e afins: junta numa linha só o que é curto e vizinho.
  const juntas = [];
  for (const l of saida) {
    const anterior = juntas.at(-1);
    if (
      /^ *\[[^\]]{1,24} @e\d+\]$/.test(l) &&
      anterior &&
      /^ *(\[[^\]]{1,24} @e\d+\] ?)+$/.test(anterior) &&
      anterior.length < 160
    )
      juntas[juntas.length - 1] = `${anterior} ${l.trim()}`;
    else juntas.push(l);
  }
  const notas = [...avisos];
  if ([...todos(raiz)].some((n) => n.icone))
    notas.push(
      "state=unknown: only the icon of the box was read, and it may say checked on an empty box. Confirm with image before relying on it.",
    );
  return [...juntas, ...notas.map((a) => `reading notice: ${a}`)];
}

export class AlvoErro extends Error {}

/** O que vem logo antes na tela é o que melhor distingue dois elementos de mesmo nome. */
const descrever = (no) => {
  const limpo = (t) =>
    t
      .replace(/ ?@e\d+/g, "")
      .replace(/\s+/g, " ")
      .trim();
  for (let p = no.pai, filho = no; p && p.papel !== "camada"; filho = p, p = p.pai) {
    if (p.papel === "row") return `${peca(no)} in row "${limpo(emLinha(p)).slice(0, 90)}"`;
    const antes = limpo(p.filhos.slice(0, p.filhos.indexOf(filho)).map(emLinha).join(" "));
    if (antes) return `${peca(no)} after "${antes.slice(-90)}"`;
  }
  return peca(no);
};

/** Acha um elemento pela referência (@e3) ou pelo nome visível. Nunca escolhe no chute: com dúvida, devolve a lista. */
export function achar({ raiz }, { alvo, perto, ordem }) {
  const usaveis = [...todos(raiz)].filter((n) => n.ref);
  if (/^@?e\d+$/.test(alvo ?? "")) {
    const ref = alvo.startsWith("@") ? alvo : `@${alvo}`;
    const no = usaveis.find((n) => n.ref === ref);
    if (!no)
      throw new AlvoErro(
        `${ref} is no longer on screen; refs change between readings. Use the visible name, or look again.`,
      );
    return no;
  }
  const q = normal(alvo);
  if (!q) throw new AlvoErro("target is missing: pass the name shown on screen or an @eN ref.");
  const niveis = [
    (n) => normal(n.nome) === q,
    (n) => normal(dica(n)) === q,
    (n) => normal(n.nome).startsWith(q) && contem(normal(n.nome), q),
    (n) => contem(normal(n.nome), q) || contem(normal(dica(n)), q),
  ];
  let achados = [];
  for (const teste of niveis) {
    achados = usaveis.filter(teste);
    if (achados.length) break;
  }
  if (!achados.length) {
    const palavras = q.split(" ").filter((p) => p.length > 2);
    const parecidos = usaveis
      .filter((n) => palavras.some((p) => normal(n.nome).includes(p)))
      .slice(0, 6);
    const coberta = raiz.filhos.some((c) => /occluded/.test(c.extra));
    // Título, opção já escolhida e botão desligado aparecem na leitura, só que sem nada para apontar.
    const soTexto = [...todos(raiz)].some(
      (n) => !n.ref && n.nome.length < 200 && contem(normal(n.nome), q),
    );
    throw new AlvoErro(
      `"${alvo}" is not on screen${soTexto ? " as something to act on: it is only text now (a title, the current option or a disabled control)" : ""}.${coberta ? " A layer covers the page: use what is on it, or the close_popups action." : ""}${parecidos.length ? ` Similar: ${parecidos.map(peca).join(", ")}` : ""}`,
    );
  }
  if (perto) {
    const p = normal(perto);
    let melhor = Number.POSITIVE_INFINITY;
    let vizinhos = [];
    for (const n of achados) {
      let passos = 1;
      for (let a = n.pai; a && a.papel !== "raiz"; a = a.pai, passos++) {
        if (!contem(textoDe(a), p)) continue;
        if (passos < melhor) [melhor, vizinhos] = [passos, []];
        if (passos === melhor) vizinhos.push(n);
        break;
      }
    }
    if (!vizinhos.length) throw new AlvoErro(`found "${alvo}", but none near "${perto}".`);
    achados = vizinhos;
  }
  if (ordem) {
    if (!achados[ordem - 1])
      throw new AlvoErro(`"${alvo}" appears ${achados.length} time(s); there is no nth=${ordem}.`);
    return achados[ordem - 1];
  }
  if (achados.length > 1)
    throw new AlvoErro(
      `"${alvo}" appears ${achados.length} times. Say which one with near (a text in the same row or block) or nth:\n${achados
        .slice(0, 8)
        .map((n, i) => `  ${i + 1}. ${descrever(n)}`)
        .join("\n")}`,
    );
  return achados[0];
}

/** O texto está visível? Com `perto`, só vale na mesma linha ou no bloco mais próximo que tem os dois. */
export function visivel(pagina, texto, perto) {
  const q = normal(texto);
  if (!perto) return contem(textoDe(pagina.raiz), q);
  const p = normal(perto);
  const blocos = [...todos(pagina.raiz)].filter((n) => contem(textoDe(n), p));
  const menor = blocos.filter((n) => !n.filhos.some((f) => blocos.includes(f)));
  return menor.some((n) => {
    for (let a = n; a && a.papel !== "raiz"; a = a.pai)
      if (a.papel === "row" || a.filhos.length > 1) return contem(textoDe(a), q);
    return contem(textoDe(n), q);
  });
}

/** O X e os "agora não" de avisos sobre a página. Só fecha; nunca aceita, ativa nem confirma nada. */
const FECHAR =
  /^(x|×|✕|✖|close|fechar|dispensar|pular|skip|agora nao|mais tarde|depois|lembrar mais tarde|nao, obrigad[oa]|not now|later|maybe later)$/;
export function botaoDeFechar({ raiz }) {
  const janela = raiz.filhos.find((c) => c.nome !== "page" && !/occluded/.test(c.extra));
  const dialogo = [...todos(raiz)].find((n) => /dialog/.test(n.papel));
  const base = janela ?? dialogo;
  if (!base) return { aberta: false };
  return {
    aberta: true,
    no: [...todos(base)].find((n) => n.ref && FECHAR.test(normal(n.nome))),
    texto: emLinha(base).replace(/\s+/g, " ").slice(0, 300),
  };
}

/**
 * Pedido de senha aberto por cima da página, com saída: o site confere de novo quem já entrou. Devolve o nome do
 * botão que cancela.
 */
const CANCELAR = /^(cancelar|cancel|voltar|back)$/;
export function senhaPorCima({ raiz }) {
  const base =
    raiz.filhos.find((c) => c.nome !== "page" && !/occluded/.test(c.extra)) ??
    [...todos(raiz)].find((n) => /dialog/.test(n.papel));
  if (!base) return undefined;
  const usaveis = [...todos(base)].filter((n) => n.ref);
  if (!usaveis.some((n) => CAMPOS.has(n.papel) && /^(senha|password)/.test(normal(n.nome))))
    return undefined;
  return usaveis.find((n) => CANCELAR.test(normal(n.nome)) || FECHAR.test(normal(n.nome)))?.nome;
}

/** Assinatura que ignora referências e números que correm sozinhos (relógio, contador). */
export const assinatura = (linhas) => linhas.map((l) => l.replace(/ ?@e\d+/g, ""));

export function mudancas(antes, depois, vivas = new Set()) {
  const a = new Map();
  for (const l of assinatura(antes)) a.set(l.trim(), (a.get(l.trim()) ?? 0) + 1);
  const novas = [];
  const limpas = assinatura(depois);
  depois.forEach((l, i) => {
    const s = limpas[i].trim();
    if (a.get(s)) a.set(s, a.get(s) - 1);
    else if (!vivas.has(s.replace(/\d+/g, "#"))) novas.push(l);
  });
  const sairam = [...a]
    .filter(([s, n]) => n > 0 && !vivas.has(s.replace(/\d+/g, "#")))
    .map(([s]) => s);
  return { novas, sairam };
}
