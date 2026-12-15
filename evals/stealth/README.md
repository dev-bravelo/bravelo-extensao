# Bancada antirrobô (Navegador Real)

Mede o que um antirrobô vê da automação, sem tocar em site real nem no navegador do usuário.

- `launch.mjs`: único jeito de abrir o navegador de teste. Recusa Chrome/Edge de marca e sempre usa perfil temporário.
  Navegador: `NR_TEST_CHROMIUM` (padrão: Chromium do Playwright). Use o Chrome for Testing da mesma versão principal do
  Chrome do usuário: `npx @puppeteer/browsers install chrome@<versão> --path %LOCALAPPDATA%\navegador-real\cft`.
- `bench-daemon.mjs`: daemon `bsk` isolado (`BSK_HOME` temporário, porta 52899, `trust-local on`). Não encosta no daemon
  do usuário (porta 52800).
- `fixtures/recorder.html`: gravador de eventos (isTrusted, tempos, coordenadas, deslocamento, coalescidos, foco,
  visibilidade, rAF, temporizadores, duas abas da mesma origem).
- `run-bench.mjs <nome> <pasta-da-extensao>`: sobe tudo, roda abrir → clicar → preencher → rolar pelo `bsk` e grava
  `results/<nome>.json` (ignorado pelo git).
- `analyze.mjs <resultado.json>`: resume os sinais.

A extensão de bancada é compilada apontando para a porta 52899:
`BSK_DAEMON_WS_URL=ws://127.0.0.1:52899 pnpm --filter @browser-skill/extension build`, e a saída copiada para fora do
repositório (`%LOCALAPPDATA%\navegador-real\bench-ext\<nome>`).

Baseline 0.6.0 (CfT 158, 05/12/2026): 1 `mousemove` por clique com deslocamento zero, clique de 2 ms, `fill` sem eventos
de tecla e com um `input` `isTrusted=false`, roda em um único evento de 400 px.
