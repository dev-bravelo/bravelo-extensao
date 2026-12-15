// Mede e prova o MCP do agente (integracoes/mcp) contra o `bsk mcp` puro, na mesma tarefa e no mesmo painel.
// Uso: NR_TEST_CHROMIUM=<Chromium de teste> node evals/painel/comparar.mjs <pasta da extensão de bancada> [rodadas]
// A extensão de bancada é compilada com BSK_DAEMON_WS_URL=ws://127.0.0.1:52899.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { clienteMcp, subir } from "./bancada.mjs";

const SERVIDOR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../integracoes/mcp/navegador.mjs",
);
const [extensao, rodadas = "3"] = process.argv.slice(2);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const CERTO = [
  {
    id: 9012,
    niveis: [
      { Quantidade: "2", Desconto: "10" },
      { Quantidade: "5", Desconto: "15" },
    ],
  },
];

/** Tarefa: fechar os avisos, ir à página 2, editar a Camiseta Modelo 13, pôr dois níveis e confirmar. */
async function antigo(b) {
  const c = await clienteMcp(b.bsk, ["mcp"], b.env);
  const ctx = (t) => t.match(/"context_id":"([^"]+)"/)?.[1];
  let r = await c.chamar("bsk_session", {
    action: "open",
    browser: b.navegador,
    url: b.url,
    scope: "a",
  });
  await espera(900);
  const ler = async () => (r = await c.chamar("bsk_session", { action: "sync", scope: "a" }));
  const fazer = async (action, linha, params = {}, vezes = 4) => {
    const refs = [...r.texto.matchAll(linha)];
    const ref = refs.at(-1)?.[1];
    const context = ctx(r.texto);
    const x =
      ref &&
      (await c.chamar("bsk_interact", {
        action,
        scope: "a",
        context,
        params: { ref, ...params },
        sync_after: true,
      }));
    if (x && !x.erro && ctx(x.texto)) r = x;
    else {
      await ler();
      if (vezes > 1) await fazer(action, linha, params, vezes - 1);
    }
  };
  await ler();
  await fazer("click", /(@e\d+) button "×"/g);
  await espera(400);
  await ler();
  await fazer("click", /(@e\d+) button "Concluir"/g);
  await fazer("click", /(@e\d+) button "2"/g);
  await espera(500);
  await ler();
  await fazer("click", /(@e\d+) button "Editar" \[ctx: Camiseta Modelo 13/g);
  for (const [n, q, d] of [
    [1, "2", "10"],
    [2, "5", "15"],
  ]) {
    await fazer("click", /(@e\d+) button "Adicionar nível"/g);
    for (const [k, value] of [
      ["Quantidade", q],
      ["Desconto", d],
    ]) {
      await fazer("fill", new RegExp(`(@e\\d+) textbox "${k} ${n}"`, "g"), { value });
      await espera(300);
      await ler();
    }
  }
  await fazer("click", /(@e\d+) button "Confirmar"/g);
  const e = await c.chamar("bsk_interact", {
    action: "evaluate",
    scope: "a",
    params: { expression: '"use main world"; window.__estado', unverified: true },
    context: ctx(r.texto),
  });
  const estado = JSON.parse(e.texto).value;
  await c.chamar("bsk_session", { action: "stop", scope: "a" });
  c.fechar();
  c.conta.chamadas -= 1; // a leitura do gabarito não é da tarefa
  return { conta: c.conta, estado };
}

const abrirNovo = (b) =>
  clienteMcp(process.execPath, [SERVIDOR], {
    ...b.env,
    NR_NAVEGADOR: b.navegador,
    BROWSER_SKILL_ESTADO: path.join(b.env.BSK_HOME, "estado"),
  });
const estadoDe = async (c, task) =>
  JSON.parse(
    (
      await c.chamar("browser_advanced", {
        tool: "bsk_interact",
        args: {
          action: "evaluate",
          params: { expression: '"use main world"; window.__estado', unverified: true },
        },
        ...(task ? { task } : {}),
      })
    ).texto,
  ).value;

