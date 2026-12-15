// Rodada da bancada antirrobô com a extensão de verdade: CfT + extensão + daemon bsk de bancada + gravador.
// Uso: node run-bench.mjs <nome> <pasta-da-extensao>   (resultado em evals/stealth/results/<nome>.json)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBenchDaemon } from "./bench-daemon.mjs";
import { launch } from "./launch.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [, , name = "bench", extDir] = process.argv;
if (!extDir) throw new Error("uso: node run-bench.mjs <nome> <pasta-da-extensao>");
const PORT = 47322;
const URL_REC = `http://127.0.0.1:${PORT}/recorder.html`;
const out = { name, ext: extDir, steps: [], pageLog: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/recorder.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(fs.readFileSync(path.join(here, "fixtures", "recorder.html")));
      }
      if (req.url === "/vai-bloquear") {
        res.writeHead(302, { location: "/verify/traffic/error?home_url=x" });
        return res.end();
      }
      if (req.url.startsWith("/verify/")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end("<title>Page Unavailable</title><h1>Page Unavailable (bancada)</h1>");
      }
      if (req.url === "/log") {
        try {
          out.pageLog = JSON.parse(body);
        } catch {}
      }
      res.writeHead(200);
      res.end("ok");
    });
  })
  .listen(PORT, "127.0.0.1");

// Preferências da extensão para a rodada (ex.: NR_PREFS='{"openAgentWindowMinimized":true}'), gravadas no
// chrome.storage.local do service worker pela porta de depuração do navegador de TESTE.
const DEBUG_PORT = 9341;
const EXTENSION_ID = process.env.NR_EXTENSION_ID || "imjcggnmmnfpfadmifaabjbolbhokbaj";
async function swEval(expression) {
  const sw = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()).find(
    (t) =>
      t.type === "service_worker" && t.url === `chrome-extension://${EXTENSION_ID}/background.js`,
  );
  if (!sw) return "sem service worker";
  const ws = new WebSocket(sw.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  const reply = await new Promise((r) => {
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) r(msg);
    };
    ws.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }),
    );
  });
  ws.close();
  return (
    reply.result?.result?.value ?? reply.result?.exceptionDetails?.exception?.description ?? reply
  );
}

async function setExtensionPrefs(prefs) {
  let sw;
  for (let i = 0; i < 40 && !sw; i++) {
    await sleep(250);
    try {
      sw = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()).find(
        (t) =>
          t.type === "service_worker" &&
          t.url === `chrome-extension://${EXTENSION_ID}/background.js`,
      );
    } catch {}
  }
  if (!sw) throw new Error("service worker da extensão não apareceu");
  const ws = new WebSocket(sw.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  const expression = `chrome.storage.local.get('bsk_interaction_preferences').then(c => chrome.storage.local.set({ bsk_interaction_preferences: { ...(c.bsk_interaction_preferences || {}), ...${JSON.stringify(prefs)} } })).then(() => 'ok')`;
  const reply = await new Promise((r) => {
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id === 1) r(msg);
    };
    ws.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }),
    );
  });
  ws.close();
  out.prefs = { prefs, reply: reply.result?.result?.value ?? reply };
}

