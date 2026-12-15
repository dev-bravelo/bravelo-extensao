/**
 * Navegador Real: self-update for unpacked installs.
 *
 * Chrome serves an unpacked extension's files straight from disk, but keeps running the code it loaded until the
 * extension is reloaded. The local deploy script copies a new build over the installed folder and writes
 * `nr-build.json` last; this watcher notices the new build id and reloads the extension, so a fix reaches the
 * user's Chrome without a click on chrome://extensions. Packed (store) installs have an `update_url` and are left
 * alone. Only the build id is read from disk; no code is fetched from anywhere.
 */

export const DISK_BUILD_FILE = "nr-build.json";
export const DISK_BUILD_POLL_MS = 5000;
/** Runtime message an extension page sends to learn the build the service worker is running. */
export const NR_BUILD_MESSAGE = "nr-running-build";

/** Answers `NR_BUILD_MESSAGE` with this worker's build id. */
export function answerRunningBuild(): void {
  if (typeof chrome?.runtime?.onMessage?.addListener !== "function") return;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if ((message as { type?: unknown } | undefined)?.type !== NR_BUILD_MESSAGE) return false;
    sendResponse({ build: __NR_BUILD_ID__ });
    return false;
  });
}

export interface DiskBuildWatcherDeps {
  currentBuild: string;
  readDiskBuild: () => Promise<string | undefined>;
  reload: () => void;
  /** Reloading in the middle of a page action would cut it; wait until the extension is idle. */
  isBusy?: () => boolean;
}

/** One check: reload when the build on disk is complete and differs from the running one. Returns true on reload. */
export async function checkDiskBuild(deps: DiskBuildWatcherDeps): Promise<boolean> {
  const onDisk = await deps.readDiskBuild().catch(() => undefined);
  if (!onDisk || onDisk === deps.currentBuild) return false;
  if (deps.isBusy?.()) return false;
  deps.reload();
  return true;
}

async function readPackagedBuild(): Promise<string | undefined> {
  const response = await fetch(chrome.runtime.getURL(DISK_BUILD_FILE), { cache: "no-store" });
  if (!response.ok) return undefined;
  const data = (await response.json()) as { build?: unknown };
  return typeof data.build === "string" && data.build.length > 0 ? data.build : undefined;
}

/** Starts polling for unpacked installs only. Returns a stop function. */
export function startDiskBuildWatcher(isBusy?: () => boolean): () => void {
  const manifest =
    typeof chrome?.runtime?.getManifest === "function" ? chrome.runtime.getManifest() : undefined;
  if (!manifest || manifest.update_url || typeof chrome.runtime.reload !== "function")
    return () => {};
  const deps: DiskBuildWatcherDeps = {
    currentBuild: __NR_BUILD_ID__,
    readDiskBuild: readPackagedBuild,
    reload: () => {
      console.info("[nr] new build on disk; reloading the extension");
      chrome.runtime.reload();
    },
    ...(isBusy ? { isBusy } : {}),
  };
  const timer = setInterval(() => void checkDiskBuild(deps), DISK_BUILD_POLL_MS);
  return () => clearInterval(timer);
}
