// Prova de ponta a ponta dos nomes de perfil: o agente lista, nomeia e abre pelo nome, no navegador isolado.
// Uso: NR_TEST_CHROMIUM=<Chromium de teste> node evals/painel/perfis.mjs <extensão de bancada>
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nomesNoChrome } from "../../integracoes/mcp/perfis.mjs";
import { clienteMcp, subir } from "./bancada.mjs";

const SERVIDOR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../integracoes/mcp/navegador.mjs",
);
const b = await subir({ extensao: process.argv[2] });
const env = {
  ...b.env,
  BSK_BIN: b.bsk,
  NR_CHROME_DIR: b.perfilDoNavegador,
  BROWSER_SKILL_ESTADO: path.join(b.env.BSK_HOME, "estado"),
};
delete env.NR_NAVEGADOR;
const mcp = await clienteMcp(process.execPath, [SERVIDOR], env);
const chamar = async (nome, args) => {
  const t = Date.now();
  const r = await mcp.chamar(nome, args);
  const texto = r.texto;
  console.log(
    `\n>> ${nome} ${JSON.stringify(args)} (${Date.now() - t} ms)\n${texto.slice(0, 600)}`,
  );
  return { texto, erro: r.erro };
};
try {
  // Navegador recém-criado demora uns 10 s para gravar a lista de perfis no disco.
  for (let i = 0; i < 40 && !nomesNoChrome([b.navegador], b.perfilDoNavegador).size; i++)
    await new Promise((r) => setTimeout(r, 500));
  assert.match((await chamar("browser_profiles", {})).texto, /no name yet.*Chrome profile "/);
  assert.match((await chamar("browser_profiles", { name: "Loja São José" })).texto, /^named /);
  assert.match((await chamar("browser_profiles", {})).texto, /"Loja São José"/);
  const aberta = await chamar("browser_open", { url: b.url, profile: "loja sao jose" });
  assert.match(aberta.texto, /profile: Loja São José/);
  assert.match(
    (await chamar("browser_profiles", { profile: "Loja São José", name: "Loja Dois" })).texto,
    /saved "Loja Dois".*closed/,
  );
  // Com tarefa aberta a conexão não cai: a janela segue respondendo.
  assert.equal((await chamar("browser_look", {})).erro, false);
  await chamar("browser_close", {});
  await new Promise((r) => setTimeout(r, 4000));
  assert.match((await chamar("browser_profiles", {})).texto, /"Loja Dois"/);
  assert.equal((await chamar("browser_profiles", { name: "4af57579" })).erro, true);
  console.log("\nok");
} finally {
  mcp.fechar?.();
  await b.descer();
}
