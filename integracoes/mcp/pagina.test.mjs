import assert from "node:assert/strict";
import { test } from "node:test";
import { achar, assinatura, botaoDeFechar, ler, mudancas, resumir, visivel } from "./pagina.mjs";

const PAGINA = `@vom 1
@view 1280x763
@layers 1 focus=L1
L1 page
  RootWebArea "Campanha"
    banner "Acaba em 0.1 s"
      StaticText "0.1 s"
      StaticText "Acaba em"
    group
      @e1 textbox "Buscar" [empty] placeholder="Buscar"
      @e2 button "Confirmar"
    table "Produto Preço Ação Modelo 1 R$ 5,90 Editar Modelo 10 R$ 15,90 Editar"
      rowgroup "x"
        row "Produto Preço Ação"
          columnheader "Produto"
          columnheader "Preço"
          columnheader "Ação"
        row "Modelo 1 R$ 5,90 Editar"
          cell "Modelo 1"
          cell "R$ 5,90"
          cell "Editar"
            @e3 button "Editar" [ctx: Modelo 1 R$ 5,90 Editar]
        row "Modelo 10 R$ 15,90 Editar"
          cell "Modelo 10"
          cell "R$ 15,90"
          cell "Editar"
            @e4 button "Editar" [ctx: Modelo 10 R$ 15,90 Editar]
    group
      heading "Editar Modelo 1"
      @e5 button "Adicionar nível"
      @e6 button "Confirmar"`;
const COBERTA = `@layers 2 focus=L1
L1 mask cover=100%
  heading "Novo recurso!"
  @e16 button "×"
L2 page … occluded by L1 (~154 nodes, not actionable)`;

test("tabela vira uma linha por item, sem repetir o texto dos recipientes", () => {
  const linhas = resumir(ler(PAGINA));
  assert.ok(
    linhas.includes("    | Modelo 1 | R$ 5,90 | [Editar @e3]") ||
      linhas.some((l) => l.trim() === "| Modelo 1 | R$ 5,90 | [Editar @e3]"),
  );
  assert.ok(linhas.some((l) => l.trim() === "Acaba em 0.1 s"));
  assert.ok(linhas.join("\n").length < PAGINA.length / 2);
});

test("campo preenchido mostra o valor uma vez só", () => {
  assert.deepEqual(resumir(ler('L1 page\n  @e7 textbox "Desconto 1" [filled] ="10"')), [
    '[field Desconto 1 ="10" @e7]',
  ]);
});

test("acha pelo nome, sem acento e sem caixa, e pela vizinhança", () => {
  const p = ler(PAGINA);
  assert.equal(achar(p, { alvo: "adicionar nivel" }).ref, "@e5");
  assert.equal(achar(p, { alvo: "Editar", perto: "Modelo 1" }).ref, "@e3");
  assert.equal(achar(p, { alvo: "Editar", perto: "Modelo 10" }).ref, "@e4");
  assert.equal(achar(p, { alvo: "Confirmar", perto: "Adicionar nível" }).ref, "@e6");
  assert.equal(achar(p, { alvo: "Editar", ordem: 2 }).ref, "@e4");
});

test("com dúvida não escolhe: devolve a lista", () => {
  const p = ler(PAGINA);
  assert.throws(() => achar(p, { alvo: "Confirmar" }), /appears 2 times[\s\S]*@e2[\s\S]*@e6/);
  assert.throws(() => achar(p, { alvo: "Editar", perto: "Modelo 2" }), /none near/);
  assert.throws(() => achar(p, { alvo: "Excluir" }), /not on screen/);
  assert.throws(() => achar(p, { alvo: "@e99" }), /no longer on screen/);
});

test("nome que está na página só como texto não é dado como ausente", () => {
  const p = ler('L1 page\n  StaticText "Próximo"\n  @e1 button "Anterior"');
  assert.throws(
    () => achar(p, { alvo: "Próximo" }),
    /not on screen as something to act on: it is only text/,
  );
  assert.throws(() => achar(p, { alvo: "Salvar" }), /"Salvar" is not on screen\./);
});

test("conferência de preço não aceita parte de outro número", () => {
  const p = ler(PAGINA);
  assert.equal(visivel(p, "R$ 5,90", "Modelo 1"), true);
  assert.equal(visivel(p, "R$ 15,90", "Modelo 1"), false);
  assert.equal(visivel(p, "R$ 5", "Modelo 1"), false);
  assert.equal(visivel(p, "5,90", "Modelo 10"), false);
});

test("página coberta: avisa e só oferece fechar", () => {
  const p = ler(COBERTA);
  assert.equal(botaoDeFechar(p).no.ref, "@e16");
  assert.throws(() => achar(p, { alvo: "Editar" }), /layer covers the page/);
  const aceite = ler(COBERTA.replace("×", "Ativar agora"));
  assert.equal(botaoDeFechar(aceite).no, undefined);
  assert.equal(botaoDeFechar(ler(PAGINA)).aberta, false);
});

test("mudança ignora referência nova e o que corre sozinho", () => {
  const antes = resumir(ler(PAGINA));
  const depois = resumir(
    ler(
      PAGINA.replaceAll("0.1 s", "0.7 s")
        .replace("@e5", "@e50")
        .replace('R$ 5,90"\n          cell "Editar', 'R$ 4,90"\n          cell "Editar'),
    ),
  );
  const vivas = new Set(["Acaba em #.# s"]);
  const { novas, sairam } = mudancas(antes, depois, vivas);
  assert.deepEqual(
    assinatura(novas).map((l) => l.trim()),
    ["| Modelo 1 | R$ 4,90 | [Editar]"],
  );
  assert.deepEqual(sairam, ["| Modelo 1 | R$ 5,90 | [Editar]"]);
});

test("caixa lida só pelo desenho não aparece como marcada", () => {
  const p = ler(`L1 page
  row "x"
    cell "a"
      @e1 button "checkbox-checked"
    cell "b"
      @e2 button "Blusa"
  @e3 checkbox "Aceito" [unchecked]
  @e4 button "Checkbox checked by default"`);
  const linhas = resumir(p);
  assert.equal(
    linhas[0].trim(),
    '| [checkbox state=unknown icon="checkbox-checked" @e1] | [Blusa @e2]',
  );
  assert.ok(linhas.some((l) => l.includes("[checkbox Aceito [unchecked] @e3]")));
  assert.ok(linhas.some((l) => l.includes("[Checkbox checked by default @e4]")));
  assert.equal(linhas.filter((l) => /^reading notice: .*state=unknown.*image/.test(l)).length, 1);
  // O nome que aparece serve de alvo, e o desenho que muda depois do clique continua visível.
  assert.equal(achar(p, { alvo: "checkbox", perto: "Blusa" }).ref, "@e1");
  assert.equal(achar(p, { alvo: "checkbox-checked" }).ref, "@e1");
  assert.match(
    resumir(ler('L1 page\n  @e1 button "checkbox-outline-blank"'))[0],
    /state=unknown icon="checkbox-outline-blank"/,
  );
  const depois = resumir(ler('L1 page\n  @e1 button "checkbox-unchecked"'));
  assert.match(depois[0], /icon="checkbox-unchecked"/);
  assert.ok(!resumir(ler('L1 page\n  @e1 button "Salvar"')).join().includes("reading notice"));
});
