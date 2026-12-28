import { Chess } from "./chess.js";
import { arch } from "./arch.js?v=5";
import { createViz } from "./viz.js?v=5";
const $ = (id) => document.getElementById(id), num = (n) => n.toLocaleString("en-US");
const models = await (await fetch(new URL("models.json?v=5", import.meta.url))).json();
const byId = Object.fromEntries(models.map((m) => [m.id, m]));
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }, VS = "\uFE0E";
const pct = (x) => (100 * x).toFixed(1) + "%";

/* ---- models ---- */
const size = (m) => num(m.bytes) + " bytes", hasValue = (m) => !m.bits; // compressed files leave out the value head
for (const [el, start] of [[$("selW"), "me"], [$("selB"), models[0].id]]) {
  el.add(new Option("You", "me"));
  for (const m of models) el.add(new Option(`${m.name} (${size(m)})`, m.id));
  el.value = start;
}

const worker = new Worker(new URL("worker.js?v=5", import.meta.url), { type: "module" });
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
worker.onerror = () => { for (const f of waiting.values()) f({ error: "this browser does not support module workers" }); waiting.clear(); };
const ask = (model, fen, legal, opt) => new Promise((res) => { const id = ++seq; waiting.set(id, res); worker.postMessage({ id, model, fen, legal, ...opt }); });

/* ---- how the move was found ---- */
const viz = createViz($("how"), async (r) => (await ask(r.model, r.fen, r.moves.map((m) => m.uci), { trace: "full" })).trace);
let runs = []; // one per model move, so that taking a move back also takes its explanation back
const plies = () => game.history().length;
async function preview() { // nothing played yet: show how the opponent reads the position
  const id = turnId, m = byId[$("selB").value] || byId[$("selW").value];
  if (!m) return viz.hide();
  const fen = game.fen(), legal = game.moves({ verbose: true }).map((x) => x.lan), r = await ask(m, fen, legal, { trace: true });
  if (id !== turnId || r.error) return;
  viz.show({ model: m, fen, moves: r.moves, trace: r.trace, flipped: flipped(), note: `Before the first move: how the ${m.name} (${size(m)}) reads the starting position. This updates every time a model moves.` }, false);
}

