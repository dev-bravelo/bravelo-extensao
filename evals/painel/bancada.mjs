// Bancada isolada: painel de mentira, serviço `bsk` próprio (porta 52899, BSK_HOME temporário) e navegador
// sem tela com perfil temporário. Nunca encosta no Chrome nem no serviço do usuário.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PORTA = 52899;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export async function subir({ extensao, bsk = "bsk" }) {
  const navegador = process.env.NR_TEST_CHROMIUM;
  if (!navegador || /google chrome\.app|\\google\\chrome\\/i.test(navegador))
    throw new Error("defina NR_TEST_CHROMIUM com um Chromium de teste (nunca o Chrome do usuário)");
  // Compilada sem a porta da bancada, ela se conectaria ao serviço do usuário.
  if (!fs.readFileSync(path.join(extensao, "background.js"), "utf8").includes(`127.0.0.1:${PORTA}`))
    throw new Error(
      `extensão sem a porta da bancada: compile com BSK_DAEMON_WS_URL=ws://127.0.0.1:${PORTA}`,
    );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nr-painel-"));
  const env = { ...process.env, BSK_HOME: path.join(tmp, "home"), BSK_AUTO_START: "0" };
  for (const k of Object.keys(env)) if (/^(CLAUDE|CODEX|CURSOR|DSH)/.test(k)) delete env[k];
  fs.mkdirSync(env.BSK_HOME);
  const salvos = []; // o que o painel recebeu de fato, sem depender do que o agente diz
  const site = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x");
    if (u.pathname === "/salvo") {
      let corpo = "";
      q.on("data", (d) => {
        corpo += d;
      }).on("end", () => salvos.push(JSON.parse(corpo)));
      return r.writeHead(204).end();
    }
    if (u.pathname === "/vai") return r.writeHead(302, { location: "/?limpo" }).end();
    r.setHeader("content-type", "text/html; charset=utf-8");
    if (u.pathname === "/pulo")
      return r.end(`<title>indo</title><script>location.replace("/?limpo")</script>`);
    if (u.pathname === "/login")
      return r.end(
        `<title>Entrar</title><label>Senha <input type=password></label><script>setTimeout(()=>location.href="/?limpo",4000)</script>`,
      );
    if (u.pathname === "/verify/traffic")
      return r.end(
        "<title>Verificação</title><h1>Verificação de segurança</h1><p>Arraste a peça</p>",
      );
    const pagina = u.pathname === "/lento" ? "lento.html" : "painel.html";
    r.end(fs.readFileSync(path.join(aqui, "fixtures", pagina)));
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const servico = spawn(bsk, ["daemon", "start", "--foreground", "--port", String(PORTA)], {
    env,
    stdio: "ignore",
  });
  const rodar = (...a) =>
    spawnSync(bsk, [...a, "--json"], { env, encoding: "utf8", timeout: 60000 });
  for (let i = 0; i < 40 && rodar("status").status !== 0; i++) await espera(250);
  rodar("daemon", "trust-local", "on");
  const nav = spawn(
    navegador,
    [
      `--user-data-dir=${tmp}/perfil`,
      "--headless=new",
      "--no-first-run",
      "--window-size=1280,900",
      `--disable-extensions-except=${extensao}`,
      `--load-extension=${extensao}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let id;
  for (let i = 0; i < 60 && !id; i++) {
    await espera(250);
    try {
      id = JSON.parse(rodar("browsers").stdout)[0]?.instance_id;
    } catch {}
  }
  const descer = async () => {
    rodar("daemon", "stop");
    nav.kill();
    servico.kill();
    site.close();
    await espera(800);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  };
  if (!id) {
    const b = rodar("browsers");
    await descer();
    throw new Error(`extensão não conectou: ${b.stdout}${b.stderr}`);
  }
  return {
    env,
    bsk,
    navegador: id,
    perfilDoNavegador: path.join(tmp, "perfil"),
    salvos,
    url: `http://127.0.0.1:${site.address().port}/`,
    rodar,
    descer,
  };
}

/** Cliente MCP mínimo por stdio, que conta chamadas, tempo e letras devolvidas. */
export async function clienteMcp(comando, args, env) {
  const p = spawn(comando, args, { env, stdio: ["pipe", "pipe", "ignore"] });
  let buf = "",
    seq = 0;
  const abertas = new Map();
  p.stdout.setEncoding("utf8").on("data", (d) => {
    buf += d;
    for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i));
      abertas.get(m.id)?.(m);
      abertas.delete(m.id);
    }
  });
  const pedir = (method, params) =>
    new Promise((r) => {
      const id = ++seq;
      abertas.set(id, r);
      p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const ini = await pedir("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "bancada", version: "1" },
  });
  p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  const lista = (await pedir("tools/list", {})).result.tools;
  const conta = {
    chamadas: 0,
    erros: 0,
    letras: 0,
    ms: 0,
    manual: JSON.stringify(lista).length + (ini.result.instructions ?? "").length,
  };
  const chamar = async (name, a) => {
    const t = Date.now();
    const m = await pedir("tools/call", { name, arguments: a });
    const texto = m.error
      ? m.error.message
      : m.result.content.map((c) => c.text ?? `[${c.type}]`).join("\n");
    const erro = Boolean(m.error || m.result?.isError);
    conta.chamadas++;
    conta.ms += Date.now() - t;
    conta.letras += texto.length;
    if (erro) conta.erros++;
    return { erro, texto, dados: m.result?.structuredContent };
  };
  return { lista, conta, chamar, fechar: () => p.kill() };
}
