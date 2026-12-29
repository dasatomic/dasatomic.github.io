import { Pawn, think } from "./engine.js?v=7";
const models = new Map();
function load(m) {
  if (!models.has(m.file)) {
    const p = fetch(new URL("modeli/" + m.file, import.meta.url))
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      .then((b) => new Pawn(b, m.config));
    p.catch(() => models.delete(m.file));
    models.set(m.file, p);
  }
  return models.get(m.file);
}
const timed = (net, fen, legal) => { const t = performance.now(), r = think(net, fen, legal); return [r, performance.now() - t]; };
onmessage = async ({ data: { id, model, fen, legal, bench, trace } }) => {
  try {
    const net = await load(model);
    let [r, ms] = timed(net, fen, legal);
    if (bench) { // median of up to 15 runs or about 400 ms, after the warm-up run above
      const all = [], end = performance.now() + 400;
      while (all.length < 3 || (all.length < 15 && performance.now() < end)) all.push(timed(net, fen, legal)[1]);
      ms = all.sort((a, b) => a - b)[all.length >> 1];
    }
    postMessage({ id, moves: r.moves, win: r.win, ms, trace: trace && think(net, fen, legal, trace).trace });
  } catch (e) { postMessage({ id, error: String(e.message || e) }); }
};
