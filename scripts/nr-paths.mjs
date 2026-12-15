// Pastas do Navegador Real por sistema (usadas por nr-release, nr-publish e pelos instaladores).
//   Windows: %LOCALAPPDATA%\navegador-real
//   macOS:   ~/Library/Application Support/navegador-real
//   Linux:   ~/.local/share/navegador-real
import os from "node:os";
import path from "node:path";

export function dataDir() {
  const home = os.homedir();
  if (process.platform === "win32")
    return path.join(
      process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
      "navegador-real",
    );
  if (process.platform === "darwin")
    return path.join(home, "Library", "Application Support", "navegador-real");
  return path.join(
    process.env.XDG_DATA_HOME || path.join(home, ".local", "share"),
    "navegador-real",
  );
}

export function releasesDir() {
  return process.env.NR_RELEASE_DIR || path.join(dataDir(), "release");
}

/** Comando que cria .zip: tar do Windows e do macOS (bsdtar) com -a; no Linux, zip. */
export function zipCommand(outZip, dir, entries) {
  if (process.platform === "win32")
    return ["tar.exe", ["-a", "-c", "-f", outZip, "-C", dir, ...entries]];
  if (process.platform === "darwin")
    return ["tar", ["-a", "-c", "-f", outZip, "-C", dir, ...entries]];
  return ["sh", ["-c", 'cd "$1" && shift && zip -q -r "$0" "$@"', outZip, dir, ...entries]];
}
