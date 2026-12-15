// Resume uma rodada do spike: o que um antirrobô veria. Uso: node analisar.mjs <arquivo.json>
import fs from "node:fs";

const r = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const L = r.pageLog;
const ev = (t) => L.filter((e) => e.type === t);
const hb = ev("heartbeat");
const pct = (arr, f) => (arr.length ? Math.round((100 * arr.filter(f).length) / arr.length) : 0);
const moves = ev("mousemove");
const downs = ev("mousedown"),
  ups = ev("mouseup");
const press = downs.map((d, i) => (ups[i] ? ups[i].t - d.t : null));
const keys = ev("keydown"),
  keyups = ev("keyup");
const inputs = ev("input");
const raf = hb.length > 1 ? (hb.at(-1).raf - hb[0].raf) / ((hb.at(-1).t - hb[0].t) / 1000) : 0;
const firstMoveIdx = (i) => {
  const d = downs[i];
  return moves.filter((m) => m.t <= d.t && m.t > (downs[i - 1]?.t ?? 0));
};

console.log(
  JSON.stringify(
    {
      cfg: r.cfg,
      fim: r.done,
      heartbeat: (() => {
        const est = hb.slice(Math.min(6, Math.floor(hb.length / 3))); // ignora os primeiros ~3 s (antes do estado estável)
        const rafE =
          est.length > 1 ? (est.at(-1).raf - est[0].raf) / ((est.at(-1).t - est[0].t) / 1000) : 0;
        const dts = est.map((e) => e.dt).filter(Number.isFinite);
        return {
          amostras: hb.length,
          visivel_pct: pct(est, (e) => e.vis === "visible"),
          foco_pct: pct(est, (e) => e.foco),
          outer_estavel: [...new Set(est.map((e) => `${e.ow}x${e.oh}`))],
          raf_por_s: Math.round(rafE),
          intervalo_500ms: dts.length
            ? {
                min: Math.min(...dts),
                max: Math.max(...dts),
                media: Math.round(dts.reduce((a, b) => a + b, 0) / dts.length),
              }
            : null,
        };
      })(),
      visibilitychange: ev("visibilitychange").map((e) => e.vis),
      mouse: {
        mousemove_total: moves.length,
        por_clique: downs.map((_, i) => firstMoveIdx(i).length),
        movimento_zero_pct: pct(moves, (e) => !e.mx && !e.my),
        screen_igual_client_pct: pct(moves, (e) => e.sx === e.cx && e.sy === e.cy),
        clique_ms: press,
      },
      teclado: {
        keydown: keys.length,
        keyup: keyups.length,
        keypress: ev("keypress").length,
        input: inputs.length,
        input_nao_confiavel: inputs.filter((e) => !e.trusted).length,
      },
      rolagem: { wheel: ev("wheel").length, scroll: ev("scroll").length },
      armadilhas_mundo_principal: (() => {
        const h = L.filter((e) => e.type === "hook");
        return {
          total: h.length,
          por_metodo: Object.fromEntries(
            [...new Set(h.map((e) => e.name))].map((n) => [
              n,
              h.filter((e) => e.name === n).length,
            ]),
          ),
        };
      })(),
      nao_confiaveis: L.filter((e) => e.type !== "heartbeat" && e.trusted === false).map(
        (e) => e.type,
      ),
      extLog: r.extLog.map((e) => e.msg),
      botDetector: r.botDetector
        ? r.botDetector
            .split("\n")
            .filter((l) => /^[🟢🔴⚪️🟡]/u.test(l.trim()))
            .map((l) => l.trim())
        : null,
    },
    null,
    1,
  ),
);
