// Launcher único da bancada antirrobô: abre um Chromium de TESTE com perfil temporário e a extensão indicada.
// Recusa o Chrome de marca e qualquer perfil que não seja temporário, para nunca tocar no navegador logado do usuário.
// Uso como módulo: const { launch } = await import('./launch.mjs'); const b = await launch({ extension, url });
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_CHROMIUM = path.join(
  os.homedir(),
  "AppData",
  "Local",
  "ms-playwright",
  "chromium-1234",
  "chrome-win64",
  "chrome.exe",
);

/** Caminho do Chromium de teste: NR_TEST_CHROMIUM ou o Chromium do Playwright. */
export function testBrowserPath() {
  const p = process.env.NR_TEST_CHROMIUM || DEFAULT_CHROMIUM;
  const norm = p.replace(/\//g, "\\").toLowerCase();
  // Qualquer canal de marca (Chrome estável/Beta/Dev/SxS, Edge e seus canais) fica de fora.
  if (
    /\\google\\chrome[^\\]*\\application\\/.test(norm) ||
    /\\microsoft\\edge[^\\]*\\application\\/.test(norm)
  ) {
    throw new Error(`launcher recusou navegador de marca: ${p}. Use Chromium/Chrome for Testing.`);
  }
  if (!fs.existsSync(p))
    throw new Error(`Chromium de teste não encontrado: ${p} (defina NR_TEST_CHROMIUM)`);
  return p;
}

/**
 * Abre o Chromium de teste. Sempre cria um --user-data-dir temporário novo e o apaga ao fechar.
 * @param {{ extension?: string, url?: string, args?: string[], windowSize?: string }} opts
 */
export function launch({
  extension,
  url = "about:blank",
  args = [],
  windowSize = "1200,800",
} = {}) {
  if (args.some((a) => a.startsWith("--user-data-dir") || a.startsWith("--profile-directory"))) {
    throw new Error("launcher recusou perfil explícito: o perfil é sempre temporário");
  }
  const bin = testBrowserPath();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nr-bancada-perfil-"));
  const flags = [
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    `--window-size=${windowSize}`,
  ];
  // Sem janela por padrão: a bancada não pode pular na tela de quem está usando o computador.
  // NR_COM_JANELA=1 mostra a janela, para conferir a olho.
  if (process.env.NR_COM_JANELA !== "1") flags.push("--headless=new");
  if (extension) {
    const ext = path.resolve(extension);
    if (!fs.existsSync(path.join(ext, "manifest.json")))
      throw new Error(`extensão sem manifest.json: ${ext}`);
    flags.push(`--disable-extensions-except=${ext}`, `--load-extension=${ext}`);
  }
  const child = spawn(bin, [...flags, ...args, url], { stdio: "ignore" });
  console.error(`[bancada] ${bin} perfil=${profile}`);
  const close = () => {
    try {
      child.kill();
    } catch {}
    setTimeout(
      () => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }),
      1500,
    );
  };
  return { child, profile, close };
}
