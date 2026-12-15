// Nomes dos perfis. O nome que vale é o que fica na extensão (o mesmo do popup). Aqui só se lê o Chrome para saber
// qual perfil é cada navegador conectado, e se guarda em qual perfil do Chrome cada nome mora, para achar o que está fechado.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normal } from "./pagina.mjs";

export const EXTENSAO = "imjcggnmmnfpfadmifaabjbolbhokbaj";
const REGISTRO = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "skill",
  "perfis.tsv",
);
const casa = os.homedir();
const local = process.env.LOCALAPPDATA ?? path.join(casa, "AppData", "Local");
const doSistema = (mac, windows, linux) =>
  ({ darwin: path.join(casa, mac), win32: path.join(local, windows) })[process.platform] ??
  path.join(casa, linux);
const pastaDoChrome = () =>
  process.env.NR_CHROME_DIR ||
  doSistema(
    "Library/Application Support/Google/Chrome",
    "Google/Chrome/User Data",
    ".config/google-chrome",
  );
const arquivo = () =>
  path.join(
    process.env.BROWSER_SKILL_ESTADO ||
      doSistema(
        "Library/Application Support/browser-skill",
        "browser-skill",
        ".local/state/browser-skill",
      ),
    "nomes.json",
  );

/** Nome no Chrome de cada navegador conectado. Nunca devolve conteúdo da extensão: ali mora o segredo do pareamento. */
export function nomesNoChrome(ids, chrome = pastaDoChrome()) {
  const achados = new Map();
  let perfis = {};
  try {
    perfis = JSON.parse(fs.readFileSync(path.join(chrome, "Local State"), "utf8")).profile
      .info_cache;
  } catch {}
  for (const [pasta, info] of Object.entries(perfis ?? {})) {
    const base = path.join(chrome, pasta, "Local Extension Settings", EXTENSAO);
    let dados = "";
    try {
      for (const f of fs.readdirSync(base))
        try {
          dados += fs.readFileSync(path.join(base, f), "latin1");
        } catch {}
    } catch {
      continue;
    }
    for (const id of ids) if (dados.includes(`"${id}"`)) achados.set(id, info.name || pasta);
  }
  return achados;
}

/** Perfil do Chrome de um apelido do registro da skill (perfis.tsv), só nas linhas deste sistema. */
export function apelido(pedido, registro = REGISTRO) {
  const sistema = { darwin: "macos", win32: "windows" }[process.platform] ?? "linux";
  let linhas = [];
  try {
    linhas = fs.readFileSync(registro, "utf8").split(/\r?\n/);
  } catch {}
  return linhas
    .filter((l) => !l.startsWith("#"))
    .map((l) => l.split("\t").map((c) => c.trim()))
    .find(
      ([a, c, s]) => a && c && (!s || normal(s) === sistema) && normal(a) === normal(pedido),
    )?.[1];
}

/** [{ nome, chrome }]: nomes já vistos e o perfil do Chrome de cada um. */
export function conhecidos() {
  try {
    const lista = JSON.parse(fs.readFileSync(arquivo(), "utf8"));
    return Array.isArray(lista) ? lista.filter((p) => p?.nome && p?.chrome) : [];
  } catch {
    return [];
  }
}

export function lembrar(nome, chrome) {
  if (!nome || !chrome) return;
  const antes = conhecidos();
  if (antes.some((p) => p.nome === nome && p.chrome === chrome)) return;
  const lista = [
    ...antes.filter((p) => normal(p.nome) !== normal(nome) && p.chrome !== chrome),
    { nome, chrome },
  ];
  try {
    fs.mkdirSync(path.dirname(arquivo()), { recursive: true });
    const novo = `${arquivo()}.${process.pid}`;
    fs.writeFileSync(novo, `${JSON.stringify(lista, null, 1)}\n`);
    fs.renameSync(novo, arquivo());
  } catch {} // só perde o atalho para perfil fechado
}
