// Skill dos agentes (integracoes/skill): a fonte única é esta pasta do repositório. Este script liga a pasta de skills
// de cada agente a ela (atalho de pasta, não cópia) e leva e traz as mudanças pelo Git. Windows, macOS e Linux.
// Uso: node scripts/nr-skill.mjs <comando>
//   estado                     ramo, mudanças locais da skill, o que falta enviar e receber, ligações desta máquina
//   receber                    traz a versão do remoto (só avança; em conflito desfaz e avisa)
//   enviar "<o que mudou>"     confere a skill, faz o commit só de integracoes/skill e envia para a main
//   ligar --claude-code | --codex | --cursor | --pasta <pasta de skills> [--substituir]
//                              cria <pasta de skills>/browser-skill apontando para integracoes/skill; uma pasta que já
//                              exista lá vai para <pasta de skills>/../skills-backup (com --substituir se for diferente)
// Última linha: PASS ... ou FAIL ...
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REL = "integracoes/skill";
const skill = path.join(root, "integracoes", "skill");
const NOME = "browser-skill";
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const AGENTES = {
  "claude-code": [".claude", "skills"],
  codex: [".agents", "skills"],
  cursor: [".cursor", "skills"],
};
const SOBRAS = new Set([".bsk.lock", ".DS_Store", "Thumbs.db"]);

function pass(msg) {
  console.log(`PASS ${msg}`);
  process.exit(0);
}
function fail(msg) {
  console.log(`FAIL ${msg}`);
  process.exit(1);
}
function git(...args) {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}
function ramo() {
  return git("rev-parse", "--abbrev-ref", "HEAD").out;
}
function exigirMain() {
  const atual = ramo();
  if (atual !== "main") {
    fail(
      `o repositório está no ramo "${atual}": a skill é recebida e enviada pela main (as pastas dos agentes apontam para este clone)`,
    );
  }
}
function buscar() {
  return git("fetch", "--quiet", "origin", "main").ok;
}
// [commits só daqui, commits só do remoto]
function distancia() {
  const r = git("rev-list", "--left-right", "--count", "HEAD...origin/main");
  if (!r.ok) return [0, 0];
  const [aqui, la] = r.out.split(/\s+/).map(Number);
  return [aqui || 0, la || 0];
}
// Junção pela metade deixaria marcas de conflito dentro da skill que os agentes estão lendo: desfaz.
function desfazerJuncao() {
  if (git("rev-parse", "-q", "--verify", "MERGE_HEAD").ok) git("merge", "--abort");
}
// Commits daqui, ainda não enviados, que mexem fora da skill: são de outro trabalho, e quem envia é quem fez.
function commitsDeFora() {
  const r = git(
    "log",
    "origin/main..HEAD",
    "--no-merges",
    "--format=%h",
    "--",
    ".",
    `:(exclude)${REL}`,
  );
  return r.ok && r.out ? r.out.split("\n") : [];
}
function mudancasLocais() {
  const r = git("status", "--porcelain", "--", REL);
  return r.out ? r.out.split("\n") : [];
}
function arquivos(base) {
  const lista = [];
  const andar = (dir) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SOBRAS.has(item.name)) continue;
      const caminho = path.join(dir, item.name);
      if (item.isDirectory()) andar(caminho);
      else lista.push(path.relative(base, caminho).split(path.sep).join("/"));
    }
  };
  andar(base);
  return lista.sort();
}

// O que quebra a skill em outra máquina: fim de linha do Windows em script de shell, .ps1 sem a marca UTF-8 (o
// PowerShell 5.1 lê os acentos errado), registro de perfis fora do formato.
function conferir() {
  const erros = [];
  const principal = path.join(skill, "SKILL.md");
  if (!fs.existsSync(principal)) return [`${REL}/SKILL.md não existe`];
  if (!/^---\r?\n[\s\S]*?^name: browser-skill\s*$/m.test(fs.readFileSync(principal, "utf8"))) {
    erros.push("SKILL.md sem `name: browser-skill` no cabeçalho");
  }
  for (const rel of arquivos(skill)) {
    if (!/\.(sh|ps1|py|md|tsv|js|mjs)$/.test(rel)) continue;
    const bytes = fs.readFileSync(path.join(skill, rel));
    if (bytes.includes(0x0d))
      erros.push(`${rel}: fim de linha do Windows (CRLF); a skill usa LF em tudo`);
    const temBom = bytes.subarray(0, 3).equals(BOM);
    if (rel.endsWith(".ps1") && !temBom) erros.push(`${rel}: falta a marca UTF-8 (BOM) do início`);
    if (/\.(sh|py)$/.test(rel) && temBom) erros.push(`${rel}: não pode ter a marca UTF-8 (BOM)`);
  }
  const registro = path.join(skill, "perfis.tsv");
  if (fs.existsSync(registro)) {
    const vistos = new Set();
    fs.readFileSync(registro, "utf8")
      .split("\n")
      .forEach((linha, i) => {
        if (!linha.trim() || linha.startsWith("#")) return;
        const col = linha.split("\t").map((c) => c.trim());
        const onde = `perfis.tsv linha ${i + 1}`;
        if (col.length < 4 || !col[0] || !col[1]) {
          erros.push(
            `${onde}: faltam colunas (apelido, perfil no Chrome, sistema, harness, observação)`,
          );
          return;
        }
        if (!["macos", "windows", "linux"].includes(col[2].toLowerCase())) {
          erros.push(`${onde}: sistema "${col[2]}" (use macos, windows ou linux)`);
        }
        const chave = `${col[0].toLowerCase()}\t${col[2].toLowerCase()}`;
        if (vistos.has(chave))
          erros.push(`${onde}: apelido "${col[0]}" repetido em ${col[2]}; junte as duas linhas`);
        vistos.add(chave);
      });
  }
  return erros;
}