/* ---- game ---- */
let game = new Chess(), sel = null, turnId = 0, thinking = false, paused = false, error = null, focusSq = null;
const player = () => (game.turn() === "w" ? $("selW") : $("selB")).value;
const human = () => player() === "me";
const auto = () => $("selW").value !== "me" && $("selB").value !== "me";
const flipped = () => $("selB").value === "me" && $("selW").value !== "me";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function over() {
  if (game.isCheckmate()) return "Checkmate. " + (game.turn() === "w" ? "Black" : "White") + " wins.";
  if (game.isStalemate()) return "Draw: stalemate.";
  if (game.isThreefoldRepetition()) return "Draw: threefold repetition.";
  if (game.isInsufficientMaterial()) return "Draw: insufficient material.";
  if (game.isDraw()) return "Draw: 50 moves without a capture or pawn move.";
  return null;
}
function status() {
  const side = game.turn() === "w" ? "White" : "Black";
  if (error) return "Error: " + error;
  const o = over();
  if (o) return o;
  if (paused && auto()) return "Paused.";
  if (thinking) return `${side} (model) to move…`;
  return (auto() ? `${side} to move` : "Your move") + (game.inCheck() ? ": check!" : ".");
}
function render() {
  const last = game.history({ verbose: true }).at(-1), flip = flipped(), board = $("board"), hadFocus = board.contains(document.activeElement);
  const targets = sel ? game.moves({ square: sel, verbose: true }).map((m) => m.to) : [];
  board.textContent = "";
  for (let i = 0; i < 64; i++) {
    const row = i >> 3, col = i & 7, r = flip ? row : 7 - row, f = flip ? 7 - col : col;
    const name = "abcdefgh"[f] + (r + 1), p = game.get(name), b = document.createElement("button");
    b.type = "button"; b.dataset.sq = name;
    b.className = "sq " + ((f + r) % 2 ? "l" : "d");
    if (last && (last.from === name || last.to === name)) b.classList.add("last");
    if (sel === name) b.classList.add("sel");
    if (targets.includes(name)) b.classList.add("t", ...(p ? ["occ"] : []));
    if (p?.type === "k" && p.color === game.turn() && game.inCheck()) b.classList.add("chk");
    b.setAttribute("aria-label", name + (p ? `, ${p.color === "w" ? "white" : "black"} ${{ k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" }[p.type]}` : ""));
    if (p) { const s = document.createElement("span"); s.className = "pc " + p.color; s.textContent = GLYPH[p.type] + VS; b.append(s); }
    if (row === 7) b.insertAdjacentHTML("beforeend", `<span class="co f">${"abcdefgh"[f]}</span>`);
    if (col === 0) b.insertAdjacentHTML("beforeend", `<span class="co r">${r + 1}</span>`);
    board.append(b);
  }
  if (hadFocus && focusSq) board.querySelector(`[data-sq=${focusSq}]`)?.focus();
  $("status").textContent = status();
  const h = game.history();
  $("moves").textContent = h.map((s, i) => (i % 2 ? "" : i / 2 + 1 + ". ") + s).join(" ") || "No moves yet.";
  $("moves").scrollTop = 1e6;
  $("undoBtn").disabled = !h.length;
  $("undoBtn").hidden = auto(); $("pauseBtn").hidden = !auto();
  $("pauseBtn").textContent = paused ? "Resume" : "Pause";
  const cur = new Set([$("selW").value, $("selB").value]);
  document.querySelectorAll("[data-model]").forEach((e) => e.classList.toggle("cur", cur.has(e.dataset.model)));
}
function showThought(r, fen) {
  const white = fen.split(" ")[1] === "w" ? r.win : 1 - r.win;
  $("wpBox").hidden = r.win === null;
  if (r.win !== null) { $("wpText").textContent = Math.round(100 * white) + "%"; $("wp").style.width = 100 * white + "%"; }
  $("candHead").textContent = `Moves the model considered (${ms(r.ms)})`;
  const c = new Chess(fen);
  $("cand").replaceChildren(...r.moves.slice(0, 5).map((m) => {
    const li = document.createElement("li"), san = c.move(m.uci).san; c.undo();
    li.innerHTML = `<span>${san}</span><i style="width:${100 * m.p}%"></i><span>${pct(m.p)}</span>`;
    return li;
  }));
}
const values = (id) => id !== "me" && hasValue(byId[id]); // which models estimate who is winning
function clearThought() { $("wpBox").hidden = !values($("selW").value) && !values($("selB").value); $("wpText").textContent = "—"; $("wp").style.width = "50%"; $("cand").textContent = ""; $("candHead").textContent = "Moves the model considered"; }

async function step() {
  const id = ++turnId;
  thinking = false; error = null;
  if (over() || human() || (paused && auto())) return render();
  thinking = true; render();
  const fen = game.fen(), legal = game.moves({ verbose: true }).map((m) => m.lan), mover = player();
  const [r] = await Promise.all([ask(byId[mover], fen, legal, { trace: true }), sleep(auto() ? 600 : 300)]);
  if (id !== turnId) return; // a new game or a take-back happened meanwhile
  thinking = false;
  if (r.error) { error = r.error; return render(); }
  showThought(r, fen);
  game.move(r.moves[0].uci);
  runs.push({ ply: plies(), model: byId[mover], fen, moves: r.moves, trace: r.trace, flipped: flipped() });
  viz.show(runs.at(-1), !auto());
  step();
}
function play(mv) { sel = null; $("promo").hidden = true; game.move(mv); step(); }
$("board").addEventListener("click", (e) => {
  const b = e.target.closest(".sq");
  if (!b || thinking || !human() || over()) return;
  const name = focusSq = b.dataset.sq, p = game.get(name);
  $("promo").hidden = true;
  const mv = sel && game.moves({ square: sel, verbose: true }).filter((m) => m.to === name);
  if (mv?.length === 1) return play({ from: sel, to: name });
  if (mv?.length) {
    const from = sel;
    $("promo").replaceChildren(...["q", "r", "b", "n"].map((t) => {
      const x = document.createElement("button");
      x.className = "tbtn"; x.type = "button"; x.textContent = GLYPH[t] + VS;
      x.setAttribute("aria-label", { q: "queen", r: "rook", b: "bishop", n: "knight" }[t]);
      x.onclick = () => play({ from, to: name, promotion: t });
      return x;
    }));
    $("promo").hidden = false; $("promo").firstChild.focus();
    return;
  }
  sel = p?.color === game.turn() && name !== sel ? name : null;
  render();
});
function newGame() { game = new Chess(); sel = null; paused = false; $("promo").hidden = true; clearThought(); runs = []; step(); details(); if (human()) preview(); }
$("newBtn").onclick = newGame;
$("swapBtn").onclick = () => { [$("selW").value, $("selB").value] = [$("selB").value, $("selW").value]; newGame(); };
$("pauseBtn").onclick = () => { paused = !paused; step(); };
$("undoBtn").onclick = () => {
  sel = null; $("promo").hidden = true;
  game.undo();
  while (!human() && game.history().length) game.undo();
  clearThought(); step();
  runs = runs.filter((r) => r.ply <= plies());
  if (runs.length) viz.show(runs.at(-1), false); else if (human()) preview();
};
$("selW").onchange = $("selB").onchange = newGame;
function choose(id) {
  const el = flipped() ? $("selW") : $("selB");
  if (auto()) $("selW").value = "me";
  el.value = id; newGame();
  $("play").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
}

