// Conecta agentes de IA ao Navegador Real (skills e servidor MCP). Windows, macOS e Linux.
// Uso: node scripts/conectar-agentes.mjs [--antigravity] [--claude-code] [--codex] [--cursor] [--claude-desktop] [--todos] [--mostrar]
//   O MCP ligado é o do agente (integracoes/mcp/navegador.mjs), que usa o `bsk mcp` por baixo. Roda do clone canônico:
//   o caminho gravado é o deste clone.
//   --antigravity: acrescenta "navegador-real" em ~/.gemini/config/mcp_config.json (com cópia .bak)
//   --claude-code / --codex / --cursor: liga a pasta de skills do agente a integracoes/skill (atalho, não cópia),
//     pelo `nr-skill.mjs ligar`. Não usa mais `bsk install-skill`: ele copia a skill, e a cópia fica para trás.
//     Liga também o MCP: no Claude Code e no Codex pelo programa deles (`mcp add`), no Cursor em ~/.cursor/mcp.json.
//   --claude-desktop: acrescenta "navegador-real" em mcpServers do claude_desktop_config.json (com cópia .bak)
//   --mostrar: só imprime a configuração, para colar em qualquer outro agente que fale MCP. Não grava nada.
//   --todos: todos acima. Agente com plugin próprio: ver integracoes/README.md.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const has = (flag) => process.argv.includes(`--${flag}`) || process.argv.includes("--todos");
const harnesses = ["claude-code", "codex", "cursor"].filter(has);
const mostrar = process.argv.includes("--mostrar");
if (harnesses.length === 0 && !has("claude-desktop") && !has("antigravity") && !mostrar) {
  console.error(
    "uso: node scripts/conectar-agentes.mjs [--antigravity] [--claude-code] [--codex] [--cursor] [--claude-desktop] [--todos] [--mostrar]",
  );
  process.exit(2);
}

// Caminho absoluto do bsk: aplicativos gráficos (Antigravity, Claude Desktop) não herdam o PATH do terminal.
function bskPath() {
  if (process.env.NR_BSK) {
    if (!fs.existsSync(process.env.NR_BSK)) {
      throw new Error(`NR_BSK aponta para um caminho inexistente: ${process.env.NR_BSK}`);
    }
    return process.env.NR_BSK;
  }
  const comandos =
    process.platform === "win32"
      ? [
          ["where", ["bsk.exe"]],
          ["where", ["bsk"]],
        ]
      : [["which", ["bsk"]]];
  for (const [cmd, args] of comandos) {
    try {
      const linhas = execFileSync(cmd, args, { encoding: "utf8" })
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const found =
        process.platform === "win32"
          ? (linhas.find((l) => /\.exe$/i.test(l)) ?? linhas[0])
          : linhas[0];
      if (found) return found;
    } catch {}
  }
  const local = path.join(
    os.homedir(),
    ".local",
    "bin",
    process.platform === "win32" ? "bsk.exe" : "bsk",
  );
  if (fs.existsSync(local)) return local;
  throw new Error(
    "bsk não encontrado: instale o CLI do BrowserSkill (README, Instalar, passo 3) ou defina NR_BSK",
  );
}

for (const id of harnesses) {
  console.log(`== ${id}`);
  execFileSync(process.execPath, [path.join(root, "scripts", "nr-skill.mjs"), "ligar", `--${id}`], {
    stdio: "inherit",
  });
}

// Caminhos absolutos do Node e do servidor, pelo mesmo motivo do bsk.
function servidorMcp() {
  const bsk = bskPath();
  // Fora do lugar padrão, vai escrito: o agente pode abrir o servidor sem o PATH do terminal.
  const padrao = path.join(os.homedir(), ".local", "bin", path.basename(bsk));
  return {
    command: process.execPath,
    args: [path.join(root, "integracoes", "mcp", "navegador.mjs")],
    ...(bsk !== padrao ? { env: { BSK_BIN: bsk } } : {}),
  };
}

if (mostrar)
  console.log(JSON.stringify({ mcpServers: { "navegador-real": servidorMcp() } }, null, 2));

