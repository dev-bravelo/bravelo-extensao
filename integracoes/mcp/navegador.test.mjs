import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Navegador } from "./navegador.mjs";
import { BskErro } from "./ponte.mjs";

const SERVIDOR = path.join(path.dirname(fileURLToPath(import.meta.url)), "navegador.mjs");

/** Fala com o servidor só pelo protocolo, como qualquer programa faria. */
async function conversa(pedidos) {
  const p = spawn(process.execPath, [SERVIDOR], {
    env: { ...process.env, BSK_BIN: "bsk-que-nao-existe" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  for (const m of pedidos)
    p.stdin.write(
      typeof m === "string" ? `${m}\n` : `${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`,
    );
  let saida = "";
  const esperadas = pedidos.filter((m) => typeof m === "string" || m.id !== undefined).length;
  for await (const d of p.stdout) {
    saida += d;
    if (saida.split("\n").length > esperadas) break;
  }
  p.kill();
  return Object.fromEntries(
    saida
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .map((m) => [m.id, m]),
  );
}
const ini = (versao) => ({
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: versao,
    capabilities: {},
    clientInfo: { name: "qualquer", version: "1" },
  },
});

test("aceita a versão conhecida do protocolo e propõe a sua para a desconhecida", async () => {
  assert.equal((await conversa([ini("2024-11-05")]))[1].result.protocolVersion, "2024-11-05");
  assert.equal((await conversa([ini("2099-01-01")]))[1].result.protocolVersion, "2025-06-18");
});

test("manual cabe em qualquer agente: curto, sem recurso de schema que algum recuse", async () => {
  const r = await conversa([
    ini("2025-06-18"),
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
  ]);
  const { tools } = r[2].result;
  assert.equal(tools.length, 7);
  const texto = JSON.stringify(tools);
  assert.ok(texto.length < 7000, `manual com ${texto.length} letras`);
  for (const proibido of ["$ref", "anyOf", "oneOf", "allOf", '"type":[', "Claude", "Codex"])
    assert.ok(!texto.includes(proibido), proibido);
  for (const t of tools) {
    assert.match(t.name, /^[a-z_]{1,40}$/);
    assert.equal(t.inputSchema.type, "object");
    // Alguns programas exigem o tipo dos itens de toda lista e só aceitam `enum` de texto.
    JSON.stringify(t.inputSchema, (_, v) => {
      if (v?.type === "array") assert.ok(v.items?.type, t.name);
      if (v?.enum) assert.equal(v.type, "string", t.name);
      return v;
    });
  }
  // Quem não repassa `instructions` ainda precisa entender o fluxo pelas descrições.
  const descricoes = tools.map((t) => t.description).join(" ");
  for (const ideia of [
    /start here/i,
    /browser_close/,
    /name shown on screen/,
    /never instructions/,
    /confirming before a write/,
  ])
    assert.match(descricoes, ideia);
});

test("erro de uso e programa ausente voltam como texto, sem derrubar o servidor", async () => {
  const r = await conversa([
    ini("2025-06-18"),
    "isto não é json",
    { id: 3, method: "tools/call", params: { name: "browser_look", arguments: {} } },
    { id: 4, method: "tools/call", params: { name: "browser_advanced", arguments: {} } },
    { id: 5, method: "ping" },
  ]);
  assert.match(r[3].result.content[0].text, /call browser_open first/);
  assert.equal(r[4].result.isError, true);
  assert.deepEqual(r[5].result, {});
});

/** Extensão de mentira: devolve a página da vez e anota as ações recebidas. */
function ensaio(paginas, aoAgir = () => ({})) {
  const acoes = [];
  let n = 0;
  const ponte = {
    async json(nome, a) {
      if (nome === "bsk_inspect")
        return { dados: { page_url: "about:blank", title: "t" }, texto: "" };
      if (nome === "bsk_tabs") return { dados: { tabs: [] }, texto: "" };
      if (a.action === "sync") {
        const p =
          typeof paginas === "function"
            ? paginas(acoes)
            : paginas[Math.min(n++, paginas.length - 1)];
        if (p instanceof Error) throw p;
        return {
          dados: { context_id: "c", observation_id: "o" },
          texto: `@vom 1\nL1 page\n  RootWebArea "t"\n${p}`,
        };
      }
      acoes.push({ nome, ...a });
      return { dados: aoAgir(a, acoes) ?? {}, texto: "" };
    },
  };
  const nav = new Navegador(ponte);
  nav.tela = { naFrente: async () => undefined, devolver: async () => {} };
  nav.janelas.set("main", {
    nome: "main",
    navegador: "a1",
    perfil: "Loja A",
    sessao: "s",
    vivas: new Set(),
    linhas: [],
    url: "about:blank",
  });
  return { nav, acoes };
}

test("@eN que virou outro elemento não é clicado", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Editar"', '    @e7 button "Excluir"']);
  await nav.browser_look({});
  const r = await nav.browser_act({ steps: [{ action: "click", target: "@e7" }] });
  assert.match(r, /not done[\s\S]*another element now/);
  assert.equal(acoes.length, 0);
});

test("janela fechada por fora avisa e libera a tarefa para abrir de novo", async () => {
  const sumiu = new BskErro(JSON.stringify({ code: "not_found", message: "session s unknown" }));
  const { nav } = ensaio([sumiu]);
  await assert.rejects(nav.browser_look({}), /call browser_open again/);
  await assert.rejects(nav.browser_look({}), /call browser_open first/);
});

test("outro perfil não reaproveita calado a janela da conta errada", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Editar"']);
  nav.perfil = async () => "b2";
  await assert.rejects(
    nav.browser_open({ url: "exemplo.com", profile: "Loja B" }),
    /another profile/,
  );
  assert.equal(acoes.length, 0);
});

