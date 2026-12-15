/**
 * Navegador Real: timing diagnostics for real-site debugging.
 *
 * A bounded ring of per-step timings (native input clock, cooperation preparation, dispatch, frame waits), kept in
 * memory and mirrored to chrome.storage.local so it survives a service-worker restart or a self-update. The
 * extension page `diag.html` renders it, and agents read that page; nothing is sent anywhere. Entries hold method
 * names, event types and durations only (no page text, URLs or values).
 */

export const DIAG_STORAGE_KEY = "nr_diag";
export const DIAG_CAPACITY = 400;

export interface DiagEntry {
  at: number;
  kind: string;
  build?: string;
  [field: string]: unknown;
}

const ring: DiagEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

const COLLECTOR_URL = "http://127.0.0.1:47399/nr-diag";
let collectorRetryAt = 0;

/** Development builds only: hand the ring to a collector on this machine (no tab needed). Backs off when absent. */
function postToCollector(): void {
  if (typeof __NR_DIAG_COLLECTOR__ === "undefined" || !__NR_DIAG_COLLECTOR__) return;
  if (Date.now() < collectorRetryAt || typeof fetch !== "function") return;
  void fetch(COLLECTOR_URL, {
    method: "POST",
    body: JSON.stringify({
      running: __NR_BUILD_ID__,
      at: Date.now(),
      entries: ring.slice(-DIAG_CAPACITY),
    }),
  }).catch(() => {
    collectorRetryAt = Date.now() + 30_000;
  });
}

function flush(): void {
  flushTimer = undefined;
  try {
    void chrome.storage?.local
      ?.set({ [DIAG_STORAGE_KEY]: ring.slice(-DIAG_CAPACITY) })
      ?.catch?.(() => {});
  } catch {
    // Diagnostics never break an action.
  }
  postToCollector();
}

/** Record one timing entry (cheap; storage writes are batched). */
export function diag(kind: string, fields: Record<string, unknown> = {}): void {
  ring.push({
    at: Date.now(),
    kind,
    build: typeof __NR_BUILD_ID__ === "string" ? __NR_BUILD_ID__ : undefined,
    ...fields,
  });
  if (ring.length > DIAG_CAPACITY) ring.splice(0, ring.length - DIAG_CAPACITY);
  if (!flushTimer) flushTimer = setTimeout(flush, 500);
}

/** Test seam. */
export function diagEntries(): readonly DiagEntry[] {
  return ring;
}

export function resetDiag(): void {
  ring.length = 0;
}

export const round = (ms: number) => Math.round(ms * 10) / 10;
