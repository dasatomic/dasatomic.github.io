import { Chess } from "./chess.js";
import { createViz } from "./viz.js?v=10";
const $ = (id) => document.getElementById(id), num = (n) => n.toLocaleString("en-US");
const models = await (await fetch(new URL("models.json?v=10", import.meta.url))).json();
const byId = Object.fromEntries(models.map((m) => [m.id, m]));
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }, VS = "\uFE0E";
const pct = (x) => (100 * x).toFixed(1) + "%";

/* ---- models ---- */
const size = (m) => (m.bytes / 1000).toFixed(1) + " KB", hasValue = (m) => !m.bits; // compressed files leave out the value head
for (const [el, start] of [[$("selW"), "me"], [$("selB"), models[0].id]]) {
  el.add(new Option("You", "me"));
  for (const m of models) el.add(new Option(`${m.name} (${num(m.params)} params, ${size(m)})`, m.id));
  el.value = start;
}

const worker = new Worker(new URL("worker.js?v=10", import.meta.url), { type: "module" });
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
worker.onerror = () => { for (const f of waiting.values()) f({ error: "this browser does not support module workers" }); waiting.clear(); };
const ask = (model, fen, legal, opt) => new Promise((res) => { const id = ++seq; waiting.set(id, res); worker.postMessage({ id, model, fen, legal, ...opt }); });

/* ---- how the move was found ---- */
const viz = createViz($("how"), async (r) => (await ask(r.model, r.fen, r.moves.map((m) => m.uci), { trace: "full" })).trace);
let runs = []; // one per model move, so that taking a move back also takes its explanation back
const plies = () => game.history().length;
function preview() { // no model move to explain yet
  const m = byId[$("selB").value] || byId[$("selW").value];
  if (m) viz.wait(`Play a move. When the ${m.name} answers, this shows step by step how it found its reply.`); else viz.hide();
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
  const fen = game.fen(), prev = game.history().at(-1) || null, legal = game.moves({ verbose: true }).map((m) => m.lan), mover = player();
  const [r] = await Promise.all([ask(byId[mover], fen, legal, { trace: true }), sleep(auto() ? 600 : 300)]);
  if (id !== turnId) return; // a new game or a take-back happened meanwhile
  thinking = false;
  if (r.error) { error = r.error; return render(); }
  showThought(r, fen);
  game.move(r.moves[0].uci);
  runs.push({ ply: plies(), model: byId[mover], fen, moves: r.moves, trace: r.trace, prev, flipped: flipped() });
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
function newGame() { game = new Chess(); sel = null; paused = false; $("promo").hidden = true; clearThought(); runs = []; step(); if (human()) preview(); }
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
const ms = (t) => (t < 1 ? "under 1 ms" : t < 10 ? t.toFixed(1) + " ms" : Math.round(t) + " ms");
newGame();
