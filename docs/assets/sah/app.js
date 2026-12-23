import { Chess } from "./chess.js";
const $ = (id) => document.getElementById(id), num = (n) => n.toLocaleString("sr-Latn-RS");
const models = await (await fetch(new URL("models.json", import.meta.url))).json();
const byId = Object.fromEntries(models.map((m) => [m.id, m]));
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }, VS = "\uFE0E";
const pct = (x) => (100 * x).toFixed(1).replace(".", ",") + "%";

/* ---- modeli ---- */
const GROUPS = { main: "Glavna lestvica", full: "Veliki model", quant: "Sabijeni veliki model", probe: "Kratke probe" };
function label(m) {
  if (m.group === "quant") return m.id.includes("int8") ? "908.384, 8-bitni" : "908.384, 4-bitni";
  const shape = m.group === "probe" ? ` (${m.id.split("_")[1]})` : "";
  return num(m.params) + shape + (m.elo ? ` · Elo ${m.elo}` : "");
}
for (const [el, start] of [[$("selW"), "me"], [$("selB"), "m053_d48l2"]]) {
  el.add(new Option("Ti", "me"));
  for (const [g, name] of Object.entries(GROUPS)) {
    const og = document.createElement("optgroup");
    og.label = name + " (broj parametara)";
    for (const m of models) if (m.group === g) og.append(new Option(label(m), m.id));
    el.append(og);
  }
  el.value = start;
}

const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
worker.onerror = () => { for (const f of waiting.values()) f({ error: "ovaj pregledač ne podržava modul-radnike" }); waiting.clear(); };
const ask = (model, fen, legal) => new Promise((res) => { const id = ++seq; waiting.set(id, res); worker.postMessage({ id, model, fen, legal }); });

/* ---- partija ---- */
let game = new Chess(), sel = null, turnId = 0, thinking = false, paused = false, error = null, focusSq = null;
const player = () => (game.turn() === "w" ? $("selW") : $("selB")).value;
const human = () => player() === "me";
const auto = () => $("selW").value !== "me" && $("selB").value !== "me";
const flipped = () => $("selB").value === "me" && $("selW").value !== "me";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function over() {
  if (game.isCheckmate()) return "Mat. " + (game.turn() === "w" ? "Crni" : "Beli") + " je pobedio.";
  if (game.isStalemate()) return "Remi: pat.";
  if (game.isThreefoldRepetition()) return "Remi: pozicija ponovljena tri puta.";
  if (game.isInsufficientMaterial()) return "Remi: nedovoljno figura za mat.";
  if (game.isDraw()) return "Remi: 50 poteza bez uzimanja i pomeranja pešaka.";
  return null;
}
function status() {
  const side = game.turn() === "w" ? "Beli" : "Crni";
  if (error) return "Greška: " + error;
  const o = over();
  if (o) return o;
  if (paused && auto()) return "Pauza.";
  if (thinking) return `${side} (model) je na potezu…`;
  return (auto() ? `${side} je na potezu` : "Ti si na potezu") + (game.inCheck() ? ": šah!" : ".");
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
    b.setAttribute("aria-label", name + (p ? `, ${p.color === "w" ? "beli" : "crni"} ${{ k: "kralj", q: "dama", r: "top", b: "lovac", n: "skakač", p: "pešak" }[p.type]}` : ""));
    if (p) { const s = document.createElement("span"); s.className = "pc " + p.color; s.textContent = GLYPH[p.type] + VS; b.append(s); }
    if (row === 7) b.insertAdjacentHTML("beforeend", `<span class="co f">${"abcdefgh"[f]}</span>`);
    if (col === 0) b.insertAdjacentHTML("beforeend", `<span class="co r">${r + 1}</span>`);
    board.append(b);
  }
  if (hadFocus && focusSq) board.querySelector(`[data-sq=${focusSq}]`)?.focus();
  $("status").textContent = status();
  const h = game.history();
  $("moves").textContent = h.map((s, i) => (i % 2 ? "" : i / 2 + 1 + ". ") + s).join(" ") || "Još nema poteza.";
  $("moves").scrollTop = 1e6;
  $("undoBtn").disabled = !h.length;
  $("undoBtn").hidden = auto(); $("pauseBtn").hidden = !auto();
  $("pauseBtn").textContent = paused ? "Nastavi" : "Pauza";
  const cur = new Set([$("selW").value, $("selB").value]);
  document.querySelectorAll("[data-model]").forEach((e) => e.classList.toggle("cur", cur.has(e.dataset.model)));
}
function showThought(r, fen) {
  const white = fen.split(" ")[1] === "w" ? r.win : 1 - r.win;
  $("wpText").textContent = Math.round(100 * white) + "%"; $("wp").style.width = 100 * white + "%";
  $("candHead").textContent = `Šta je model razmatrao (${r.ms < 1 ? "manje od 1" : Math.round(r.ms)} ms)`;
  const c = new Chess(fen);
  $("cand").replaceChildren(...r.moves.slice(0, 5).map((m) => {
    const li = document.createElement("li"), san = c.move(m.uci).san; c.undo();
    li.innerHTML = `<span>${san}</span><i style="width:${100 * m.p}%"></i><span>${pct(m.p)}</span>`;
    return li;
  }));
}
function clearThought() { $("wpText").textContent = "—"; $("wp").style.width = "50%"; $("cand").textContent = ""; $("candHead").textContent = "Šta je model razmatrao"; }