async function novo(b) {
  const c = await abrirNovo(b);
  const agir = (...steps) => c.chamar("browser_act", { steps });
  await c.chamar("browser_open", { url: b.url });
  await agir({ action: "close_popups" });
  await agir(
    { action: "click", target: "Concluir" },
    { action: "click", target: "2" },
    {
      action: "click",
      target: "Editar",
      near: "Camiseta Modelo 13",
      only_if: [{ text: "R$ 41,90", near: "Camiseta Modelo 13" }],
    },
  );
  const r = await agir(
    { action: "click", target: "Adicionar nível" },
    { action: "fill", target: "Quantidade 1", value: "2" },
    { action: "fill", target: "Desconto 1", value: "10" },
    { action: "click", target: "Adicionar nível" },
    { action: "fill", target: "Quantidade 2", value: "5" },
    { action: "fill", target: "Desconto 2", value: "15" },
    {
      action: "click",
      target: "Confirmar",
      near: "Adicionar nível",
      only_if: [
        { target: "Desconto 1", value: "10" },
        { target: "Desconto 2", value: "15" },
      ],
    },
    { action: "wait", value: "Enviado com Sucesso" },
  );
  const conta = { ...c.conta, chamadas: c.conta.chamadas + 1 };
  const estado = await estadoDe(c);
  await c.chamar("browser_close", {});
  c.fechar();
  return { conta, estado, fim: r.texto };
}

