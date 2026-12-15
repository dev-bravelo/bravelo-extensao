// Rodada na página "pesada" (imita a tela de campanha da Shopee) com tempo de cada passo e o diagnóstico da extensão.
// Uso: node run-pesada.mjs <nome> <pasta-da-extensao>   (resultado em evals/stealth/results/<nome>.json)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBenchDaemon } from "./bench-daemon.mjs";
import { launch } from "./launch.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [, , name = "pesada", extDir] = process.argv;
if (!extDir) throw new Error("uso: node run-pesada.mjs <nome> <pasta-da-extensao>");
const PORT = 47323;
const DEBUG_PORT = 9343;
const EXTENSION_ID = "imjcggnmmnfpfadmifaabjbolbhokbaj";
const out = { name, ext: extDir, steps: [], page: null, diag: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/pesada.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(fs.readFileSync(path.join(here, "fixtures", "pesada.html")));
      }
      if (req.url === "/chat.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(
          "<body>chat<script>setInterval(()=>{document.body.dataset.t=Date.now()},200)</script></body>",
        );
      }
      if (req.url === "/log") {
        try {
          out.page = JSON.parse(body);
        } catch {}
      }
      res.writeHead(200);
      res.end("ok");
    });
  })
  .listen(PORT, "127.0.0.1");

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
  const reply = await Promise.race([
    new Promise((r) => {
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
    }),
    sleep(5000).then(() => ({ timeout: true })),
  ]);
  ws.close();
  return reply.result?.result?.value ?? reply;
}

const d = await startBenchDaemon();
const browser = launch({
  extension: extDir,
  url: "about:blank",
  args: [`--remote-debugging-port=${DEBUG_PORT}`],
  windowSize: "1280,760",
});
const step = (label, args) => {
  const t0 = Date.now();
  const r = d.bsk(args);
  const ms = Date.now() - t0;
  out.steps.push({ label, ms, code: r.code, out: r.out.slice(0, 300), err: r.err.slice(0, 300) });
  return r;
};
const ctx = () => {
  const s = d.bsk(["--scope", "bancada", "sync"]);
  return s.json?.context_id ? ["--context", s.json.context_id] : [];
};
try {
  let connected = false;
  for (let i = 0; i < 60 && !connected; i++) {
    await sleep(500);
    connected = (d.bsk(["status"]).json?.browsers || []).length > 0;
  }
  if (!connected) throw new Error("extensão não conectou no daemon de bancada");
  step("open", ["--scope", "bancada", "open", `http://127.0.0.1:${PORT}/pesada.html`]);
  await sleep(3000);
  const c = ctx();
  const B = ["--scope", "bancada", ...c];
  step("scroll-to r40", [...B, "scroll-to", "#r40"]);
  step("wheel -200", [...B, "wheel", "#r40", "--delta-y", "-200"]);
  step("click r40 chk", [...B, "click", "#r40 label.chk"]);
  step("fill r40", [...B, "fill", "#r40 input.preco", "--value", "24,49"]);
  step("fill r41", [...B, "fill", "#r41 input.preco", "--value", "24,49"]);
  step("click r41 chk", [...B, "click", "#r41 label.chk"]);
  step("fill r42", [...B, "fill", "#r42 input.preco", "--value", "41,90"]);
  await sleep(2000);
  out.diag = await swEval("chrome.storage.local.get('nr_diag').then(x => x.nr_diag || [])");
} catch (e) {
  out.error = String(e);
} finally {
  try {
    d.bsk(["--scope", "bancada", "close"]);
  } catch {}
  browser.close();
  d.stop?.();
  server.close();
  fs.mkdirSync(path.join(here, "results"), { recursive: true });
  fs.writeFileSync(path.join(here, "results", `${name}.json`), JSON.stringify(out, null, 1));
}
const lag = (out.page?.L || [])
  .filter((e) => e.trusted && ["pointerdown", "keydown", "wheel"].includes(e.type))
  .map((e) => e.lag);
console.log(
  JSON.stringify({
    steps: out.steps.map((s) => `${s.label}:${s.code}:${s.ms}ms`),
    valores: (out.page?.estado || []).slice(40, 43).map((s) => `${s.preco}${s.sel ? "+sel" : ""}`),
    lagMs: {
      n: lag.length,
      max: Math.max(0, ...lag),
      med: lag.sort((a, b) => a - b)[Math.floor(lag.length / 2)] ?? null,
    },
    diag: Array.isArray(out.diag) ? out.diag.length : out.diag,
    erro: out.error,
  }),
);
process.exit(0);