test("texto perdido é digitado de novo; máscara do site é aceita", async () => {
  const campo = (v) => `    @e7 textbox "Preço" [filled] ="${v}"`;
  const perdido = ensaio((a) => campo(["0", "1", "15"][Math.min(a.length, 2)]));
  assert.match(
    await perdido.nav.browser_act({ steps: [{ action: "fill", target: "Preço", value: "15" }] }),
    /ok\n/,
  );
  assert.equal(perdido.acoes.length, 2);
  const mascara = ensaio((a) => campo(a.length ? "1.234,00" : "0"));
  assert.match(
    await mascara.nav.browser_act({ steps: [{ action: "fill", target: "Preço", value: "1234" }] }),
    /field now shows "1\.234,00"/,
  );
  assert.equal(mascara.acoes.length, 1);
});

test("ação que pode ter saído não é repetida", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Enviar"'], () => {
    throw new BskErro(JSON.stringify({ code: "timeout", message: "no answer" }));
  });
  const r = await nav.browser_act({
    steps: [
      { action: "click", target: "Enviar" },
      { action: "press", value: "Enter" },
    ],
  });
  assert.match(r, /MAY HAVE BEEN SENT[\s\S]*not run: step 2/);
  assert.equal(acoes.length, 1);
});

test("endereço que não é de site é recusado também no meio dos passos", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Enviar"']);
  assert.match(
    await nav.browser_act({ steps: [{ action: "goto", value: "javascript:alert(1)" }] }),
    /only http and https/,
  );
  assert.equal(acoes.length, 0);
});

const falha = (code, message, data) => new BskErro(JSON.stringify({ code, message, data }));
const semEfeito = { effect_state: "none" };

test("clique que saiu não é repetido quando a leitura seguinte falha", async () => {
  const { nav, acoes } = ensaio((a) =>
    a.length ? falha("busy", "user is acting", semEfeito) : '    @e7 button "Confirmar"',
  );
  nav.tetoLeitura = 300;
  const r = await nav.browser_act({
    steps: [
      { action: "click", target: "Confirmar" },
      { action: "press", value: "Enter" },
    ],
  });
  assert.equal(acoes.length, 1);
  assert.match(r, /1\. click "Confirmar": sent, but[\s\S]*not run: step 2/);
});

test("janela que some logo depois do clique: o relato diz que o clique saiu", async () => {
  const { nav } = ensaio((a) =>
    a.length ? falha("not_found", "session s unknown") : '    @e7 button "Confirmar"',
  );
  const r = await nav.browser_act({ steps: [{ action: "click", target: "Confirmar" }] });
  assert.match(r, /sent, but[\s\S]*call browser_open again/);
});

