// Conversa com o `bsk mcp` (programa oficial) por baixo. O agente não vê estas ferramentas nem o formato delas.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TETO_RESPOSTA = 300_000; // maior que a espera mais longa pedida ao bsk (240 s)
const WINDOWS = process.platform === "win32";
const SCRIPTS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "skill",
  "scripts",
);

function caminhoBsk() {
  if (process.env.BSK_BIN) return process.env.BSK_BIN;
  const local = path.join(os.homedir(), ".local", "bin", WINDOWS ? "bsk.exe" : "bsk");
  return fs.existsSync(local) ? local : "bsk";
}

/**
 * No macOS, aba nova traz o Chrome inteiro para a frente, e a extensão não consegue devolver a tela a outro programa.
 * No Windows, esconder a janela já devolve a vez ao programa de antes.
 */
export const CHROME = "com.google.Chrome";
const rodar = (programa, args) =>
  new Promise((ok) =>
    execFile(programa, args, { timeout: 2000 }, (erro, saida) => ok(erro ? "" : saida)),
  );
export const tela = {
  async naFrente() {
    if (process.platform !== "darwin") return undefined;
    const id = (await rodar("lsappinfo", ["front"])).trim();
    return id
      ? (await rodar("lsappinfo", ["info", "-only", "bundleid", id])).match(
          /bundleID="([^"]+)"/,
        )?.[1]
      : undefined;
  },
  devolver: (programa) => rodar("open", ["-b", programa]),
};

export class BskErro extends Error {
  constructor(texto) {
    let d = {};
    try {
      d = JSON.parse(texto);
    } catch {}
    super(d.message ?? texto);
    this.codigo = d.code;
    this.motivo = d.data?.reason;
    // O Chrome não deixa a extensão ler arquivos do computador: só a pessoa liga a chave, repetir não adianta.
    if (/access to file URLs/i.test(this.message)) {
      this.permanente = true;
      this.message =
        "Chrome does not let the extension read local files, so nothing was sent. Ask the user to open chrome://extensions, Bravelo, Details, and turn on 'Allow access to file URLs' (Portuguese: 'Permitir acesso aos URLs do arquivo'), then try again.";
    }
    // Sem informação, presume o pior: a ação pode ter sido enviada.
    this.enviada =
      d.data?.press_sent === false
        ? false
        : d.code === "invalid_params"
          ? false
          : d.data?.effect_state !== "none";
  }
}

export class Ponte {
  #processo;
  #pronto;
  #seq = 0;
  #abertas = new Map();

  #ligar() {
    if (this.#pronto) return this.#pronto;
    const p = spawn(caminhoBsk(), ["mcp"], {
      env: { ...process.env, BSK_AUTO_START: "0" },
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    this.#processo = p;
    const cair = (motivo) => {
      if (this.#processo !== p) return;
      this.#processo = this.#pronto = undefined;
      for (const { rejeitar } of this.#abertas.values())
        rejeitar(new BskErro(`the bsk program stopped (${motivo})`));
      this.#abertas.clear();
    };
    p.on("error", (e) => cair(e.message));
    p.on("exit", (c) => cair(`exit ${c}`));
    p.stdin.on("error", () => {});
    let buf = "";
    p.stdout.setEncoding("utf8").on("data", (d) => {
      buf += d;
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const linha = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try {
          m = JSON.parse(linha);
        } catch {
          continue;
        }
        const a = this.#abertas.get(m.id);
        if (!a) continue;
        this.#abertas.delete(m.id);
        m.error ? a.rejeitar(new BskErro(m.error.message)) : a.resolver(m.result);
      }
    });
    this.#pronto = this.#pedir("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "navegador-real", version: "1" },
    }).then(() => {
      p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    });
    return this.#pronto;
  }

  #pedir(method, params) {
    return new Promise((resolver, rejeitar) => {
      const id = ++this.#seq;
      const relogio = setTimeout(() => {
        this.#abertas.delete(id);
        rejeitar(new BskErro("the bsk program did not answer"));
      }, TETO_RESPOSTA);
      const fim = (f) => (v) => {
        clearTimeout(relogio);
        f(v);
      };
      this.#abertas.set(id, { resolver: fim(resolver), rejeitar: fim(rejeitar) });
      this.#processo.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  async ferramentas() {
    await this.#ligar();
    return (await this.#pedir("tools/list", {})).tools;
  }

  /** Chama uma ferramenta bsk_*; devolve os blocos de conteúdo ou lança BskErro. */
  async bruto(name, args) {
    await this.#ligar();
    const r = await this.#pedir("tools/call", { name, arguments: args });
    if (r.isError)
      throw new BskErro(r.content?.map((c) => c.text ?? "").join("\n") ?? "unknown error");
    return r.content ?? [];
  }

  async json(name, args) {
    const c = await this.bruto(name, args);
    return { dados: JSON.parse(c[0]?.text || "{}"), texto: c[1]?.text ?? "" };
  }

  fechar() {
    this.#processo?.kill();
  }
}

/** Roda um script da skill (a regra de perfil e de pausa mora lá) e devolve a linha final. */
export function script(nome, args) {
  const [cmd, a] = WINDOWS
    ? [
        "powershell",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.join(SCRIPTS, `${nome}.ps1`),
          ...args,
        ],
      ]
    : [path.join(SCRIPTS, `${nome}.sh`), args];
  return new Promise((r) =>
    execFile(
      cmd,
      a,
      { encoding: "utf8", timeout: 60_000, windowsHide: true },
      (erro, stdout, stderr) =>
        r({
          codigo: erro ? (typeof erro.code === "number" ? erro.code : -1) : 0,
          linha: (stdout.trim() || stderr.trim() || erro?.message || "").split("\n").at(-1).trim(),
        }),
    ),
  );
}
