// Publica uma release do Navegador Real num canal de distribuição (pasta sincronizada entre as máquinas, ou pasta que
// depois sobe para um servidor HTTPS). O canal fica com:
//   navegador-real-<build>.zip   a pasta da release inteira (com SHA256SUMS e LICENSE.txt)
//   latest.json                  { name, version, build, commit, file, sha256, size, publishedAt }
//   instalar/atualizar-navegador-real.ps1 (Windows), instalar/atualizar-navegador-real.sh (macOS), LEIA-ME.txt
// O latest.json é gravado por último: um PC que atualiza no meio da publicação ainda vê a versão anterior inteira.
// Uso: node scripts/nr-publish.mjs --canal <pasta> [--release <pasta>]
//   --release: padrão = a release mais nova na pasta de releases do sistema (ver nr-paths.mjs)
//   --canal:   ou a variável NR_CANAL; não há padrão
// Roda em Windows, macOS e Linux.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { releasesDir, zipCommand } from "./nr-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const releases = releasesDir();
const release =
  arg("release") ??
  fs
    .readdirSync(releases, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("navegador-real-"))
    .map((d) => path.join(releases, d.name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const canal = arg("canal") ?? process.env.NR_CANAL;
if (!canal) {
  console.error("diga a pasta do canal: --canal <pasta> ou a variável NR_CANAL");
  process.exit(2);
}
if (!release || !fs.existsSync(path.join(release, "manifest.json"))) {
  console.error(`release inválida: ${release}`);
  process.exit(1);
}

const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const read = (name) => JSON.parse(fs.readFileSync(path.join(release, name), "utf8"));

// 1. A release precisa estar íntegra e ser de produção.
const manifest = read("manifest.json");
if (manifest.name !== "Bravelo" || !manifest.key)
  throw new Error("release sem identidade da extensão Bravelo");
if (manifest.update_url)
  throw new Error("release com update_url não é a instalação sem compactação esperada");
const bundle = fs.readFileSync(path.join(release, "background.js"), "utf8");
if (bundle.includes("52899"))
  throw new Error("build de bancada (porta 52899) não pode ser publicado");
const sums = fs.readFileSync(path.join(release, "SHA256SUMS"), "utf8").trim().split("\n");
for (const line of sums) {
  const [hash, rel] = [line.slice(0, 64), line.slice(66)];
  if (sha256(path.join(release, rel)) !== hash) throw new Error(`SHA256SUMS não bate: ${rel}`);
}
if (!fs.existsSync(path.join(release, "LICENSE.txt")))
  throw new Error("release sem LICENSE.txt (gere com nr-release.mjs)");
const { build } = read("nr-build.json");
const info = read("RELEASE.json");
if (!build) throw new Error("release sem nr-build.json");

// 2. Zip da pasta inteira (tar do Windows/macOS com -a; zip no Linux).
fs.mkdirSync(canal, { recursive: true });
const file = `navegador-real-${build}.zip`;
const zip = path.join(canal, file);
// tar escolhe o formato pela extensão (-a): o temporário também precisa terminar em .zip.
const tmp = zip.replace(/\.zip$/, ".parcial.zip");
fs.rmSync(tmp, { force: true });
const [zipBin, zipArgs] = zipCommand(tmp, release, fs.readdirSync(release));
execFileSync(zipBin, zipArgs, { stdio: "inherit" });
fs.renameSync(tmp, zip);

// 3. Scripts dos PCs (Windows e macOS) e leia-me, sempre a versão do commit publicado.
const scripts = [
  "instalar-navegador-real.ps1",
  "atualizar-navegador-real.ps1",
  "instalar-navegador-real.sh",
  "atualizar-navegador-real.sh",
  "LEIA-ME.txt",
];
for (const script of scripts) {
  fs.copyFileSync(path.join(root, "scripts", "instalador", script), path.join(canal, script));
  if (script.endsWith(".sh")) fs.chmodSync(path.join(canal, script), 0o755);
}

// 4. latest.json por último.
const latest = {
  name: info.name,
  version: info.version,
  build,
  commit: info.commit,
  file,
  sha256: sha256(zip),
  size: fs.statSync(zip).size,
  publishedAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(canal, "latest.json.tmp"), `${JSON.stringify(latest, null, 2)}\n`);
fs.renameSync(path.join(canal, "latest.json.tmp"), path.join(canal, "latest.json"));
console.log(JSON.stringify({ canal, ...latest }));