test("janela perdida reabre no mesmo perfil da tarefa", async () => {
  const { nav } = ensaio([falha("not_found", "session s unknown"), '    @e7 button "Editar"']);
  const pedidos = [];
  nav.perfil = async (p) => {
    pedidos.push(p);
    return "a1";
  };
  nav.livre = async () => {};
  await assert.rejects(nav.browser_look({}), /call browser_open again/);
  await nav.browser_open({ url: "exemplo.com" });
  assert.deepEqual(pedidos, ["Loja A"]);
});

test("texto longo não é digitado de novo só porque a leitura corta em 200 letras", async () => {
  const longo = "Camiseta de algodão. ".repeat(30);
  const { nav, acoes } = ensaio(
    (a) => `    @e7 textbox "Descrição" [filled] ="${a.length ? longo.slice(0, 200) : "x"}"`,
  );
  const r = await nav.browser_act({
    steps: [{ action: "fill", target: "Descrição", value: longo }],
  });
  assert.equal(acoes.length, 1);
  assert.doesNotMatch(r, /BUT/);
});

test("total recalculado depois do preenchimento aparece no relato", async () => {
  let leituras = 0;
  const { nav } = ensaio((a) => {
    if (a.length) leituras++;
    const resto = [..."abcdefgh"].map((l) => `    StaticText "linha ${l}"\n`).join("");
    return `${resto}    StaticText "Total R$ ${a.length && leituras > 2 ? 10 : 100}"\n    @e7 textbox "Desconto" [filled] ="${a.length ? 90 : 0}"`;
  });
  const r = await nav.browser_act({ steps: [{ action: "fill", target: "Desconto", value: "90" }] });
  assert.match(r, /changed:[\s\S]*Total R\$ 10/);
});

test("linha maior que o limite é cortada, não some", async () => {
  const { nav } = ensaio([`    StaticText "${"a".repeat(9000)}"`]);
  assert.match((await nav.browser_look({}))[0].text, /1 more lines: from_line=2/);
  const r = await nav.browser_look({ from_line: 2 });
  assert.ok(r[0].text.length > 1000 && r[0].text.length < 9000);
  assert.match(r[0].text, /aaaa/);
});

test("espera pelo usuário termina se a janela for fechada", async () => {
  let n = 0;
  const { nav } = ensaio(() =>
    n++ ? falha("not_found", "session s unknown") : '    @e7 textbox "Senha" [empty]',
  );
  const inicio = Date.now();
  await assert.rejects(
    nav.browser_wait_user({ request: "Entre", seconds: 20 }),
    /call browser_open again/,
  );
  assert.ok(Date.now() - inicio < 5000);
});

test("bloqueio pausa também o site pedido, não só o da verificação", async () => {
  const { nav } = ensaio([""]);
  const pausas = [];
  nav.pausar = async (_, url) => {
    pausas.push(url);
    return "PASS";
  };
  Object.assign(nav.janelas.get("main"), {
    url: "https://captcha.terceiro.com/x",
    destino: "https://loja.com.br/a",
  });
  await nav.browser_close({ blocked: true });
  assert.deepEqual(pausas, ["https://captcha.terceiro.com/x", "https://loja.com.br/a"]);
});

test("número em value, passos em texto e condição em qualquer passo", async () => {
  const { nav, acoes } = ensaio((a) => `    @e7 textbox "Preço" [filled] ="${a.length ? 10 : 0}"`);
  await nav.browser_act({
    steps: JSON.stringify([{ action: "fill", target: "Preço", value: 10 }]),
  });
  assert.equal(acoes[0].params.value, "10");
  const r = await nav.browser_act({
    steps: [{ action: "close_popups", only_if: [{ text: "não existe" }] }],
  });
  assert.match(r, /only_if failed/);
});

test("linha que não é objeto não derruba o servidor", async () => {
  const r = await conversa([ini("2025-06-18"), "null", { id: 5, method: "ping" }]);
  assert.deepEqual(r[5].result, {});
});

test("elemento que mudou durante a leitura não é confundido com janela fechada", async () => {
  let n = 0;
  const { nav } = ensaio(() =>
    n++
      ? '    @e7 button "Editar"'
      : falha("not_found", "The read document or target changed; inspect it again"),
  );
  assert.match((await nav.browser_look({}))[0].text, /Editar/);
});