/* ---- model details ---- */
const ms = (t) => (t < 1 ? "under 1 ms" : t < 10 ? t.toFixed(1) + " ms" : Math.round(t) + " ms");
const trainSecs = (m) => m.seconds + (m.ftSeconds || 0);
function dur(s) {
  const t = Math.round(s / 60);
  return t < 60 ? `${t} min` : `${Math.floor(t / 60)} h ${t % 60} min`;
}
const big = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " million" : num(n));
let shown = null, built = null;
function details(pick) {
  const now = [$("selB").value, $("selW").value].filter((x) => x !== "me");
  shown = pick || (now.includes(shown) ? shown : now[0]) || shown || models[0].id;
  if (shown === built) return;
  built = shown;
  const m = byId[shown], c = m.config, a = arch(c, hasValue(m)), many = a.passes > 1;
  const fact = (k, v, s = "", id = "") => `<div><dt>${k}</dt><dd${id && ` id="${id}"`}>${v}${s && `<small>${s}</small>`}</dd></div>`;
  const maxPart = Math.max(...a.parts.map((p) => p[1]));
  const deck = Array.from({ length: a.passes - 1 }, (_, i) => `${4 * (i + 1)}px ${-4 * (i + 1)}px 0 -1px var(--s2),${4 * (i + 1)}px ${-4 * (i + 1)}px 0 0 var(--t3)`).join();
  const vec = `<div class="vec" aria-hidden="true">${`<span>${"<i></i>".repeat(a.dh)}</span>`.repeat(a.h)}</div>`;
  $("details").innerHTML = `
  <div class="dhead"><div><h2>${m.name} <small>${size(m)}</small></h2><span class="small">${num(m.params)} parameters · <code>${m.id}</code></span></div>
    <div class="seg" role="group" aria-label="Model to show">${models.map((x) => `<button class="tbtn" type="button" data-show="${x.id}" aria-pressed="${x.id === shown}">${x.name} <small>${size(x)}</small></button>`).join("")}</div></div>
  <dl class="facts">
    ${fact("File size", num(m.bytes) + " bytes", m.storage)}
    ${fact("Time per move", "measuring…", "", "dMs")}
    ${fact("Training time", dur(trainSecs(m)), m.ftSeconds ? `${dur(m.seconds)}, then ${dur(m.ftSeconds)} of fine-tuning at ${m.bits} bits` : `${num(m.rate)} positions per second`)}
    ${fact("Training positions", big(m.positions + (m.ftPositions || 0)), m.ftPositions ? "from Lichess, with a larger model as teacher" : "Stockfish-evaluated, from Lichess")}
    ${fact("Elo", `${m.elo} ± ${m.err}`, `${num(m.games)} games; Stockfish's scale, not a human rating`)}
    ${fact("Puzzles solved", pct(m.puzzles), "of 10,000")}
    ${fact("Finds Stockfish's best move", pct(m.acc), "on positions not used in training")}
    ${fact("Move prediction loss", m.loss.toFixed(3), "lower is better")}
    ${fact("Total parameters", num(a.total), a.total > m.params ? `${num(m.params)} choose the move, ${num(a.total - m.params)} estimate who is winning` : "all of them choose the move")}
    ${fact("Work per move", big(a.macs), "multiply-adds")}
  </dl>
  <h3>What the network looks like</h3>
  <p>The board goes in on the left and passes through ${a.loops > 1 ? `the same ${a.L} transformer layers ${a.loops} times, ${a.passes} passes in all. Reusing layers gives more thinking for the same number of parameters` : `${a.L} transformer layers`}.</p>
  <div class="net">
    <div class="node"><b>Board</b><div class="mini" aria-hidden="true">${Array.from({ length: 64 }, (_, i) => `<i${((i >> 3) + i) % 2 ? ' class="k"' : ""}></i>`).join("")}</div>64 squares, one token each</div><span class="arr" aria-hidden="true"></span>
    <div class="node"><b>Embedding</b>Each square becomes ${a.d} numbers${vec}piece + square + castling rights + en passant</div><span class="arr" aria-hidden="true"></span>
    <div class="node blk" style="box-shadow:${deck || "none"};margin:${4 * (a.passes - 1)}px ${4 * (a.passes - 1)}px 0 0"><b>Transformer layer${many ? ` × ${a.L}` : ""}${a.loops > 1 ? `, repeated ${a.loops} times` : ""}</b>
      <div class="inner"><div><b>Attention, ${a.h} heads</b>Squares exchange information. Each head works with ${a.dh} of the ${a.d} numbers.${vec}</div>
      ${c.gab ? `<div><b>Geometric attention bias</b>Mixes ${c.gab_templates} learned patterns, depending on the position, to steer attention. A pattern only knows the distance and direction between two squares.</div>` : ""}
      <div><b>Feed-forward (SwiGLU)</b>Each square on its own: ${a.d} → ${a.hid} → ${a.d}</div></div></div><span class="arr" aria-hidden="true"></span>
    <div class="heads"><div class="node"><b>Move head</b>64 × 64 = 4,096 scores, one per from–to pair, compared through ${c.policy_dim} numbers per square</div>
      ${a.total > m.params ? `<div class="node"><b>Value head</b>One number: the chance of winning. It doesn't affect the move.</div>` : ""}</div>
  </div>
  <div class="two"><div><h3>Where the parameters are</h3><div class="bars">${a.parts.map(([k, v]) => `<span>${k}</span><i style="width:${(100 * v) / maxPart}%"></i><span>${num(v)}</span>`).join("")}</div></div>
  <div><h3>Puzzles solved, by puzzle rating</h3><div class="bars">${m.bands.map(([k, v]) => `<span>${k}</span><i style="width:${100 * v}%"></i><span>${pct(v)}</span>`).join("")}</div></div></div>`;
  $("details").querySelectorAll("[data-show]").forEach((x) => (x.onclick = () => { details(x.dataset.show); $("details").querySelector("[aria-pressed=true]")?.focus(); }));
  measure(m);
}
async function measure(m) {
  const g = game.isGameOver() ? new Chess() : game, fen = g.fen(), legal = g.moves({ verbose: true }).map((x) => x.lan), key = built;
  const r = await ask(m, fen, legal, { bench: true });
  if (key !== built) return;
  if (r.error) { $("dMs").textContent = "unavailable"; return; }
  $("dMs").innerHTML = `${ms(r.ms)}<small>measured just now on your device</small>`;
}

/* ---- the models ---- */
for (const m of models) {
  const tr = document.createElement("tr"); tr.dataset.model = m.id;
  tr.innerHTML = `<td><b>${m.name}</b> <small>${size(m)}</small></td><td class="n">${num(m.params)}</td><td class="n">${m.elo} <small>± ${m.err}</small></td><td class="n">${pct(m.puzzles)}</td>
    <td class="n">${dur(trainSecs(m))}</td><td class="n"><a href="/assets/sah/modeli/${m.file}" download>Download</a></td><td><button class="tbtn" type="button">Play</button></td>`;
  tr.querySelector("button").setAttribute("aria-label", "Play against the " + m.name);
  tr.querySelector("button").onclick = () => choose(m.id);
  $("tbl").tBodies[0].append(tr);
}

/* ---- theme ---- */
const mq = matchMedia("(prefers-color-scheme: dark)"), root = document.documentElement;
const dark = () => (root.dataset.theme ? root.dataset.theme === "dark" : mq.matches);
const syncTheme = () => ($("themeBtn").textContent = dark() ? "Light theme" : "Dark theme");
$("themeBtn").onclick = () => { root.dataset.theme = dark() ? "light" : "dark"; syncTheme(); };
mq.addEventListener("change", syncTheme); syncTheme();
newGame();
