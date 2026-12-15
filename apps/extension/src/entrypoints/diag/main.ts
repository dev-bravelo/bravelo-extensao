// Navegador Real: renders the timing ring (see src/lib/nr-diag.ts) as JSON lines, refreshed every second.
import { NR_BUILD_MESSAGE } from "@/lib/disk-build-watcher";
import { DIAG_STORAGE_KEY } from "@/lib/nr-diag";

const build = document.getElementById("build");
const count = document.getElementById("count");
const out = document.getElementById("diag");
if (build) build.textContent = __NR_BUILD_ID__;

async function render(): Promise<void> {
  const items = await chrome.storage.local.get(DIAG_STORAGE_KEY);
  const entries = Array.isArray(items[DIAG_STORAGE_KEY])
    ? (items[DIAG_STORAGE_KEY] as unknown[])
    : [];
  if (count) count.textContent = String(entries.length);
  if (out) out.textContent = entries.map((e) => JSON.stringify(e)).join("\n");
}

// Navegador Real: this page is read from disk, so it can be newer than the running service worker. If the worker does
// not report this page's build, reload the extension so the deployed build takes over (works for the first deploy too,
// when the running worker predates the disk-build watcher).
async function syncRunningBuild(): Promise<void> {
  const reply = await Promise.race([
    chrome.runtime.sendMessage({ type: NR_BUILD_MESSAGE }).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  const running = (reply as { build?: unknown } | undefined)?.build;
  // Reload only on a confirmed mismatch: a slow (cold) worker that does not answer in time must not cut live sessions.
  if (typeof running !== "string" || running === __NR_BUILD_ID__) return;
  if (out) out.textContent = `recarregando: rodando ${String(running)}, disco ${__NR_BUILD_ID__}`;
  chrome.runtime.reload();
}

// Local collector (developer machine only): when something listens on 127.0.0.1:47399, hand it the ring so an agent
// can read timings without access to extension pages. Errors (nothing listening) are ignored.
const COLLECTOR = "http://127.0.0.1:47399/nr-diag";
async function postToCollector(): Promise<void> {
  if (!__NR_DIAG_COLLECTOR__) return;
  const items = await chrome.storage.local.get(DIAG_STORAGE_KEY);
  const reply = await chrome.runtime.sendMessage({ type: NR_BUILD_MESSAGE }).catch(() => undefined);
  await fetch(COLLECTOR, {
    method: "POST",
    body: JSON.stringify({
      page: __NR_BUILD_ID__,
      running: (reply as { build?: unknown } | undefined)?.build,
      at: Date.now(),
      entries: items[DIAG_STORAGE_KEY] ?? [],
    }),
  }).catch(() => {});
}

void syncRunningBuild();
void render();
setInterval(() => void render(), 1000);
setInterval(() => void postToCollector(), 2000);
