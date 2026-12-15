// Um agente novo, sem guia, skill nem terminal, entende o MCP sozinho? Mesma tarefa, mesmo painel, só muda o MCP.
// Uso: NR_TEST_CHROMIUM=<Chromium de teste> node evals/painel/agente.mjs <extensão de bancada> <antigo|novo> [modelo] [outro pedido]
// Usa o `claude -p` deste computador e gasta da conta dele. O MCP é o mesmo para qualquer agente.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clienteMcp, subir } from "./bancada.mjs";

const SERVIDOR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../integracoes/mcp/navegador.mjs",
);
const [extensao, qual = "novo", modelo = "sonnet", outroPedido] = process.argv.slice(2);
const b = await subir({ extensao });
try {
  const estado = path.join(b.env.BSK_HOME, "estado");
  const env = {
    BSK_HOME: b.env.BSK_HOME,
    BSK_AUTO_START: "0",
    NR_NAVEGADOR: b.navegador,
    BROWSER_SKILL_ESTADO: estado,
    BSK_BIN: b.bsk,
  };
  const servidor =
    qual === "novo"
      ? { command: process.execPath, args: [SERVIDOR], env }
      : { command: b.bsk, args: ["mcp"], env };
  const pasta = fs.mkdtempSync(path.join(b.env.BSK_HOME, "agente-"));
  const config = path.join(pasta, "mcp.json");
  fs.writeFileSync(config, JSON.stringify({ mcpServers: { navegador: servidor } }));
  const pedido =
    outroPedido ??
    `No painel ${b.url}, coloque a Camiseta Modelo 13 com dois níveis de desconto: a partir de 2 unidades, 10%; a partir de 5 unidades, 15%. Só confirme se o preço dela for R$ 41,90. A alteração está autorizada.${qual === "novo" ? "" : ` Navegador: ${b.navegador}.`} No fim, feche a janela e diga em uma frase o que ficou salvo.`;
  const inicio = Date.now();
  const p = spawn(
    "claude",
    [
      ...["-p", pedido, "--model", modelo, "--mcp-config", config, "--strict-mcp-config"],
      ...["--setting-sources", "", "--tools", "", "--allowedTools", "mcp__navegador"],
      ...["--output-format", "stream-json", "--verbose"],
    ],
    { cwd: pasta, stdio: ["ignore", "pipe", "inherit"] },
  );
  let saida = "";
  p.stdout.on("data", (d) => (saida += d));
  const relogio = setTimeout(() => p.kill(), 240_000);
  await new Promise((r) => p.on("exit", r));
  clearTimeout(relogio);
  const eventos = saida
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  for (const e of eventos)
    for (const c of e.message?.content ?? [])
      if (c.type === "tool_use")
        console.log(
          ">>",
          c.name.replace("mcp__navegador__", ""),
          JSON.stringify(c.input).slice(0, 420),
        );
      else if (c.type === "tool_result" && c.is_error)
        console.log("   ERRO", JSON.stringify(c.content).slice(0, 240));
  const fim = eventos.find((e) => e.type === "result");
  console.log("\nresposta:", fim?.result ?? "(não terminou em 240 s)");
  console.log(
    `${qual}: ${((Date.now() - inicio) / 1000).toFixed(0)} s, ${fim?.num_turns ?? "?"} rodadas, US$ ${fim?.total_cost_usd?.toFixed(3) ?? "?"}`,
  );
  console.log("salvo no painel:", JSON.stringify(b.salvos));
} finally {
  await b.descer();
}
