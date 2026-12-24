// Plays the game off the main thread: the network picks every move, the page only draws.
import { Net, Snake, probs } from "./net.js?v=1";
let mod = null, net = null, game = null, on = false, gap = 50, run = 0, acc = { t: 0, n: 0 };
const cache = new Map();
async function engine() {
  for (const f of ["engine-fma.wasm", "engine.wasm"]) { // the first is faster, but not every browser has it
    try { const r = await fetch(new URL(f + "?v=1", import.meta.url)); if (r.ok) return await WebAssembly.compile(await r.arrayBuffer()); } catch { /* try the next one */ }
  }
  throw new Error("this browser cannot run the network (it needs WebAssembly SIMD)");
}
function send(p) {
  const g = game;
  postMessage({ type: "state", run, s: g.s, body: g.body.slice(), head: g.y * g.s + g.x, dir: g.dir, apple: g.apple, length: g.length, moves: g.moves, hunger: g.hunger, end: g.end, p, ms: acc.n ? acc.t / acc.n : null });
}
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
async function loop(id) {
  let next = performance.now(), shown = 0;
  while (on && id === run && !game.end) {
    const t0 = performance.now(), z = net.run(game), t1 = performance.now();
    acc.t = acc.t * 0.95 + t1 - t0; acc.n = acc.n * 0.95 + 1;
    game.step(z.indexOf(Math.max(...z)));
    if (t1 - shown > 15 || game.end) { send(probs(z)); shown = t1; }
    next = Math.max(next + gap, t1);
    const wait = next - performance.now();
    if (wait > 1) await new Promise((r) => setTimeout(r, wait)); else await yieldNow();
  }
}
onmessage = async ({ data: d }) => {
  try {
    if (d.type === "gap") gap = d.gap;
    if (d.type === "pause") on = false;
    if (d.type === "play" && game && !game.end && !on) { on = true; loop(run); }
    if (d.type === "new") {
      const id = (run = d.run); on = false;
      mod ??= await engine();
      if (!cache.has(d.model)) {
        const r = await fetch(new URL(`models/${d.model}.f16?v=1`, import.meta.url));
        if (!r.ok) throw new Error("the model could not be downloaded");
        cache.set(d.model, await Net.load(await r.arrayBuffer(), mod));
      }
      if (id !== run) return; // another game was started meanwhile
      net = cache.get(d.model); game = new Snake(d.size); acc = { t: 0, n: 0 };
      send(null);
      if (d.go) { on = true; loop(id); }
    }
  } catch (e) { mod = null; postMessage({ type: "error", run, text: e.message }); }
};
