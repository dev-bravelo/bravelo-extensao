// Prova: uma extensão sem compactação enxerga, por fetch(chrome.runtime.getURL(...)), um arquivo trocado no disco?
// E chrome.runtime.reload() passa a rodar o background.js novo? Só Chrome for Testing com perfil temporário.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch } from "./launch.mjs";

const EXTENSION_ID = "imjcggnmmnfpfadmifaabjbolbhokbaj";
const PORT = 9342;
const src = process.argv[2];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nr-probe-ext-"));
fs.cpSync(src, dir, { recursive: true });
fs.writeFileSync(path.join(dir, "nr-build.json"), JSON.stringify({ build: "A" }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = launch({ extension: dir, args: [`--remote-debugging-port=${PORT}`] });
const out = {};
async function sw() {
  for (let i = 0; i < 16; i++) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(
        (x) =>
          x.type === "service_worker" &&
          x.url === `chrome-extension://${EXTENSION_ID}/background.js`,
      );
      if (t) return t;
    } catch {}
    await sleep(500);
  }
  throw new Error("sw não apareceu");
}
async function evalIn(target, expression) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const reply = new Promise((r) =>
    ws.addEventListener("message", (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) r(msg);
    }),
  );
  ws.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    }),
  );
  const r = await Promise.race([reply, sleep(4000).then(() => ({ timeout: true }))]);
  ws.close();
  return r.result?.result?.value ?? r;
}
try {
  let t = await sw();
  const read = `fetch(chrome.runtime.getURL('nr-build.json'), {cache:'no-store'}).then(r=>r.text())`;
  out.antes = await evalIn(t, read);
  fs.writeFileSync(path.join(dir, "nr-build.json"), JSON.stringify({ build: "B" }));
  await sleep(500);
  out.depoisDeTrocarNoDisco = await evalIn(t, read);
  // 1º: recarregar sem mudar o código
  await evalIn(t, 'chrome.runtime.reload(), "ok"').catch(() => "desconectou");
  await sleep(3000);
  try {
    t = await sw();
    out.voltouSemMudanca = true;
  } catch {
    out.voltouSemMudanca = false;
  }
  // 2º: background.js novo (marcador) e recarrega
  fs.appendFileSync(path.join(dir, "background.js"), '\n;globalThis.__nrProbe = "novo";\n');
  out.marcadorAntesDoReload = await evalIn(t, "String(globalThis.__nrProbe)");
  await evalIn(t, 'chrome.runtime.reload(), "ok"').catch(() => "desconectou");
  await sleep(3000);
  // A MV3 service worker starts on an event; opening an extension page wakes it if it is idle.
  await fetch(`http://127.0.0.1:${PORT}/json/new?chrome-extension://${EXTENSION_ID}/popup.html`, {
    method: "PUT",
  }).catch(() => {});
  out.alvos = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json())
    .map((x) => `${x.type}:${x.url}`)
    .slice(0, 6);
  t = await sw();
  out.marcadorDepoisDoReload = await evalIn(t, "String(globalThis.__nrProbe)");
} catch (e) {
  out.erro = String(e);
} finally {
  b.close();
  setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 2500);
}
console.log(JSON.stringify(out));
