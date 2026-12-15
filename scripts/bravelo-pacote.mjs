// Pacote de instalação manual da extensão Bravelo: um zip para descompactar e carregar em chrome://extensions com
// "Carregar sem compactação". É o arquivo que vai na release do GitHub.
// Uso: node scripts/bravelo-pacote.mjs <pasta de saída>   (recusa mudança sem commit)
//   bravelo-extensao-<versão>.zip
//     COMO-INSTALAR.txt
//     bravelo-extensao/   a pasta que o Chrome carrega (SHA256SUMS, LICENSE.txt e AVISOS.txt dentro)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipCommand } from "./nr-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.argv[2]) {
  console.error("uso: node scripts/bravelo-pacote.mjs <pasta de saída>");
  process.exit(2);
}
// O guia e a licença também vão no zip: nada sem commit pode entrar.
if (execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()) {
  console.error("há mudança sem commit: o pacote sai só do que está no Git");
  process.exit(1);
}
const saida = path.resolve(process.argv[2]);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bravelo-pacote-"));
try {
  // O mesmo build conferido das outras instalações, numa pasta temporária.
  execFileSync(process.execPath, [path.join(root, "scripts", "nr-release.mjs")], {
    stdio: "inherit",
    env: { ...process.env, NR_RELEASE_DIR: path.join(temp, "release") },
  });
  const [release] = fs.readdirSync(path.join(temp, "release"));
  const pacote = path.join(temp, "pacote");
  const extensao = path.join(pacote, "bravelo-extensao");
  fs.mkdirSync(pacote);
  fs.renameSync(path.join(temp, "release", release), extensao);
  fs.copyFileSync(
    path.join(root, "scripts", "instalador", "COMO-INSTALAR.txt"),
    path.join(pacote, "COMO-INSTALAR.txt"),
  );

  const { version } = JSON.parse(fs.readFileSync(path.join(extensao, "manifest.json"), "utf8"));
  const zip = path.join(saida, `bravelo-extensao-${version}.zip`);
  fs.mkdirSync(saida, { recursive: true });
  fs.rmSync(zip, { force: true });
  const [programa, args] = zipCommand(zip, pacote, fs.readdirSync(pacote));
  execFileSync(programa, args, { stdio: "inherit" });
  const sha256 = createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
  console.log(JSON.stringify({ zip, sha256 }, null, 1));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
