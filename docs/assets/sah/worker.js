import { Pawn, think } from "./engine.js";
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
onmessage = async ({ data: { id, model, fen, legal } }) => {
  try {
    const net = await load(model), t = performance.now(), r = think(net, fen, legal);
    postMessage({ id, moves: r.moves, win: r.win, ms: performance.now() - t });
  } catch (e) { postMessage({ id, error: String(e.message || e) }); }
};
