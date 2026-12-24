const $ = (id) => document.getElementById(id), num = (n) => n.toLocaleString("en-US");
const M = [
  { id: "best", name: "Best model", size: 20, pct: 99.0, games: 2048, time: "29 h", mean: null, how: "Trained on the 20×20 board from the start" },
  { id: "g20d", name: "Growing board: final", size: 20, pct: 91.8, games: 2048, time: "10½ h", how: "Learned on 8×8 first, then moved to larger boards" },
  { id: "g20b", name: "Growing board: 5½ hours", size: 20, pct: 78.1, games: 256, time: "5½ h", how: "Same network, earlier" },
  { id: "g20", name: "Growing board: first 20×20", size: 20, pct: 66.8, games: 256, time: "2½ h", how: "First test on the full board" },
  { id: "g16", name: "Growing board: 16×16", size: 16, pct: 50.4, games: 256, time: "1½ h", how: "Half of its games fill the board" },
  { id: "g12", name: "Growing board: 12×12", size: 12, pct: 79.7, games: 256, time: "1 h", how: "Trained on 8×8 to 12×12" },
  { id: "g8b", name: "Growing board: 8×8", size: 8, pct: 95.3, games: 256, time: "30 min", how: "Finished with the smallest board" },
  { id: "g8a", name: "Growing board: first 5 minutes", size: 8, pct: 0, games: 256, time: "5 min", how: "Has learned to eat, not to plan. Average length 26 of 64" },
  { id: "az1", name: "Monte Carlo search", size: 20, pct: 0, games: 256, time: "6 h", how: "A different training method that stalled. Average length 104 of 400" },
];
const by = Object.fromEntries(M.map((m) => [m.id, m]));
const pctText = (m) => (m.pct === 0 ? "0%" : m.pct.toFixed(1) + "%");
for (const m of M) $("model").add(new Option(`${m.name}${m.name.includes("×" + m.size) ? "" : ` · ${m.size}×${m.size}`} · ${pctText(m)} perfect`, m.id));
$("tbl").tBodies[0].innerHTML = M.map((m) => `<tr data-model="${m.id}"><td>${m.name}<br><small>${m.how}</small></td><td class="n">${m.size}×${m.size}</td><td class="n">${pctText(m)}</td><td class="n">${num(m.games)}</td><td class="n">${m.time}</td><td><button class="tbtn" type="button" data-play="${m.id}" aria-label="Play: ${m.name}">Play</button></td></tr>`).join("");

/* ---- theme ---- */
const root = document.documentElement, dark = () => (root.dataset.theme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light")) === "dark";
const themeText = () => ($("themeBtn").textContent = dark() ? "Light theme" : "Dark theme");
$("themeBtn").onclick = () => { root.dataset.theme = dark() ? "light" : "dark"; themeText(); draw(); };
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { themeText(); draw(); });
themeText();

/* ---- game ---- */
const worker = new Worker(new URL("worker.js?v=1", import.meta.url), { type: "module" });
let run = 0, st = null, playing = false, loading = false, error = null, tally = { n: 0, won: 0 };
const cur = () => by[$("model").value];
const END = { won: "Perfect game: the board is full.", wall: "Lost: hit the wall.", body: "Lost: ran into itself.", circling: "Lost: circled too long without reaching the apple." };
function start(go) {
  run++; error = null; loading = true; playing = go; st = null;
  $("rec").textContent = `This model filled the board in ${pctText(cur())} of ${num(cur().games)} test games.`;
  document.querySelectorAll("[data-model]").forEach((e) => e.classList.toggle("cur", e.dataset.model === cur().id));
  worker.postMessage({ type: "new", run, model: cur().id, size: cur().size, go }); ui(); draw();
}
function ui() {
  $("playBtn").textContent = st?.end || error ? "Play again" : playing ? "Pause" : "Play";
  $("status").textContent = error ? "Error: " + error : loading ? "Loading the model…" : st?.end ? END[st.end] : playing ? "Playing…" : st?.moves ? "Paused." : "Ready. Press Play.";
  const t = cur().size ** 2, L = st?.length ?? 4;
  $("len").textContent = `${L} of ${t}`; $("fill").style.width = (100 * L) / t + "%";
  $("count").textContent = num(st?.moves ?? 0); $("ms").textContent = st?.ms ? st.ms.toFixed(st.ms < 10 ? 1 : 0) + " ms" : "—";
  ["pl", "ps", "pr"].forEach((k, i) => { const v = st?.p?.[i]; $(k).style.width = 100 * (v ?? 0) + "%"; $(k + "t").textContent = v == null ? "—" : Math.round(100 * v) + "%"; });
  $("tally").textContent = tally.n ? `Your games so far: ${tally.won} perfect of ${tally.n}.` : "";
}
worker.onmessage = ({ data: d }) => {
  if (d.run !== run) return;
  loading = false;
  if (d.type === "error") { error = d.text; playing = false; return ui(); }
  st = d;
  if (d.end) { playing = false; tally.n++; if (d.end === "won") tally.won++; }
  ask();
};
worker.onerror = () => { error = "this browser cannot run the page's worker"; loading = playing = false; ui(); };
let queued = false;
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; ui(); draw(); }); } };
$("playBtn").onclick = () => {
  if (error || st?.end) return start(true);
  playing = !playing;
  if (loading) return start(playing);
  worker.postMessage({ type: playing ? "play" : "pause" }); ui();
};
$("newBtn").onclick = () => start(true);
$("model").onchange = () => start(playing);
const gap = () => worker.postMessage({ type: "gap", gap: +$("speed").value });
$("speed").onchange = gap; gap();
$("tbl").onclick = (e) => {
  const id = e.target.closest("[data-play]")?.dataset.play; if (!id) return;
  $("model").value = id; start(true);
  $("play").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
};