async function step() {
  const id = ++turnId;
  thinking = false; error = null;
  if (over() || human() || (paused && auto())) return render();
  thinking = true; render();
  const fen = game.fen(), legal = game.moves({ verbose: true }).map((m) => m.lan);
  const [r] = await Promise.all([ask(byId[player()], fen, legal), sleep(auto() ? 600 : 300)]);
  if (id !== turnId) return; // u međuvremenu nova partija ili vraćen potez
  thinking = false;
  if (r.error) { error = r.error; return render(); }
  showThought(r, fen);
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
      x.setAttribute("aria-label", { q: "dama", r: "top", b: "lovac", n: "skakač" }[t]);
      x.onclick = () => play({ from, to: name, promotion: t });
      return x;
    }));
    $("promo").hidden = false; $("promo").firstChild.focus();
    return;
  }
  sel = p?.color === game.turn() && name !== sel ? name : null;
  render();
});
function newGame() { game = new Chess(); sel = null; paused = false; $("promo").hidden = true; clearThought(); step(); }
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
  $("igra").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
}

/* ---- tabela ---- */
for (const [g, name] of Object.entries(GROUPS)) for (const m of models.filter((x) => x.group === g)) {
  const tr = document.createElement("tr"); tr.dataset.model = m.id;
  tr.innerHTML = `<td><code>${m.id}</code> <small>${name.toLowerCase()}</small></td><td class="n">${num(m.params)}</td>
    <td class="n">${m.elo ? `${m.elo} <small>± ${m.err}</small>` : "—"}</td><td class="n">${pct(m.puzzles)}</td><td class="n">${m.seen} M</td>
    <td class="n"><a href="/assets/sah/modeli/${m.file}" download>${num(Math.round(m.bytes / 1000))} KB</a></td><td><button class="tbtn" type="button">Igraj</button></td>`;
  tr.querySelector("button").setAttribute("aria-label", "Igraj protiv " + m.id);
  tr.querySelector("button").onclick = () => choose(m.id);
  $("tbl").tBodies[0].append(tr);
}

/* ---- grafik ---- */
function chart() {
  const W = Math.max(320, $("chart").clientWidth), H = W < 600 ? 300 : 380, L = 44, R = 20, T = 14, B = 44;
  const lx = Math.log10, x = (p) => L + ((lx(p) - 3) / 3) * (W - L - R), y = (e) => H - B - ((e - 800) / 1400) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Elo po broju parametara">`;
  for (let e = 800; e <= 2200; e += 200) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(e)}" y2="${y(e)}"/><text x="${L - 8}" y="${y(e) + 4}" text-anchor="end">${e}</text>`;
  for (const p of [1e3, 1e4, 1e5, 1e6]) s += `<text x="${x(p)}" y="${H - B + 20}" text-anchor="${p === 1e6 ? "end" : "middle"}">${num(p)}</text>`;
  s += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">broj parametara</text>`;
  for (const m of models.filter((q) => q.elo).sort((a, b) => (a.group === "probe") - (b.group === "probe")))
    s += `<g class="pt" data-model="${m.id}" tabindex="0" role="button" aria-label="${m.id}, ${num(m.params)} parametara, Elo ${m.elo}"><circle cx="${x(m.params)}" cy="${y(m.elo)}" r="13" fill="transparent"/><circle class="dot ${m.group}" cx="${x(m.params)}" cy="${y(m.elo)}" r="6"/></g>`;
  for (const id of ["m002_d8l1", "m025_d32l2", "pawn1m_180m_rocm"]) { const m = byId[id], end = id[0] === "p"; s += `<text x="${x(m.params) + (end ? -13 : 0)}" y="${y(m.elo) + (end ? 4 : -13)}" text-anchor="${end ? "end" : "middle"}">${m.elo}</text>`; }
  $("chart").innerHTML = s + "</svg>";
  $("chart").querySelectorAll(".pt").forEach((g) => {
    const m = byId[g.dataset.model], tip = $("tip");
    const show = () => {
      tip.innerHTML = `<b>${num(m.params)} parametara</b><br>Elo ${m.elo} ± ${m.err}<br>zagonetke ${pct(m.puzzles)}<br>${m.id}`; tip.hidden = false;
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

/* ---- tema ---- */
const mq = matchMedia("(prefers-color-scheme: dark)"), root = document.documentElement;
const dark = () => (root.dataset.theme ? root.dataset.theme === "dark" : mq.matches);
const syncTheme = () => ($("themeBtn").textContent = dark() ? "Svetla tema" : "Tamna tema");
$("themeBtn").onclick = () => { root.dataset.theme = dark() ? "light" : "dark"; syncTheme(); };
mq.addEventListener("change", syncTheme); syncTheme();
newGame();
