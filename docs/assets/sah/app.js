import { Chess } from "./chess.js";
import { arch } from "./arch.js";
const $ = (id) => document.getElementById(id), num = (n) => n.toLocaleString("en-US");
const models = await (await fetch(new URL("models.json?v=2", import.meta.url))).json();
const byId = Object.fromEntries(models.map((m) => [m.id, m]));
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }, VS = "\uFE0E";
const pct = (x) => (100 * x).toFixed(1) + "%";

/* ---- models ---- */
const GROUPS = { main: "Main ladder", full: "Large model", quant: "Compressed large model", probe: "Short test runs" };
function label(m) {
  if (m.group === "quant") return m.id.includes("int8") ? "908,384, 8-bit" : "908,384, 4-bit";
  const shape = m.group === "probe" ? ` (${m.id.split("_")[1]})` : "";
  return num(m.params) + shape + (m.elo ? ` · Elo ${m.elo}` : "");
}
for (const [el, start] of [[$("selW"), "me"], [$("selB"), "m053_d48l2"]]) {
  el.add(new Option("You", "me"));
  for (const [g, name] of Object.entries(GROUPS)) {
    const og = document.createElement("optgroup");
    og.label = name + " (parameters)";
    for (const m of models) if (m.group === g) og.append(new Option(label(m), m.id));
    el.append(og);
  }
  el.value = start;
}

const worker = new Worker(new URL("worker.js?v=2", import.meta.url), { type: "module" });
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
worker.onerror = () => { for (const f of waiting.values()) f({ error: "this browser does not support module workers" }); waiting.clear(); };
const ask = (model, fen, legal, bench) => new Promise((res) => { const id = ++seq; waiting.set(id, res); worker.postMessage({ id, model, fen, legal, bench }); });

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
  $("wpText").textContent = Math.round(100 * white) + "%"; $("wp").style.width = 100 * white + "%";
  $("candHead").textContent = `Moves the model considered (${ms(r.ms)})`;
  const c = new Chess(fen);
  $("cand").replaceChildren(...r.moves.slice(0, 5).map((m) => {
    const li = document.createElement("li"), san = c.move(m.uci).san; c.undo();
    li.innerHTML = `<span>${san}</span><i style="width:${100 * m.p}%"></i><span>${pct(m.p)}</span>`;
    return li;
  }));
}
function clearThought() { $("wpText").textContent = "—"; $("wp").style.width = "50%"; $("cand").textContent = ""; $("candHead").textContent = "Moves the model considered"; }