/* ---- drawing ---- */
const cv = $("board"), cx = cv.getContext("2d");
function draw() {
  const W = cv.clientWidth, dpr = devicePixelRatio || 1, s = cur().size, css = getComputedStyle(root), col = (n) => css.getPropertyValue(n).trim();
  if (cv.width !== Math.round(W * dpr)) cv.width = cv.height = Math.round(W * dpr);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.fillStyle = col("--b0"); cx.fillRect(0, 0, W, W);
  const c = W / s, mid = (k) => [((k % s) + 0.5) * c, (Math.floor(k / s) + 0.5) * c];
  cx.fillStyle = col("--b1"); for (let y = 0; y < s; y++) for (let x = y % 2; x < s; x += 2) cx.fillRect(x * c, y * c, c, c);
  if (!st) return;
  if (st.apple >= 0) { const [x, y] = mid(st.apple); cx.fillStyle = "#e34948"; cx.beginPath(); cx.arc(x, y, c * 0.34, 0, 7); cx.fill(); }
  const order = []; st.body.forEach((v, k) => { if (v > 0) order[v] = k; });
  const TAIL = dark() ? [28, 92, 72] : [150, 216, 184], HEAD = dark() ? [126, 214, 170] : [18, 92, 68], n = order.length - 1;
  cx.lineCap = "round"; cx.lineWidth = c * 0.72;
  for (let v = 2; v <= n; v++) { // from the tail (light) to the head (dark)
    if (order[v] === undefined || order[v - 1] === undefined) continue;
const f = v / n; cx.strokeStyle = `rgb(${TAIL.map((a, i) => Math.round(a + (HEAD[i] - a) * f)).join()})`;
    cx.beginPath(); cx.moveTo(...mid(order[v - 1])); cx.lineTo(...mid(order[v])); cx.stroke();
  }
  const [hx, hy] = mid(st.head), dx = [0, 1, 0, -1][st.dir], dy = [-1, 0, 1, 0][st.dir];
  cx.fillStyle = "#f0c828"; cx.beginPath(); cx.arc(hx, hy, c * 0.42, 0, 7); cx.fill();
  cx.fillStyle = "#141413"; for (const e of [-1, 1]) { cx.beginPath(); cx.arc(hx + c * (dx * 0.14 + dy * 0.17 * e), hy + c * (dy * 0.14 - dx * 0.17 * e), c * 0.08, 0, 7); cx.fill(); }
}
new ResizeObserver(draw).observe(cv);

/* ---- progress chart: share of perfect games in each test, by hours since the start of training ---- */
const A = [[4, 0], [5, 0.8], [6, 1.2], [7, 12.5], [8, 5.9], [9, 9], [10, 15.6], [11, 19.1], [12, 21.9], [13, 24.2], [14.1, 39.1], [15.2, 65.2], [16.2, 34], [17.2, 44.1], [18.3, 74.2], [19.4, 87.1], [20.4, 97.3], [26.4, 98.8], [27.5, 96.5], [28.7, 100]];
const G = [[2.6, 66.8], [4.1, 55.5], [5.4, 78.1], [6.3, 75], [8, 87.9], [9, 90.2], [10, 93.4]];
function chart() {
  const w = Math.max(320, Math.min(980, $("chart").clientWidth)), h = 330, l = 44, r = 14, t = 12, b = 44, X = (v) => l + (v / 30) * (w - l - r), Y = (v) => t + (1 - v / 100) * (h - t - b);
  const line = (d, c, name) => `<polyline class="${c}" fill="none" points="${d.map(([x, y]) => X(x) + "," + Y(y)).join(" ")}"/>` + d.map(([x, y]) => `<circle class="${c}" cx="${X(x)}" cy="${Y(y)}" r="4.5" data-t="${name}<br>${x} h of training: <b>${y}%</b> perfect"/>`).join("");
  $("chart").innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Share of perfect 20 by 20 games by hours of training. The growing-board network reaches 93% in 10 hours; the network trained on the full board reaches 97% after 20 hours.">` +
    [0, 25, 50, 75, 100].map((v) => `<line class="grid" x1="${l}" x2="${w - r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${l - 8}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`).join("") +
    [0, 5, 10, 15, 20, 25, 30].map((v) => `<text x="${X(v)}" y="${h - 24}" text-anchor="middle">${v}</text>`).join("") + `<text x="${(l + w - r) / 2}" y="${h - 4}" text-anchor="middle">hours of training</text>` + line(A, "sA", "Full board from the start") + line(G, "sG", "Growing board") + "</svg>";
}
chart(); new ResizeObserver(chart).observe($("chart"));
$("chart").onpointermove = (e) => { const d = e.target.dataset?.t; $("tip").hidden = !d; if (d) { $("tip").innerHTML = d; $("tip").style.left = Math.min(e.clientX + 14, innerWidth - 230) + "px"; $("tip").style.top = e.clientY + 14 + "px"; } };
$("chart").onpointerleave = () => ($("tip").hidden = true);
start(false);