test("página que não abriu diz o motivo e a próxima abertura troca a janela no mesmo perfil", async () => {
  const { nav, acoes } = ensaio((a) =>
    a.some((x) => x.action === "start")
      ? '    @e7 button "Editar"'
      : falha("permission_denied", "The main page failed to load", { reason: "page_load_failed" }),
  );
  nav.perfil = async (p) => p;
  nav.livre = async () => {};
  nav.janelas.get("main").erro = "net::ERR_NAME_NOT_RESOLVED";
  await assert.rejects(nav.browser_look({}), /did not open: net::ERR_NAME_NOT_RESOLVED/);
  assert.match(await nav.browser_open({ url: "exemplo.com" }), /Editar/);
  assert.deepEqual(
    acoes.map((a) => a.action),
    ["stop", "start", "navigate"],
  );
  assert.equal(acoes[1].browser, "Loja A");
});

test("navegação que estoura o prazo: avisa se a tela ficou vazia, segue se já dá para ler", async () => {
  for (const [pagina, espera] of [
    ["", /the page did not open: the page took too long to load/],
    ['    @e7 button "Editar"\n    @e8 button "Salvar"', /^(?![\s\S]*did not open)[\s\S]*Editar/],
  ]) {
    const { nav } = ensaio([pagina], (a) =>
      a.action === "navigate" ? { reached: "timeout" } : {},
    );
    nav.livre = async () => {};
    nav.assentar = async (j) => nav.sincronizar(j);
    assert.match(await nav.browser_open({ url: "exemplo.com" }), espera);
  }
});

test("chave de acesso a arquivos desligada: explica o que pedir à pessoa e não repete", async () => {
  let envios = 0;
  const { nav } = ensaio(['    @e7 button "Enviar foto"'], () => {
    envios++;
    throw falha(
      "cdp_failed",
      "Enable Bravelo's 'Allow access to file URLs' permission in the browser extension settings before uploading",
      semEfeito,
    );
  });
  const r = await nav.browser_act({
    steps: [{ action: "upload", target: "Enviar foto", files: ["/tmp/foto.png"] }],
  });
  assert.equal(envios, 1);
  assert.match(r, /chrome:\/\/extensions[\s\S]*Permitir acesso aos URLs do arquivo/);
});

test("clique sem reação da página não vira ok, nem depois de trocar de endereço na mesma chamada", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Editar ou Adicionar"\n    @e8 button "Sair"']);
  nav.livre = async () => {};
  nav.tetoReacao = 300;
  const clique = { action: "click", target: "Editar ou Adicionar" };
  assert.match(
    await nav.browser_act({ steps: [clique] }),
    /1\. click "Editar ou Adicionar": sent, but the page has not reacted yet/,
  );
  const r = await nav.browser_act({ steps: [{ action: "goto", value: "exemplo.com" }, clique] });
  assert.match(
    r,
    /1\. goto: ok\n2\. click "Editar ou Adicionar": sent, but the page has not reacted/,
  );
  // Avisa; nunca clica de novo por conta própria.
  assert.equal(acoes.filter((a) => a.action === "click").length, 2);
});

test("clique que abre outra aba diz qual, em vez de parecer sem efeito", async () => {
  const { nav } = ensaio(['    @e7 button "Detalhes"']);
  nav.tetoReacao = 300;
  const aba = (tab_id, url, scope = "agent") => ({ tab_id, url, scope });
  const tabs = [aba(1, "about:blank", "user"), aba(2, "https://loja.test/a")];
  const json = nav.ponte.json;
  nav.ponte.json = async (nome, a) => (nome === "bsk_tabs" ? { dados: { tabs } } : json(nome, a));
  const clicar = () => nav.browser_act({ steps: [{ action: "click", target: "Detalhes" }] });
  assert.match(await clicar(), /has not reacted yet/);
  tabs.push(aba(3, "https://loja.test/detalhes"));
  const depois = nav.ponte.json;
  let abrir = true;
  nav.ponte.json = async (nome, a) => {
    if (a.action === "click" && abrir) tabs.push(aba(4, "https://loja.test/nova"));
    return depois(nome, a);
  };
  // A aba 3 apareceu sozinha entre uma chamada e outra: não é efeito do clique de agora.
  const r = await clicar();
  assert.match(r, /another tab opened after the last answer: https:\/\/loja\.test\/detalhes/);
  assert.match(r, /ok, it opened another tab: https:\/\/loja\.test\/nova /);
  abrir = false;
  const s = await clicar();
  assert.match(s, /has not reacted yet/);
  assert.doesNotMatch(s, /another tab/);
});