// `mcp add` recusa nome que já existe: tira o antigo antes, para a troca de caminho valer.
for (const [id, programa, escopo] of [
  ["claude-code", "claude", ["--scope", "user"]],
  ["codex", "codex", []],
]) {
  if (!harnesses.includes(id)) continue;
  try {
    execFileSync(process.platform === "win32" ? "where" : "which", [programa], { stdio: "ignore" });
  } catch {
    console.warn(
      `== ${id}: o programa \`${programa}\` não está neste terminal, o MCP não foi ligado. Configuração para colar: node scripts/conectar-agentes.mjs --mostrar`,
    );
    if (!process.argv.includes("--todos")) process.exitCode = 1;
    continue;
  }
  const { command, args, env } = servidorMcp();
  const extra = env ? ["--env", `BSK_BIN=${env.BSK_BIN}`] : [];
  const add = ["mcp", "add", "navegador-real", ...escopo, ...extra, "--", command, ...args];
  // No Windows o programa pode ser um .cmd, que só roda pelo shell; aí caminho com espaço precisa de aspas.
  const windows = process.platform === "win32";
  const opcoes = { encoding: "utf8", shell: windows };
  const aspas = (lista) => (windows ? lista.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : lista);
  try {
    try {
      execFileSync(programa, ["mcp", "remove", "navegador-real", ...escopo], {
        ...opcoes,
        stdio: "ignore",
      });
    } catch {}
    execFileSync(programa, aspas(add), { ...opcoes, stdio: "pipe" });
    console.log(`== ${id} (mcp ligado): abra uma sessão nova para as ferramentas aparecerem`);
  } catch (e) {
    process.exitCode = 1;
    console.warn(
      `== ${id}: não consegui ligar o MCP (${String(e.message).split("\n")[0]}). Rode: ${programa} ${add.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`,
    );
  }
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function gravarMcp(file, servidor) {
  let config = {};
  const existe = fs.existsSync(file);
  if (existe) {
    const bruto = fs
      .readFileSync(file, "utf8")
      .replace(/^\uFEFF/, "")
      .trim();
    if (bruto) {
      const parsed = JSON.parse(bruto);
      if (!isPlainObject(parsed)) {
        throw new Error(`config MCP inválido (esperado objeto JSON na raiz): ${file}`);
      }
      config = parsed;
    }
    if (config.mcpServers !== undefined && !isPlainObject(config.mcpServers)) {
      throw new Error(`campo "mcpServers" inválido (esperado objeto JSON): ${file}`);
    }
  }
  const atual = config.mcpServers?.["navegador-real"];
  const jaIgual = isPlainObject(atual) && JSON.stringify(atual) === JSON.stringify(servidor);
  if (config.mcpServers?.["browser-skill"]) {
    console.warn(
      `aviso: ${file} já contém "browser-skill" em mcpServers; remova um deles se as ferramentas bsk_* aparecerem duplicadas`,
    );
  }
  if (jaIgual) return "ja_configurado";

  if (existe) fs.copyFileSync(file, `${file}.bak`);
  config.mcpServers = {
    ...(config.mcpServers ?? {}),
    "navegador-real": servidor,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return "atualizado";
}

if (has("antigravity")) {
  const file = path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
  const status = gravarMcp(file, servidorMcp());
  console.log(
    `== antigravity (${status}): ${file} (recarregue os MCPs em Additional Options (...) > MCP Servers ou abra nova conversa)`,
  );
}

if (has("cursor")) {
  const file = path.join(os.homedir(), ".cursor", "mcp.json");
  console.log(`== cursor (${gravarMcp(file, servidorMcp())}): ${file} (reinicie o Cursor)`);
}

if (has("claude-desktop")) {
  const home = os.homedir();
  const file =
    process.platform === "win32"
      ? path.join(
          process.env.APPDATA || path.join(home, "AppData", "Roaming"),
          "Claude",
          "claude_desktop_config.json",
        )
      : process.platform === "darwin"
        ? path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")
        : path.join(home, ".config", "Claude", "claude_desktop_config.json");
  const status = gravarMcp(file, servidorMcp());
  console.log(`== claude-desktop (${status}): ${file} (reinicie o Claude Desktop)`);
}
