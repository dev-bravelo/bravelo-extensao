// Implanta um build de produção do Navegador Real por cima da pasta que o Chrome do usuário já carrega
// ("Carregar sem compactação"). A extensão instalada percebe o nr-build.json novo e se recarrega sozinha
// (src/lib/disk-build-watcher.ts). Uso: node scripts/nr-deploy-local.mjs <pasta-instalada>
// Escreve o nr-build.json por último, para a recarga só acontecer com todos os arquivos no lugar.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];
if (!target || !fs.existsSync(path.join(target, "manifest.json"))) {
  console.error("uso: node scripts/nr-deploy-local.mjs <pasta-instalada com manifest.json>");
  process.exit(1);
}
const installed = JSON.parse(fs.readFileSync(path.join(target, "manifest.json"), "utf8"));
if (!["Bravelo", "Navegador Real"].includes(installed.name))
  throw new Error(`a pasta não é da extensão Bravelo: ${installed.name}`);

const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const dirty = git("status", "--porcelain", "--", "apps", "packages") !== "";
const buildId = `${git("rev-parse", "--short=8", "HEAD")}${dirty ? "-dev" : ""}-${Date.now().toString(36)}`;
// Builds from a dirty tree are development builds: they also post timing diagnostics to the local collector.
const env = { ...process.env, NR_BUILD_ID: buildId, ...(dirty ? { NR_DIAG_COLLECTOR: "1" } : {}) };
delete env.BSK_DAEMON_WS_URL;
const pnpm = process.env.NR_PNPM;
execFileSync(
  pnpm ? process.execPath : "pnpm",
  [...(pnpm ? [pnpm] : []), "--filter", "@browser-skill/extension", "build"],
  {
    cwd: root,
    env,
    stdio: "inherit",
    shell: !pnpm && process.platform === "win32",
  },
);

const dist = path.join(root, "apps", "extension", "dist", "chrome-mv3");
const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
if (manifest.name !== "Bravelo" || manifest.key !== installed.key)
  throw new Error("build com outra identidade");
const bundle = fs.readFileSync(path.join(dist, "background.js"), "utf8");
if (!bundle.includes("ws://127.0.0.1:52800") || bundle.includes("52899"))
  throw new Error("build não aponta para o daemon do usuário");
const stamp = JSON.parse(fs.readFileSync(path.join(dist, "nr-build.json"), "utf8"));
if (stamp.build !== buildId) throw new Error("nr-build.json não bate com o build");

let copied = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const from = path.join(dir, entry.name);
    const rel = path.relative(dist, from);
    if (entry.isDirectory()) {
      fs.mkdirSync(path.join(target, rel), { recursive: true });
      walk(from);
    } else if (rel !== "nr-build.json") {
      fs.copyFileSync(from, path.join(target, rel));
      copied++;
    }
  }
};
walk(dist);
fs.writeFileSync(
  path.join(target, "RELEASE.json"),
  JSON.stringify(
    {
      build: buildId,
      commit: git("rev-parse", "HEAD"),
      dirty,
      deployedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);
fs.copyFileSync(path.join(dist, "nr-build.json"), path.join(target, "nr-build.json"));
console.log(JSON.stringify({ build: buildId, files: copied + 1, target }));