// No Windows o mesmo caminho pode voltar com a letra da unidade ou a caixa diferentes.
function mesmoCaminho(a, b) {
  if (!a || !b) return false;
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function alvoDe(caminho) {
  try {
    return fs.lstatSync(caminho).isSymbolicLink() ? fs.realpathSync(caminho) : null;
  } catch {
    return null;
  }
}
function ligacoes() {
  const real = fs.realpathSync(skill);
  return Object.entries(AGENTES).map(([id, partes]) => {
    const destino = path.join(os.homedir(), ...partes, NOME);
    if (!fs.existsSync(destino)) return `${id}=sem skill`;
    const alvo = alvoDe(destino);
    if (mesmoCaminho(alvo, real)) return `${id}=ligada`;
    return alvo ? `${id}=ligada a outra pasta (${alvo})` : `${id}=cópia solta (${destino})`;
  });
}

function estado() {
  const rede = buscar();
  const [aEnviar, aReceber] = distancia();
  const locais = mudancasLocais();
  const erros = conferir();
  for (const l of locais) console.log(`mudança local: ${l}`);
  for (const e of erros) console.log(`conferência: ${e}`);
  for (const l of ligacoes()) console.log(`agente: ${l}`);
  if (!rede)
    console.log(
      "aviso: não consegui consultar o remoto; os números abaixo são os da última consulta",
    );
  const resumo = `ramo=${ramo()} mudancas_locais=${locais.length} commits_a_enviar=${aEnviar} commits_a_receber=${aReceber}`;
  if (erros.length) fail(`${resumo}; a conferência achou ${erros.length} problema(s), acima`);
  pass(resumo);
}

function receber() {
  exigirMain();
  if (!buscar()) fail("não consegui consultar o remoto (rede ou acesso ao GitHub)");
  const [aEnviar, aReceber] = distancia();
  if (aReceber === 0) pass("a skill já está na versão do remoto");
  const r =
    aEnviar === 0
      ? git("merge", "--ff-only", "origin/main")
      : git("merge", "--no-edit", "origin/main");
  if (!r.ok) {
    desfazerJuncao();
    fail(
      `não trouxe a versão do remoto: há mudança local nos mesmos arquivos. Envie a sua primeiro (enviar "<o que mudou>") ou resolva à mão no repositório. Nada foi alterado. Detalhe: ${(r.err || r.out).split("\n").slice(0, 3).join(" | ")}`,
    );
  }
  pass(
    `recebi ${aReceber} commit(s) do remoto; a skill está em ${git("rev-parse", "--short=8", "HEAD").out}`,
  );
}

function enviar(mensagem) {
  if (!mensagem) fail('uso: node scripts/nr-skill.mjs enviar "<o que mudou>"');
  exigirMain();
  const erros = conferir();
  if (erros.length) {
    for (const e of erros) console.log(`conferência: ${e}`);
    fail(
      `a skill não passou na conferência (${erros.length} problema(s), acima); nada foi enviado`,
    );
  }
  if (!buscar())
    fail("não consegui consultar o remoto (rede ou acesso ao GitHub); nada foi enviado");
  const deFora = commitsDeFora();
  if (deFora.length) {
    fail(
      `há ${deFora.length} commit(s) locais de outro trabalho ainda não enviados (${deFora.slice(0, 5).join(", ")}): o enviar da skill não os envia no lugar de quem fez. Envie-os primeiro (git push) e rode de novo; nada foi alterado`,
    );
  }
  git("add", "-A", "--", REL);
  if (!git("diff", "--cached", "--quiet", "--", REL).ok) {
    // Com o caminho no fim, o commit leva só a skill, mesmo que haja outra coisa preparada no repositório.
    const c = git("commit", "-m", mensagem, "--", REL);
    if (!c.ok) fail(`o commit falhou: ${(c.err || c.out).split("\n")[0]}`);
  }
  if (!buscar())
    fail(
      "commit feito aqui, mas não consegui consultar o remoto; rode enviar de novo quando houver rede",
    );
  const [aEnviar, aReceber] = distancia();
  if (aEnviar === 0) pass("nada a enviar: a skill daqui já está no remoto");
  if (aReceber > 0) {
    const m = git("merge", "--no-edit", "origin/main");
    if (!m.ok) {
      desfazerJuncao();
      fail(
        `commit feito aqui, mas o remoto mudou os mesmos trechos: junte à mão no repositório (git merge origin/main) e rode enviar de novo. Nada se perdeu. Detalhe: ${(m.err || m.out).split("\n").slice(0, 3).join(" | ")}`,
      );
    }
  }
  const p = git("push", "origin", "HEAD:main");
  if (!p.ok)
    fail(`commit feito aqui, mas o envio falhou: ${(p.err || p.out).split("\n").slice(-1)[0]}`);
  pass(`skill enviada: main em ${git("rev-parse", "--short=8", "HEAD").out}`);
}

function ligar(args) {
  const substituir = args.includes("--substituir");
  const pastas = Object.entries(AGENTES)
    .filter(([id]) => args.includes(`--${id}`))
    .map(([, partes]) => path.join(os.homedir(), ...partes));
  const i = args.indexOf("--pasta");
  if (i >= 0 && args[i + 1]) pastas.push(path.resolve(args[i + 1]));
  if (pastas.length === 0) {
    fail(
      "uso: node scripts/nr-skill.mjs ligar --claude-code | --codex | --cursor | --pasta <pasta de skills> [--substituir]",
    );
  }
  if (!fs.existsSync(path.join(skill, "SKILL.md"))) fail(`${REL}/SKILL.md não existe neste clone`);
  const real = fs.realpathSync(skill);
  const feitas = [];
  for (const pasta of pastas) {
    const destino = path.join(pasta, NOME);
    let existe = null;
    try {
      existe = fs.lstatSync(destino);
    } catch {}
    if (existe?.isSymbolicLink()) {
      if (mesmoCaminho(alvoDe(destino), real)) {
        feitas.push(`${destino} (já estava ligada)`);
        continue;
      }
      if (!substituir)
        fail(
          `${destino} é um atalho para outra pasta (${alvoDe(destino) ?? "quebrado"}); rode com --substituir para trocar`,
        );
      fs.unlinkSync(destino);
    } else if (existe) {
      const aqui = arquivos(skill);
      const la = arquivos(destino);
      const diferentes = [...new Set([...aqui, ...la])].filter((rel) => {
        const a = path.join(skill, rel);
        const b = path.join(destino, rel);
        return (
          !fs.existsSync(a) || !fs.existsSync(b) || !fs.readFileSync(a).equals(fs.readFileSync(b))
        );
      });
      if (diferentes.length && !substituir) {
        fail(
          `${destino} é uma cópia diferente do repositório em ${diferentes.length} arquivo(s) (${diferentes.slice(0, 8).join(", ")}${diferentes.length > 8 ? ", ..." : ""}). Leve o que for dela para ${REL} e envie, ou rode com --substituir (a cópia vai para skills-backup, nada é apagado)`,
        );
      }
      const d = new Date();
      const dois = (n) => String(n).padStart(2, "0");
      const carimbo = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}${dois(d.getSeconds())}`;
      const guarda = path.join(path.dirname(pasta), "skills-backup", `${NOME}-${carimbo}`);
      fs.mkdirSync(path.dirname(guarda), { recursive: true });
      fs.renameSync(destino, guarda);
      console.log(`cópia antiga guardada em ${guarda}`);
    }
    fs.mkdirSync(pasta, { recursive: true });
    // No Windows, junção: liga pastas sem exigir administrador nem o modo de desenvolvedor.
    fs.symlinkSync(skill, destino, process.platform === "win32" ? "junction" : "dir");
    feitas.push(destino);
  }
  pass(`ligada a ${skill}: ${feitas.join("; ")}`);
}

const [comando, ...resto] = process.argv.slice(2);
if (comando === "estado") estado();
else if (comando === "receber") receber();
else if (comando === "enviar") enviar(resto.join(" ").trim());
else if (comando === "ligar") ligar(resto);
else
  fail(
    'uso: node scripts/nr-skill.mjs estado | receber | enviar "<o que mudou>" | ligar --claude-code|--codex|--cursor|--pasta <dir>',
  );