async function provas(b) {
  const c = await abrirNovo(b);
  const t = async (nome, f) => {
    await f();
    console.log(`ok  ${nome}`);
  };
  const abrir = async (u, task) =>
    (await c.chamar("browser_open", { url: b.url + u, ...(task ? { task } : {}) })).texto;
  const agir = async (...steps) => (await c.chamar("browser_act", { steps })).texto;
  await t("redirecionamento do servidor e da página", async () => {
    assert.match(await abrir("vai"), /state: ready[\s\S]*Camiseta Modelo 01/);
    assert.match(await abrir("pulo"), /state: ready[\s\S]*Camiseta Modelo 01/);
  });
  await t("redirecionamento no meio de uma sequência não a interrompe", async () => {
    const r = await agir(
      { action: "goto", value: `${b.url}pulo` },
      { action: "click", target: "Editar", near: "Camiseta Modelo 02" },
    );
    assert.match(r, /2\. click.*ok[\s\S]*## Editar Camiseta Modelo 02/);
  });
  await t("endereço que não abre diz o motivo", async () => {
    const i = Date.now();
    const r = (await c.chamar("browser_open", { url: "http://127.0.0.1:9/" })).texto;
    assert.match(r, /the page did not open: /);
    console.log(`    ${r.match(/did not open: .*/)[0].slice(0, 120)} (${Date.now() - i} ms)`);
    await abrir("?limpo");
  });
  await t("nome repetido é recusado, nada é clicado", async () => {
    assert.match(
      await agir({ action: "click", target: "Editar" }),
      /not done[\s\S]*appears 10 times/,
    );
    assert.deepEqual((await estadoDe(c)).salvos, []);
  });
  await t("condição falsa impede o clique", async () => {
    const r = await agir({
      action: "click",
      target: "Editar",
      near: "Camiseta Modelo 03",
      only_if: [{ text: "R$ 1,90", near: "Camiseta Modelo 03" }],
    });
    assert.match(r, /only_if failed/);
    assert.doesNotMatch(r, /Editar Camiseta Modelo 03/);
  });
  await t("valor de campo diferente impede o clique", async () => {
    const r = await agir(
      { action: "fill", target: "Buscar produto", value: "azul" },
      {
        action: "click",
        target: "Confirmar",
        only_if: [{ target: "Buscar produto", value: "verde" }],
      },
    );
    assert.match(r, /1\. fill.*ok[\s\S]*2\. click.*not done/);
  });
  await t("login: avisa, espera a pessoa e segue", async () => {
    assert.match(await abrir("login"), /state: login/);
    assert.match(
      (await c.chamar("browser_wait_user", { request: "Entre na conta", seconds: 15 })).texto,
      /state: ready[\s\S]*free again/,
    );
  });
  await t("verificação: para, pausa o site e recusa abrir de novo", async () => {
    assert.match(await abrir("verify/traffic"), /state: verification/);
    assert.match((await c.chamar("browser_close", { blocked: true })).texto, /closed/);
    assert.match(await abrir("?limpo"), /PAUSA/);
    fs.rmSync(path.join(b.env.BSK_HOME, "estado"), { recursive: true, force: true });
  });
  await t("duas janelas ao mesmo tempo, sem misturar", async () => {
    await Promise.all([abrir("?limpo", "a"), abrir("?limpo", "b")]);
    const passo = (task, n) =>
      c.chamar("browser_act", {
        task,
        steps: [{ action: "click", target: "Editar", near: `Camiseta Modelo 0${n}` }],
      });
    const [x, y] = await Promise.all([passo("a", 4), passo("b", 7)]);
    assert.match(x.texto, /## Editar Camiseta Modelo 04/);
    assert.match(y.texto, /## Editar Camiseta Modelo 07/);
    await Promise.all(["a", "b"].map((task) => c.chamar("browser_close", { task })));
  });
  await t("página pesada (600 linhas): leitura cortada com aviso, busca direta", async () => {
    const i = Date.now();
    const r = await abrir("?limpo&linhas=600");
    console.log(`    abriu em ${Date.now() - i} ms, ${r.length} letras`);
    assert.ok(r.length < 9000 && /more lines/.test(r));
    assert.match(
      (await c.chamar("browser_look", { find: "Modelo 587" })).texto,
      /\| Camiseta Modelo 587 \|/,
    );
    const k = Date.now();
    assert.match(
      await agir({ action: "click", target: "Editar", near: "Camiseta Modelo 587" }),
      /## Editar Camiseta Modelo 587/,
    );
    console.log(`    clique na linha 587 em ${Date.now() - k} ms`);
  });
  await t("clique que a página demora a atender, ou não atende, não vira ok à toa", async () => {
    const cliques = async () =>
      JSON.parse(
        (
          await c.chamar("browser_advanced", {
            tool: "bsk_interact",
            args: {
              action: "evaluate",
              params: { expression: '"use main world"; window.cliques', unverified: true },
            },
          })
        ).texto,
      ).value;
    const r = await agir(
      { action: "goto", value: `${b.url}lento` },
      { action: "click", target: "Sem efeito" },
    );
    assert.match(r, /2\. click "Sem efeito": sent, but the page has not reacted yet/);
    assert.equal(await cliques(), 1);
    assert.match(
      await agir({ action: "click", target: "Demorado" }),
      /"Demorado": ok[\s\S]*Lista carregada/,
    );
    assert.match(await agir({ action: "click", target: "Indicar produtos" }), /gone: Menu aberto/);
    assert.equal(await cliques(), 3);
    await espera(2600);
    assert.match(
      (await c.chamar("browser_look", {})).texto,
      /url: \S+\/ofertas\nthe page moved after the last answer \(before: \S+\/lento\)[\s\S]*Recomendados/,
    );
  });
  await t("clique que abre outra aba diz o endereço dela", async () => {
    await abrir("lento");
    const r = await agir({ action: "click", target: "Abrir em outra aba" });
    assert.match(r, /ok, it opened another tab: http:\S+\?limpo /);
    // A janela segue utilizável: abre o endereço novo e clica nele.
    assert.match(await abrir("?limpo"), /Camiseta Modelo 01/);
    assert.match(
      await agir({ action: "click", target: "Editar", near: "Camiseta Modelo 02" }),
      /: ok\n[\s\S]*## Editar Camiseta Modelo 02/,
    );
  });
  await t("caixa que é só desenho não aparece como marcada", async () => {
    const r = await abrir("lento");
    assert.match(r, /\[checkbox state=unknown icon="checkbox-checked" @e\d+\]\s+Blusa listrada/);
    assert.match(r, /\[checkbox Vestido longo \[unchecked\] @e\d+\]/);
    assert.match(r, /reading notice: state=unknown/);
  });
  await t("imagem da tela", async () => {
    assert.match(
      (await c.chamar("browser_look", { image: true, find: "Modelo 01" })).texto,
      /\[image\]/,
    );
  });
  await c.chamar("browser_close", {});
  c.fechar();
}

const b = await subir({ extensao });
let falhou = false;
try {
  for (const [nome, f] of [
    ["antigo", antigo],
    ["novo", novo],
  ])
    for (let i = 0; i < Number(rodadas); i++) {
      const inicio = Date.now();
      const { conta, estado, fim } = await f(b);
      const total = Date.now() - inicio;
      const certo = isDeepStrictEqual(estado.salvos, CERTO) && estado.naoConfiaveis === 0;
      if (!certo && nome === "novo") {
        falhou = true;
        console.log(fim);
      }
      console.log(
        `${nome.padEnd(7)} certo=${certo ? "sim" : `NÃO ${JSON.stringify(estado.salvos)}`} chamadas=${conta.chamadas} erros=${conta.erros} letras=${conta.letras} manual=${conta.manual} navegador=${conta.ms}ms total=${total}ms`,
      );
    }
  await provas(b);
} catch (e) {
  falhou = true;
  console.error(e);
} finally {
  await b.descer();
}
process.exit(falhou ? 1 : 0);
