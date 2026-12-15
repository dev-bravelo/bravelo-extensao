// Gera (uma vez) o par de chaves da extensão Navegador Real e imprime a chave pública (campo `key` do manifesto) e o
// ID resultante. A chave privada fica FORA do repositório, em %USERPROFILE%\.navegador-real\extension-key.pem.
// Uso: node scripts/nr-gen-key.mjs   (não sobrescreve uma chave existente)
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = path.join(os.homedir(), ".navegador-real");
const pemPath = path.join(dir, "extension-key.pem");
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(pemPath)) {
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  fs.writeFileSync(pemPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}
const pub = crypto
  .createPublicKey(fs.readFileSync(pemPath))
  .export({ type: "spki", format: "der" });
const key = pub.toString("base64");
// ID da extensão: SHA-256 da chave pública DER, 32 primeiros dígitos hex mapeados para a..p.
const id = crypto
  .createHash("sha256")
  .update(pub)
  .digest("hex")
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
console.log(JSON.stringify({ key, id, privateKey: pemPath }, null, 1));