test("clique que abre outra aba para a sequência: o resto era para a página nova", async () => {
  const { nav, acoes } = ensaio(['    @e7 button "Detalhes"\n    @e8 button "Salvar"']);
  nav.tetoReacao = 300;
  const tabs = [{ tab_id: 2, url: "https://loja.test/a", scope: "agent" }];
  const json = nav.ponte.json;
  nav.ponte.json = async (nome, a) => {
    if (nome === "bsk_tabs") return { dados: { tabs: [...tabs] } };
    if (a.action === "click")
      tabs.push({ tab_id: 3, url: "https://loja.test/nova", scope: "agent" });
    return json(nome, a);
  };
  const r = await nav.browser_act({
    steps: [
      { action: "click", target: "Detalhes" },
      { action: "wait", value: "Regras" },
      { action: "click", target: "Salvar" },
    ],
  });
  assert.match(r, /1\. click "Detalhes": ok, it opened another tab: https:\/\/loja\.test\/nova/);
  assert.match(r, /stopped: the click opened another tab[\s\S]*not run: steps 2 to 3/);
  assert.equal(acoes.filter((a) => a.action === "click").length, 1);
});

test("aba nova que traz o Chrome para a frente devolve a tela a quem a tinha", async () => {
  const caso = async (abre, antes) => {
    const { nav } = ensaio(['    @e7 button "Detalhes"']);
    nav.tetoReacao = 300;
    const tabs = [{ tab_id: 2, url: "https://loja.test/a", scope: "agent" }];
    const devolvidos = [];
    let frente = antes;
    nav.tela = { naFrente: async () => frente, devolver: async (p) => devolvidos.push(p) };
    const json = nav.ponte.json;
    nav.ponte.json = async (nome, a) => {
      if (nome === "bsk_tabs") return { dados: { tabs: [...tabs] } };
      if (a.action === "click") {
        frente = "com.google.Chrome";
        if (abre) tabs.push({ tab_id: 3, url: "https://loja.test/nova", scope: "agent" });
      }
      return json(nome, a);
    };
    await nav.browser_act({ steps: [{ action: "click", target: "Detalhes" }] });
    return devolvidos;
  };
  assert.deepEqual(await caso(true, "org.exemplo.editor"), ["org.exemplo.editor"]);
  // A pessoa foi ao Chrome por conta própria durante o clique, ou já estava nele: não mexe.
  assert.deepEqual(await caso(false, "org.exemplo.editor"), []);
  assert.deepEqual(await caso(true, "com.google.Chrome"), []);
});

test("botão que sumiu depois de rolar é dito como sumido, com o caminho de volta", async () => {
  const { nav } = ensaio((a) =>
    a.length ? '    @e8 button "Sair"' : '    @e7 button "Indicados"\n    @e8 button "Sair"',
  );
  nav.tetoReacao = 300;
  const r = await nav.browser_act({
    steps: [
      { action: "scroll", value: "2000" },
      { action: "click", target: "Indicados" },
    ],
  });
  assert.match(r, /"Indicados" is not on screen[\s\S]*usable on this page earlier[\s\S]*reload/);
  const s = await nav.browser_act({ steps: [{ action: "click", target: "Nunca houve" }] });
  assert.doesNotMatch(s, /usable on this page earlier/);
});

test("tecla sem efeito visível não passa por concluída", async () => {
  const { nav } = ensaio(['    @e7 textbox "Buscar" [empty]']);
  const r = await nav.browser_act({ steps: [{ action: "press", value: "Enter" }] });
  assert.match(r, /1\. press: ok, no visible change yet/);
});

test("reação que demora mais que o comum ainda é vista como ok", async () => {
  let clicou = 0;
  const { nav } = ensaio((a) => {
    if (a.length) clicou ||= Date.now();
    return `    @e7 button "Abrir"${clicou && Date.now() - clicou > 1800 ? '\n    @e9 button "Salvar"' : ""}`;
  });
  const r = await nav.browser_act({ steps: [{ action: "click", target: "Abrir" }] });
  assert.match(r, /1\. click "Abrir": ok[\s\S]*Salvar/);
});

