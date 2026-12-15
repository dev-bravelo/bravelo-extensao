import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "nr-perfis-"));
process.env.BROWSER_SKILL_ESTADO = pasta;
delete process.env.NR_NAVEGADOR;
after(() => fs.rmSync(pasta, { recursive: true, force: true }));
const { Navegador } = await import("./navegador.mjs");
const { BskErro } = await import("./ponte.mjs");
const { apelido, conhecidos, EXTENSAO, lembrar, nomesNoChrome } = await import("./perfis.mjs");

/** Serviço de mentira: guarda os nomes e só aceita o endereço da extensão se ela for nova. */
function servico(navegadores, { nova = true, chrome = {}, registro = {} } = {}) {
  const acoes = [];
  let alvo;
  const nav = new Navegador({
    async json(nome, a) {
      acoes.push({ nome, ...a });
      if (a.action === "browsers")
        return {
          dados: navegadores.map(([instance_id, label, session_count = 0]) => ({
            instance_id,
            label,
            session_count,
          })),
        };
      if (a.action === "start") {
        alvo = navegadores.find((b) => b[0] === a.browser);
        return { dados: { session_id: "s" } };
      }
      if (a.action === "sync")
        throw new BskErro(
          JSON.stringify({ message: "Page frames cannot be observed: 0 (about:)" }),
        );
      if (a.action === "navigate") {
        if (!nova) throw new BskErro(JSON.stringify({ message: "blocked address" }));
        const novo = new URL(a.url).searchParams.get("name");
        if (!alvo[2]) alvo[1] = novo;
      }
      return { dados: {} };
    },
  });
  nav.tetoNome = 900;
  nav.noChrome = () => new Map(Object.entries(chrome));
  nav.apelido = (nome) => registro[nome];
  return { nav, acoes };
}

test("lista quem está conectado, sugere nome para quem não tem e lembra dos fechados", async () => {
  lembrar("Loja Fechada", "Pessoa 9");
  const { nav } = servico(
    [
      ["aaaa1111", "Loja A"],
      ["bbbb2222", ""],
    ],
    { chrome: { aaaa1111: "Trabalho", bbbb2222: "Pessoa 3" } },
  );
  const r = await nav.browser_profiles({});
  assert.match(r, /"Loja A".*"Trabalho"/);
  assert.match(r, /no name yet, id bbbb2222, Chrome profile "Pessoa 3"/);
  assert.match(r, /closed.*"Loja Fechada"/);
  assert.match(r, /once the user agrees/);
});

test("nomeia, fecha a janela usada e passa a achar pelo nome novo", async () => {
  const { nav, acoes } = servico([["bbbb2222", ""]], { chrome: { bbbb2222: "Pessoa 3" } });
  assert.match(await nav.browser_profiles({ name: " Loja São José " }), /^named "Loja São José"/);
  assert.equal(acoes.filter((a) => a.action === "stop").length, 1);
  assert.equal(await nav.perfil("loja sao jose"), "bbbb2222");
  assert.equal(conhecidos().find((p) => p.chrome === "Pessoa 3").nome, "Loja São José");
  await nav.browser_profiles({ name: "Loja Nova" });
  assert.equal(conhecidos().filter((p) => p.chrome === "Pessoa 3").length, 1);
});

test("nome que confundiria a escolha da conta é recusado", async () => {
  const { nav, acoes } = servico(
    [
      ["aaaa1111", "Loja A"],
      ["bbbb2222", ""],
    ],
    { chrome: { aaaa1111: "Trabalho", bbbb2222: "Pessoa 3" } },
  );
  for (const name of ["loja a", "Trabalho"])
    await assert.rejects(nav.browser_profiles({ profile: "bbbb2222", name }), /already uses/);
  for (const name of ["", "x".repeat(49), "4af57579", "a\nb"])
    await assert.rejects(nav.browser_profiles({ profile: "bbbb2222", name }), /1 to 48/);
  await assert.rejects(nav.browser_profiles({ name: "Loja C" }), /say which profile/);
  assert.ok(!acoes.some((a) => a.action === "start"));
});

