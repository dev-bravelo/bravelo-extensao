// Release do Navegador Real: build de produção da extensão (porta padrão do daemon, 52800) copiado para uma pasta
// imutável FORA do repositório, com SHA256SUMS. É desta pasta que o Chrome do usuário carrega a extensão ("Carregar
// sem compactação"), nunca da pasta de desenvolvimento: editar o repositório não muda a extensão instalada.
// Uso: node scripts/nr-release.mjs   (recusa árvore suja; não sobrescreve uma release existente)

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { releasesDir } from "./nr-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

if (git("status", "--porcelain", "--", "apps", "packages", "crates")) {
  console.error(
    "árvore suja em apps/packages/crates: faça commit (com /code-review) antes da release",
  );
  process.exit(1);
}
const sha = git("rev-parse", "--short=8", "HEAD");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "apps", "extension", "package.json"), "utf8"),
);
const name = `navegador-real-${pkg.version}-${sha}`;
const releases = releasesDir();
const out = path.join(releases, name);
if (fs.existsSync(out)) {
  console.error(`release já existe (imutável): ${out}`);
  process.exit(1);
}

// Id do build igual ao do deploy local (commit + hora), e sem o coletor de diagnóstico dos builds de desenvolvimento.
const env = { ...process.env, NR_BUILD_ID: `${sha}-${Date.now().toString(36)}` };
delete env.BSK_DAEMON_WS_URL; // produção usa a porta padrão do daemon do usuário
delete env.NR_DIAG_COLLECTOR;
const pnpm = process.env.NR_PNPM ? ["node", [process.env.NR_PNPM]] : ["pnpm", []];
execFileSync(pnpm[0], [...pnpm[1], "--filter", "@browser-skill/extension", "build"], {
  cwd: root,
  env,
  stdio: "inherit",
  shell: process.platform === "win32" && !process.env.NR_PNPM,
});

const dist = path.join(root, "apps", "extension", "dist", "chrome-mv3");
const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
if (manifest.name !== "Bravelo" || !manifest.key)
  throw new Error("manifest sem identidade da extensão Bravelo");
const bundle = fs.readFileSync(path.join(dist, "background.js"), "utf8");
if (bundle.includes("ws://127.0.0.1:52899"))
  throw new Error("build de bancada (porta 52899) não pode virar release");

fs.mkdirSync(out, { recursive: true });
fs.cpSync(dist, out, { recursive: true });
// A licença MIT do código original (Tencent) viaja com toda cópia distribuída.
fs.copyFileSync(path.join(root, "LICENSE"), path.join(out, "LICENSE.txt"));
fs.writeFileSync(
  path.join(out, "AVISOS.txt"),
  `A extensão Bravelo é baseada no BrowserSkill (https://github.com/Tencent/BrowserSkill), © 2026 Tencent, licença MIT
(LICENSE.txt). O Bravelo é independente e não é afiliado à Tencent.

Inclui a biblioteca Mediabunny ${pkg.dependencies.mediabunny}, licença MPL-2.0 (https://www.mozilla.org/MPL/2.0/). Código-fonte:
https://github.com/Vanilagy/mediabunny
`,
);
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
};
walk(out);
const sums = files
  .map(
    (file) =>
      `${createHash("sha256").update(fs.readFileSync(file)).digest("hex")}  ${path.relative(out, file).replaceAll("\\", "/")}`,
  )
  .sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
fs.writeFileSync(path.join(out, "SHA256SUMS"), `${sums.join("\n")}\n`);
fs.writeFileSync(
  path.join(out, "RELEASE.json"),
  JSON.stringify(
    {
      name,
      version: pkg.version,
      commit: git("rev-parse", "HEAD"),
      builtAt: new Date().toISOString(),
      extensionId: "imjcggnmmnfpfadmifaabjbolbhokbaj",
      files: files.length,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ release: out, files: files.length }, null, 1));