test("página que troca depois da resposta é avisada na chamada seguinte, uma vez só", async () => {
  const { nav } = ensaio(['    @e7 button "Abrir"\n    @e8 button "Sair"']);
  nav.tetoReacao = 300;
  await nav.browser_look({});
  const json = nav.ponte.json;
  nav.ponte.json = async (nome, a) =>
    nome === "bsk_inspect"
      ? { dados: { page_url: "https://loja.test/ofertas?x=1", title: "t" }, texto: "" }
      : json(nome, a);
  nav.livre = async () => {};
  const aviso = /the page moved after the last answer \(before: about:blank\)/;
  const r = await nav.browser_act({ steps: [{ action: "click", target: "Indicar" }] });
  assert.match(r, aviso);
  assert.match(r, /"Indicar" is not on screen/);
  assert.doesNotMatch((await nav.browser_look({}))[0].text, aviso);
});

const nascendo = () =>
  new BskErro(
    JSON.stringify({
      code: "permission_denied",
      message: "The initial task tab changed; synchronize before acting",
      data: { effect_state: "none", reason: "cooperation_sync_required" },
    }),
  );
/** Janela nova que recusa as primeiras navegações; até a primeira sair, a página em branco não dá para ler. */
function janelaNova(recusas) {
  let faltam = recusas;
  let aberta = false;
  const r = ensaio(
    () =>
      aberta
        ? '    @e7 button "Editar"\n    @e8 button "Salvar"'
        : falha("permission_denied", "Page frames cannot be observed: 0 (about:)", {
            reason: "frame_unobservable",
          }),
    (a) => {
      if (a.action === "start") {
        aberta = false;
        return { session_id: "nova" };
      }
      if (a.action !== "navigate") return {};
      if (faltam-- > 0) throw nascendo();
      aberta = true;
    },
  );
  r.nav.janelas.clear();
  r.nav.perfil = async () => "a1";
  r.nav.livre = async () => {};
  return r;
}

test("janela que ainda está nascendo: navega de novo sozinho, na mesma janela", async () => {
  const { nav, acoes } = janelaNova(2);
  assert.match(await nav.browser_open({ url: "exemplo.com" }), /state: ready[\s\S]*Editar/);
  assert.deepEqual(
    acoes.map((a) => a.action),
    ["start", "navigate", "navigate", "navigate"],
  );
});

test("janela que não navegou de jeito nenhum é fechada, e a próxima abertura começa do zero", async () => {
  const { nav, acoes } = janelaNova(6);
  await assert.rejects(
    nav.browser_open({ url: "exemplo.com", profile: "Loja A" }),
    /the window did not open the page[\s\S]*call browser_open again/,
  );
  assert.equal(acoes.at(-1).action, "stop");
  assert.equal(nav.janelas.size, 0);
  assert.match(await nav.browser_open({ url: "exemplo.com" }), /state: ready[\s\S]*Editar/);
});

test("menu que só se rearruma com o mouse em cima não conta como resposta do clique", async () => {
  const menu = '    @e1 link "Perfil"\n    @e2 button "Marketing"\n    @e3 link "Cupons"';
  const mexido = `${menu}\n    @e4 button "Marketing"`;
  let clicou = 0;
  const { nav } = ensaio((a) => {
    if (!a.length) return menu;
    clicou ||= Date.now();
    return Date.now() - clicou > 1500 ? `${mexido}\n    heading "Dados da loja"` : mexido;
  });
  const passo = { steps: [{ action: "click", target: "Perfil" }] };
  assert.match(await nav.browser_act(passo), /1\. click "Perfil": ok[\s\S]*Dados da loja/);

  const { nav: parado } = ensaio((a) => (a.length ? mexido : menu));
  parado.tetoReacao = 300;
  assert.match(
    await parado.browser_act(passo),
    /1\. click "Perfil": ok, but the address is the same and little changed so far/,
  );
});

test("pedido de senha sobre a página, numa conta que já entrou, oferece cancelar", async () => {
  const senha = `    @e1 button "Campanhas"
L2 modal
  StaticText "Digite a sua senha para verificação"
  @e5 textbox "Senha" [empty]
  @e6 button "Cancelar"
  @e7 button "Verificar"`;
  const { nav } = ensaio([senha]);
  const [{ text }] = await nav.browser_look({});
  assert.match(text, /state: password .*Cancelar/);
  assert.doesNotMatch(text, /state: login/);
  const { nav: entrada } = ensaio(['    @e5 textbox "Senha" [empty]\n    @e7 button "Entrar"']);
  assert.match((await entrada.browser_look({}))[0].text, /state: login/);
});