test("o mesmo nome em dois perfis nunca é decidido por palpite", async () => {
  const iguais = servico([
    ["aaaa1111", "Loja"],
    ["bbbb2222", "Loja"],
  ]);
  await assert.rejects(iguais.nav.perfil("Loja"), /matches more than one/);
  const cruzado = servico(
    [
      ["aaaa1111", "Loja"],
      ["bbbb2222", "Outra"],
    ],
    { chrome: { bbbb2222: "Loja" } },
  );
  await assert.rejects(cruzado.nav.perfil("Loja"), /matches more than one/);
  assert.equal(await cruzado.nav.perfil("bbbb2222"), "bbbb2222");
  // O registro aponta "Loja" para um perfil fechado; o conectado com esse nome é outro.
  const registro = { Loja: "Trabalho" };
  const fechado = servico([["aaaa1111", "Loja"]], { chrome: { aaaa1111: "Casa" }, registro });
  await assert.rejects(fechado.nav.perfil("Loja"), /registry says Chrome profile "Trabalho"/);
  const livre = servico([["aaaa1111", ""]], { chrome: { aaaa1111: "Casa" }, registro });
  await assert.rejects(livre.nav.browser_profiles({ name: "Loja" }), /already uses/);
});

test("com tarefa aberta o nome fica salvo e a tarefa não cai", async () => {
  const { nav } = servico([["aaaa1111", "Loja A", 1]]);
  nav.janelas.set("main", { nome: "main", navegador: "aaaa1111", perfil: "Loja A" });
  assert.match(await nav.browser_profiles({ name: "Loja B" }), /saved "Loja B".*are closed/);
  // Este agente já acha pelo nome novo, inclusive se a janela se perder antes do anúncio.
  assert.equal(await nav.perfil("Loja B"), "aaaa1111");
  assert.match(await nav.browser_profiles({}), /"Loja B"/);
  assert.equal(nav.janelas.get("main").perfil, "Loja B");
});

test("extensão antiga: diz que não salvou e o que pedir ao usuário", async () => {
  for (const emUso of [0, 1]) {
    const { nav } = servico([["aaaa1111", "", emUso]], { nova: false });
    await assert.rejects(
      nav.browser_profiles({ name: "Loja B" }),
      /not saved: blocked address.*older.*update/,
    );
  }
});

test("outra tarefa aberta no meio da troca não vira aviso de falha", async () => {
  const navegadores = [["aaaa1111", "Loja A"]];
  const { nav } = servico(navegadores);
  const nomear = nav.nomear.bind(nav);
  nav.nomear = (...a) => {
    navegadores[0][2] = 1;
    return nomear(...a);
  };
  assert.match(await nav.browser_profiles({ name: "Loja B" }), /^saved "Loja B"/);
});

test("apelido do registro vale só no sistema da linha", () => {
  const tsv = path.join(pasta, "perfis.tsv");
  const meu = { darwin: "macos", win32: "windows" }[process.platform] ?? "linux";
  fs.writeFileSync(tsv, `# nota\nLoja\tOutro\toutro-sistema\tx\nLoja\tTrabalho\t${meu}\tx\n`);
  assert.equal(apelido("loja", tsv), "Trabalho");
  assert.equal(apelido("nada", tsv), undefined);
  assert.equal(apelido("loja", path.join(pasta, "nao-existe")), undefined);
});

test("lê do disco só o nome do perfil de cada navegador", () => {
  const chrome = path.join(pasta, "chrome");
  const base = path.join(chrome, "Profile 2", "Local Extension Settings", EXTENSAO);
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "000003.log"), 'x"cccc3333"y"segredo"');
  fs.writeFileSync(
    path.join(chrome, "Local State"),
    JSON.stringify({ profile: { info_cache: { Default: {}, "Profile 2": { name: "Loja" } } } }),
  );
  assert.deepEqual([...nomesNoChrome(["cccc3333", "dddd4444"], chrome)], [["cccc3333", "Loja"]]);
  assert.equal(nomesNoChrome(["cccc3333"], path.join(pasta, "nada")).size, 0);
});