async function step() {
  const id = ++turnId;
  thinking = false; error = null;
  if (over() || human() || (paused && auto())) return render();
  thinking = true; render();
  const fen = game.fen(), legal = game.moves({ verbose: true }).map((m) => m.lan), mover = player();
  const [r] = await Promise.all([ask(byId[player()], fen, legal), sleep(auto() ? 600 : 300)]);
  if (id !== turnId) return; // a new game or a take-back happened meanwhile
  thinking = false;
  if (r.error) { error = r.error; return render(); }
  showThought(r, fen);
  if (mover === shown) drawLooks(r.looks, fen);
  game.move(r.moves[0].uci);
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
function newGame() { game = new Chess(); sel = null; paused = false; $("promo").hidden = true; clearThought(); step(); details(); }
$("newBtn").onclick = newGame;
$("swapBtn").onclick = () => { [$("selW").value, $("selB").value] = [$("selB").value, $("selW").value]; newGame(); };
$("pauseBtn").onclick = () => { paused = !paused; step(); };
$("undoBtn").onclick = () => {
  sel = null; $("promo").hidden = true;
  game.undo();
  while (!human() && game.history().length) game.undo();
  clearThought(); step();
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
const STORAGE = {
  std: "16-bit floats in the transformer blocks, 32-bit elsewhere",
  int8: "8-bit integers, with 16-bit scales",
  fp4: "4-bit floats in the transformer blocks, 8-bit integers elsewhere",
};
let shown = null, built = null;
function details(pick) {
  const w = $("selW").value, b = $("selB").value, now = [...new Set([w, b])].filter((x) => x !== "me");
  shown = now.includes(pick) ? pick : now.includes(shown) ? shown : now.at(-1) || null;
  const key = shown + "|" + now.join();
  if (key === built) return;
  built = key;
  if (!shown) return ($("details").textContent = "");
  const m = byId[shown], c = m.config, a = arch(c), q = m.group === "quant";
  const fmt = !q ? "std" : m.id.includes("int8") ? "int8" : "fp4", many = a.L > 1;
  const fact = (k, v, s = "", id = "") => `<div><dt>${k}</dt><dd${id && ` id="${id}"`}>${v}${s && `<small>${s}</small>`}</dd></div>`;
  const maxPart = Math.max(...a.parts.map((p) => p[1]));
  const deck = Array.from({ length: a.L - 1 }, (_, i) => `${4 * (i + 1)}px ${-4 * (i + 1)}px 0 -1px var(--s2),${4 * (i + 1)}px ${-4 * (i + 1)}px 0 0 var(--t3)`).join();
  const vec = `<div class="vec" aria-hidden="true">${`<span>${"<i></i>".repeat(a.dh)}</span>`.repeat(a.h)}</div>`;
  $("details").innerHTML = `
  <div class="dhead"><div><h2>${num(m.params)} parameters${q ? (fmt === "int8" ? ", 8-bit" : ", 4-bit") : ""}</h2><code>${m.id}</code> <small class="small">${GROUPS[m.group].toLowerCase()}</small></div>
    ${now.length > 1 ? `<div class="seg" role="group" aria-label="Model to show">${now.map((id) => `<button class="tbtn" type="button" data-show="${id}" aria-pressed="${id === shown}">${id === w ? "White" : "Black"}'s model</button>`).join("")}</div>` : ""}</div>
  <dl class="facts">
    ${fact("File size", num(m.bytes) + " bytes", STORAGE[fmt])}
    ${fact("Time per move", "measuring…", "", "dMs")}
    ${fact("Training time", dur(trainSecs(m)), m.ftSeconds ? `${dur(m.seconds)} for the large model, then ${dur(m.ftSeconds)} of fine-tuning` : q ? "that of the large model; compressing it needed no extra training" : `${num(m.rate)} positions per second`)}
    ${fact("Training positions", big(m.positions), "Stockfish-evaluated, from Lichess")}
    ${fact("Elo", m.elo ? `${m.elo} ± ${m.err}` : "not measured", m.elo ? "on Stockfish's scale, not a human rating" : "")}
    ${fact("Puzzles solved", pct(m.puzzles), "of 10,000")}
    ${fact("Finds Stockfish's best move", pct(m.acc), "on positions not used in training")}
    ${fact("Move prediction loss", m.loss.toFixed(3), "lower is better")}
    ${fact("Total parameters", num(a.total), `${num(m.params)} choose the move, ${num(a.total - m.params)} estimate who is winning`)}
    ${fact("Work per move", big(a.macs), "multiply-adds, in one pass")}
  </dl>
  <h3>What the network looks like</h3>
  <p>The board goes in on the left and passes once through ${many ? `${a.L} transformer layers` : "a single transformer layer"}.</p>
  <div class="net">
    <div class="node"><b>Board</b><div class="mini" aria-hidden="true">${Array.from({ length: 64 }, (_, i) => `<i${((i >> 3) + i) % 2 ? ' class="k"' : ""}></i>`).join("")}</div>64 squares, one token each</div><span class="arr" aria-hidden="true"></span>
    <div class="node"><b>Embedding</b>Each square becomes ${a.d} numbers${vec}piece + square + castling rights + en passant</div><span class="arr" aria-hidden="true"></span>
    <div class="node blk" style="box-shadow:${deck || "none"};margin:${4 * (a.L - 1)}px ${4 * (a.L - 1)}px 0 0"><b>Transformer layer${many ? ` × ${a.L}` : ""}</b>
      <div class="inner"><div><b>Attention, ${a.h} heads</b>Squares exchange information. Each head works with ${a.dh} of the ${a.d} numbers.${vec}</div>
      ${c.gab ? `<div><b>Geometric attention bias</b>Mixes ${c.gab_templates} learned 64 × 64 patterns, depending on the position, to steer attention.</div>` : ""}
      <div><b>Feed-forward (SwiGLU)</b>Each square on its own: ${a.d} → ${a.hid} → ${a.d}</div></div></div><span class="arr" aria-hidden="true"></span>
    <div class="heads"><div class="node"><b>Move head</b>64 × 64 = 4,096 scores, one per from–to pair, compared through ${c.policy_dim} numbers per square</div>
      <div class="node"><b>Value head</b>One number: the chance of winning. It doesn't affect the move.</div></div>
  </div>
  <div class="two"><div><h3>Where the parameters are</h3><div class="bars">${a.parts.map(([k, v]) => `<span>${k}</span><i style="width:${(100 * v) / maxPart}%"></i><span>${num(v)}</span>`).join("")}</div></div>
  <div><h3>Puzzles solved, by puzzle rating</h3><div class="bars">${m.bands.map(([k, v]) => `<span>${k}</span><i style="width:${100 * v}%"></i><span>${pct(v)}</span>`).join("")}</div></div></div>
  <h3>Where each head is looking</h3>
  <p id="lookNote">Loading…</p><div class="looks" id="looks"></div>`;
  $("details").querySelectorAll("[data-show]").forEach((x) => (x.onclick = () => { details(x.dataset.show); $("details").querySelector("[aria-pressed=true]")?.focus(); }));
  measure(m);
}
async function measure(m) {
  const g = game.isGameOver() ? new Chess() : game, fen = g.fen(), legal = g.moves({ verbose: true }).map((x) => x.lan), key = built;
  const r = await ask(m, fen, legal, true);
  if (key !== built) return;
  if (r.error) { $("dMs").textContent = "unavailable"; $("lookNote").textContent = "Couldn't load the model: " + r.error; return; }
  $("dMs").innerHTML = `${ms(r.ms)}<small>measured just now on your device</small>`;
  if (!$("looks").childElementCount) drawLooks(r.looks, fen);
}
function drawLooks(looks, fen) {
  const { layers: L, heads: h } = byId[shown].config, flip = flipped();
  $("lookNote").textContent = `Squares in stronger blue get more attention from this head, averaged over the whole board. ${fen === new Chess().fen() ? "Starting position" : `Move ${fen.split(" ")[5]}, ${fen.split(" ")[1] === "w" ? "White" : "Black"} to move`}; updates every time the model moves.`;
  $("looks").innerHTML = Array.from({ length: L }, (_, l) => `<div class="lrow"><span>Layer ${l + 1}</span>${Array.from({ length: h }, (_, k) => {
    const v = looks.subarray((l * h + k) * 64, (l * h + k + 1) * 64), mx = Math.max(...v);
    let top = 0; v.forEach((x, i) => { if (x > v[top]) top = i; });
    const name = "abcdefgh"[top & 7] + ((top >> 3) + 1);
    return `<div class="hm" role="img" aria-label="Layer ${l + 1}, head ${k + 1}: most attention on ${name}" title="Head ${k + 1}: most attention on ${name} (${pct(v[top])})">${Array.from({ length: 64 }, (_, i) => `<i style="opacity:${(v[flip ? i ^ 7 : i ^ 56] / mx).toFixed(2)}"></i>`).join("")}</div>`;
  }).join("")}</div>`).join("");
}

/* ---- table ---- */
for (const [g, name] of Object.entries(GROUPS)) for (const m of models.filter((x) => x.group === g)) {
  const tr = document.createElement("tr"); tr.dataset.model = m.id;
  tr.innerHTML = `<td><code>${m.id}</code> <small>${name.toLowerCase()}</small></td><td class="n">${num(m.params)}</td>
    <td class="n">${m.elo ? `${m.elo} <small>± ${m.err}</small>` : "—"}</td><td class="n">${pct(m.puzzles)}</td><td class="n">${m.seen}M</td><td class="n">${dur(trainSecs(m))}</td>
    <td class="n"><a href="/assets/sah/modeli/${m.file}" download>${num(Math.round(m.bytes / 1000))} KB</a></td><td><button class="tbtn" type="button">Play</button></td>`;
  tr.querySelector("button").setAttribute("aria-label", "Play against " + m.id);
  tr.querySelector("button").onclick = () => choose(m.id);
  $("tbl").tBodies[0].append(tr);
}

/* ---- chart ---- */
function chart() {
  const W = Math.max(320, $("chart").clientWidth), H = W < 600 ? 300 : 380, L = 44, R = 20, T = 14, B = 44;
  const lx = Math.log10, x = (p) => L + ((lx(p) - 3) / 3) * (W - L - R), y = (e) => H - B - ((e - 800) / 1400) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Elo by number of parameters">`;
  for (let e = 800; e <= 2200; e += 200) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(e)}" y2="${y(e)}"/><text x="${L - 8}" y="${y(e) + 4}" text-anchor="end">${e}</text>`;
  for (const p of [1e3, 1e4, 1e5, 1e6]) s += `<text x="${x(p)}" y="${H - B + 20}" text-anchor="${p === 1e6 ? "end" : "middle"}">${num(p)}</text>`;
  s += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">number of parameters</text>`;
  for (const m of models.filter((q) => q.elo).sort((a, b) => (a.group === "probe") - (b.group === "probe")))
    s += `<g class="pt" data-model="${m.id}" tabindex="0" role="button" aria-label="${m.id}, ${num(m.params)} parameters, Elo ${m.elo}"><circle cx="${x(m.params)}" cy="${y(m.elo)}" r="13" fill="transparent"/><circle class="dot ${m.group}" cx="${x(m.params)}" cy="${y(m.elo)}" r="6"/></g>`;
  for (const id of ["m002_d8l1", "m025_d32l2", "pawn1m_180m_rocm"]) { const m = byId[id], end = id[0] === "p"; s += `<text x="${x(m.params) + (end ? -13 : 0)}" y="${y(m.elo) + (end ? 4 : -13)}" text-anchor="${end ? "end" : "middle"}">${m.elo}</text>`; }
  $("chart").innerHTML = s + "</svg>";
  $("chart").querySelectorAll(".pt").forEach((g) => {
    const m = byId[g.dataset.model], tip = $("tip");
    const show = () => {
      tip.innerHTML = `<b>${num(m.params)} parameters</b><br>Elo ${m.elo} ± ${m.err}<br>puzzles ${pct(m.puzzles)}<br>${m.id}`; tip.hidden = false;
      const r = g.getBoundingClientRect();
      tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.right + 4)) + "px"; tip.style.top = Math.max(8, r.top - tip.offsetHeight / 2) + "px";
    };
    g.onmouseenter = g.onfocus = show; g.onmouseleave = g.onblur = () => (tip.hidden = true);
    g.onclick = () => { tip.hidden = true; choose(m.id); };
    g.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); g.onclick(); } };
  });
}
let cw = 0;
new ResizeObserver(() => { const w = $("chart").clientWidth; if (w !== cw) { cw = w; chart(); render(); } }).observe($("chart"));

/* ---- theme ---- */
const mq = matchMedia("(prefers-color-scheme: dark)"), root = document.documentElement;
const dark = () => (root.dataset.theme ? root.dataset.theme === "dark" : mq.matches);
const syncTheme = () => ($("themeBtn").textContent = dark() ? "Light theme" : "Dark theme");
$("themeBtn").onclick = () => { root.dataset.theme = dark() ? "light" : "dark"; syncTheme(); };
mq.addEventListener("change", syncTheme); syncTheme();
newGame();