const d = await startBenchDaemon();
const prefs = process.env.NR_PREFS ? JSON.parse(process.env.NR_PREFS) : null;
// NR_BREAKER=1: the TEST browser resolves shopee.com.br to this local server (no contact with the real site).
const BREAKER = process.env.NR_BREAKER === "1";
const browser = launch({
  extension: extDir,
  url: "about:blank",
  args: [
    ...(prefs ? [`--remote-debugging-port=${DEBUG_PORT}`] : []),
    ...(BREAKER
      ? ["--host-resolver-rules=MAP shopee.com.br 127.0.0.1, MAP seller.shopee.com.br 127.0.0.1"]
      : []),
  ],
});
if (prefs) await setExtensionPrefs(prefs);
const step = (label, args) => {
  const r = d.bsk(args);
  out.steps.push({ label, args, code: r.code, out: r.out.slice(0, 600), err: r.err.slice(0, 400) });
  return r;
};
try {
  let connected = false;
  for (let i = 0; i < 60 && !connected; i++) {
    await sleep(500);
    const s = d.bsk(["status"]);
    connected = (s.json?.browsers || []).length > 0;
  }
  out.connected = connected;
  if (!connected) throw new Error("extensão não conectou no daemon de bancada");
  if (BREAKER) {
    const nav = (label, url) => {
      const s = step(`${label}-sync`, ["--scope", "bancada", "sync"]);
      return step(label, [
        "--scope",
        "bancada",
        ...(s.json?.context_id ? ["--context", s.json.context_id] : []),
        ...(s.json?.observation_id ? ["--observation", s.json.observation_id] : []),
        "navigate",
        url,
      ]);
    };
    const act = (label) => {
      const s = step(`${label}-sync`, ["--scope", "bancada", "sync"]);
      return step(label, [
        "--scope",
        "bancada",
        ...(s.json?.context_id ? ["--context", s.json.context_id] : []),
        "click",
        "#tb",
      ]);
    };
    step("b-open", [
      "--scope",
      "bancada",
      "open",
      `http://seller.shopee.com.br:${PORT}/recorder.html`,
    ]);
    await sleep(3000);
    act("b-click-antes");
    // The site redirects on its own (like Shopee does); the breaker must notice from the tab's URL change.
    nav("b-redireciona", `http://seller.shopee.com.br:${PORT}/vai-bloquear`);
    await sleep(2000);
    act("b-click-bloqueado");
    nav("b-volta-loja", `http://seller.shopee.com.br:${PORT}/recorder.html`);
    nav("b-sai-do-site", `http://127.0.0.1:${PORT}/recorder.html`);
    await sleep(2000);
    act("b-click-fora");
    throw new Error("fim do roteiro do disjuntor");
  }
  step("open", ["--scope", "bancada", "open", URL_REC]);
  await sleep(6000); // estado estável: mede visibilidade, foco e rAF da janela do agente antes de agir
  if (prefs && process.env.NR_WINDOW === "minimized") {
    out.minimize = await swEval(
      `chrome.tabs.query({ url: '${URL_REC}' }).then(([t]) => chrome.windows.update(t.windowId, { state: 'minimized' })).then(w => w.state)`,
    );
    await sleep(4000);
  }
  if (prefs)
    out.windows = await swEval(
      `chrome.windows.getAll({ populate: true }).then(ws => ws.map(w => ({ id: w.id, state: w.state, focused: w.focused, w: w.width, h: w.height, tabs: w.tabs.map(t => t.url.slice(0, 50)) })))`,
    );
  const sync = step("sync", ["--scope", "bancada", "sync"]);
  const ctx = sync.json?.context_id || sync.json?.context || sync.json?.result?.context_id;
  const withCtx = (a) =>
    ctx ? ["--scope", "bancada", "--context", ctx, ...a] : ["--scope", "bancada", ...a];
  step("click", withCtx(["click", "#tb"]));
  await sleep(800);
  step("fill", withCtx(["fill", "#ti", "--value", process.env.NR_FILL_VALUE || "abc"]));
  await sleep(800);
  step("wheel", withCtx(["wheel", "#ti", "--delta-y", "400"]));
  await sleep(4000);
  if (process.env.NR_BOTDETECTOR === "1") {
    // Same DOM calls that exposed upstream's main-world evaluate; the page reports whether it saw them.
    {
      const s = step("bd-open-sync", ["--scope", "bancada", "sync"]);
      step("bd-open", [
        "--scope",
        "bancada",
        ...(s.json?.context_id ? ["--context", s.json.context_id] : []),
        ...(s.json?.observation_id ? ["--observation", s.json.observation_id] : []),
        "navigate",
        "https://bot-detector.rebrowser.net/",
      ]);
    }
    await sleep(5000);
    const evalStep = (label, expr) => {
      const s = step(`${label}-sync`, ["--scope", "bancada", "sync"]);
      const obs = s.json?.observation_id;
      const ctx = s.json?.context_id;
      return step(label, [
        "--scope",
        "bancada",
        ...(ctx ? ["--context", ctx] : []),
        ...(obs ? ["--observation", obs] : []),
        "evaluate",
        expr,
      ]);
    };
    evalStep(
      "bd-eval",
      "document.getElementById('detections-json'); document.getElementsByClassName('div').length",
    );
    await sleep(1500);
    const read = evalStep("bd-read", "document.body.innerText");
    const text = read.json?.value ?? read.json?.result?.value ?? "";
    out.botDetector = String(text)
      .split("\n")
      .filter((l) => /^[🟢🔴⚪️🟡]/u.test(l.trim()))
      .map((l) => l.trim());
  }
} catch (e) {
  out.error = String((e && e.stack) || e);
} finally {
  step("close", ["--scope", "bancada", "close"]);
  fs.mkdirSync(path.join(here, "results"), { recursive: true });
  const file = path.join(here, "results", `${name}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      { cfg: { name }, done: { ok: !out.error, error: out.error }, extLog: [], ...out },
      null,
      1,
    ),
  );
  console.log("resultado:", file);
  browser.close();
  d.stop();
  server.close();
  setTimeout(() => process.exit(0), 3000);
}
