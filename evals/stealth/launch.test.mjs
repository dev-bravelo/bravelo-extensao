// Garante que o launcher da bancada nunca abre um navegador de marca nem aceita perfil explícito.
// Uso: node --test evals/stealth/launch.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, testBrowserPath } from "./launch.mjs";

const withEnv = (value, fn) => {
  const old = process.env.NR_TEST_CHROMIUM;
  process.env.NR_TEST_CHROMIUM = value;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env.NR_TEST_CHROMIUM;
    else process.env.NR_TEST_CHROMIUM = old;
  }
};

for (const brand of [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Google\\Chrome Beta\\Application\\chrome.exe",
  "C:\\Users\\x\\AppData\\Local\\Google\\Chrome SxS\\Application\\chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge Dev\\Application\\msedge.exe",
]) {
  test(`recusa navegador de marca: ${brand}`, () => {
    withEnv(brand, () => assert.throws(() => testBrowserPath(), /navegador de marca/));
  });
}

test("aceita caminho de Chrome for Testing (desde que exista)", () => {
  withEnv("C:\\nao-existe\\navegador-real\\cft\\chrome\\win64-158\\chrome-win64\\chrome.exe", () =>
    assert.throws(() => testBrowserPath(), /não encontrado/),
  );
});

test("recusa perfil explícito", () => {
  assert.throws(() => launch({ args: ["--user-data-dir=C:\\perfil"] }), /perfil explícito/);
  assert.throws(() => launch({ args: ["--profile-directory=Default"] }), /perfil explícito/);
});
