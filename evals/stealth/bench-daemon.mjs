// Daemon `bsk` de bancada, isolado do daemon do usuário: BSK_HOME próprio e porta 52899.
// Uso como módulo: const d = await startBenchDaemon(); ... d.bsk(['open', url]); d.stop();
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const BENCH_PORT = 52899;
export const BENCH_HOME = path.join(os.tmpdir(), "nr-bancada-bsk-home");

const env = () => ({ ...process.env, BSK_HOME: BENCH_HOME, BSK_AUTO_START: "0" });

/** Roda um comando `bsk` contra o daemon de bancada e devolve o JSON (ou o texto). */
export function bsk(args, { timeout = 60000 } = {}) {
  const r = spawnSync("bsk", [...args, "--json"], {
    env: env(),
    encoding: "utf8",
    timeout,
    windowsHide: true,
  });
  const out = (r.stdout || "").trim();
  let json;
  try {
    json = JSON.parse(out);
  } catch {
    json = undefined;
  }
  return { code: r.status, json, out, err: (r.stderr || "").trim() };
}

export async function startBenchDaemon() {
  // Cada rodada começa limpa: para um daemon de bancada que tenha sobrado e apaga o estado anterior (ledger, pareamentos).
  if (bsk(["status"], { timeout: 5000 }).code === 0) {
    bsk(["daemon", "stop"]);
    await new Promise((r) => setTimeout(r, 1500));
  }
  fs.rmSync(BENCH_HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  fs.mkdirSync(BENCH_HOME, { recursive: true });
  const child = spawn(
    "bsk",
    ["daemon", "start", "--foreground", "--port", String(BENCH_PORT), "--daemon-idle", "30m"],
    {
      env: env(),
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    },
  );
  let log = "";
  child.stderr.on("data", (c) => {
    log += c;
  });
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    await new Promise((r) => setTimeout(r, 250));
    up = bsk(["status"]).code === 0;
  }
  if (!up) {
    try {
      child.kill();
    } catch {}
    throw new Error(`daemon de bancada não subiu: ${log.slice(-400)}`);
  }
  const trust = bsk(["daemon", "trust-local", "on"]);
  if (trust.code !== 0) {
    try {
      child.kill();
    } catch {}
    throw new Error(`trust-local falhou: ${trust.err || trust.out}`);
  }
  return {
    child,
    trust,
    bsk,
    log: () => log,
    stop: () => {
      bsk(["daemon", "stop"]);
      setTimeout(() => {
        try {
          child.kill();
        } catch {}
      }, 1500);
    },
  };
}
