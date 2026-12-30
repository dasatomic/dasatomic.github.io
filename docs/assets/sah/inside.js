// "Look inside the model": one forward pass, stage by stage. Every number shown is read from the trace of the real pass.
import { Chess } from "./chess.js";
import { num, pct, sqName, sqIdx, viewer, piece, what, paint, top, BLUE, ORANGE } from "./draw.js?v=10";
const sign = (v) => (v < 0 ? "−" : ""), fix = (v, n) => Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: n, maximumFractionDigits: n });
const digits = (m, n) => (m >= 1000 ? 0 : m >= 100 ? Math.min(1, n) : m >= 10 ? Math.min(2, n) : n); // fewer decimals for larger numbers
const f = (v, n = 2) => { const t = fix(v, digits(Math.abs(v), n)); return (/[1-9]/.test(t) ? sign(v) : "") + t; };
const short = (v) => { const a = Math.abs(v); return sign(v) + (a >= 1e4 ? Math.round(a / 1000) + "k" : a >= 1000 ? (a / 1000).toFixed(1) + "k" : a >= 100 ? Math.round(a) : a >= 10 ? a.toFixed(1) : a.toFixed(2)); };
const best = (a, score = (x) => x) => { let b = 0; for (let i = 1; i < a.length; i++) if (score(a[i]) > score(a[b])) b = i; return b; };
const order = (a) => Array.from(a.keys()).sort((x, y) => a[y] - a[x]);

export function createInside(root) {
  let run, t, c, d, stages = [], at = 0, sq = 0, k = null, head = null, to = null, real, san, view;
  const q = (s) => root.querySelector(s), name = (s) => sqName(real(s)), row = (a, s, w = d) => a.subarray(s * w, (s + 1) * w);
  root.innerHTML = `
  <div class="ibar"><div class="rail" role="group" aria-label="Stages"></div>
    <div class="inav"><h3 class="ititle" aria-live="polite"></h3><span><button class="tbtn" type="button" data-go="-1">Back</button> <button class="tbtn main" type="button" data-go="1">Next</button></span></div></div>
  <div class="igrid"><div class="ileft"><div class="vb iboard" role="group" aria-label="The position before the move"></div><p class="small bcap"></p>
    <div class="hbox"><div class="cv heat"><canvas></canvas><i></i></div><p class="small hcap"></p></div></div><div class="iright"></div></div>`;

  /* ---- building blocks ---- */
  const tint = (v, s) => `rgba(${(v > 0 ? BLUE : ORANGE).join()},${(0.6 * Math.min(1, Math.abs(v) / s)).toFixed(2)})`;
  const nums = (a, s = top(a), pick = -1) => `<div class="nums">${Array.from(a, (v, i) => `<span data-k="${i}"${i === pick ? ' class="on"' : ""} style="background:${tint(v, s)}">${short(v)}</span>`).join("")}</div>`;
  // rows of d numbers that add up to the last one; one position is followed through all of them
  function sum(box, rows, change) {
    const n = rows.length - 1, res = rows[n][1], j = k ?? best(change, Math.abs), s = Math.max(...rows.map((r) => top(r[1])));
    const n10 = digits(Math.max(...rows.map((r) => Math.abs(r[1][j]))), 3);
    box.innerHTML = `<div class="strips">${rows.map(([l], i) => `<span>${i === n ? "= " : i ? "+ " : ""}${l}</span><div class="strip"><canvas></canvas><i style="left:${(100 * j) / d}%;width:${100 / d}%"></i></div>`).join("")}</div>
      <label class="follow"><span>Follow number <b>${j + 1}</b> of ${d}</span><input type="range" min="0" max="${d - 1}" value="${j}"></label>
      <p class="eq">${rows.slice(0, n).map((r, i) => (i ? (r[1][j] < 0 ? " − " : " + ") + fix(r[1][j], n10) : sign(r[1][j]) + fix(r[1][j], n10))).join("")} = <b>${sign(res[j]) + fix(res[j], n10)}</b> <small>rounded</small></p>
      <p class="small">All ${d} numbers of ${name(sq)} after this stage, rounded${Math.max(...res.map(Math.abs)) >= 1000 ? " (k = thousand)" : ""}:</p>${nums(res, s, j)}`;
    box.querySelectorAll("canvas").forEach((cv, i) => paint(cv, rows[i][1], d, 1, s));
  }
  const table = (heads, rows) => `<div class="tblwrap"><table class="itbl"><thead><tr>${heads.map((h, i) => `<th${i ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr${r.on ? ' class="on"' : ""}>${r.map((x, i) => `<td${i ? ' class="n"' : ""}>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const label = (s) => `<b>${name(s)}</b> ${piece(t.board[s], t.flip)}`;
  const right = (html) => { q(".iright").innerHTML = html; };

  /* shade: 0..1 per square; opt.codes shows the input codes, opt.marks outlines squares, opt.arrow draws the move */
  function board(caption, shade, opt = {}) {
    q(".iboard").innerHTML = Array.from({ length: 64 }, (_, i) => {
      const s = view(i), code = t.board[s];
      return `<button type="button" data-i="${s}" aria-pressed="${s === sq}" class="${shade ? "sh" : ((i >> 3) + i) % 2 ? "d" : "l"}"${shade ? ` style="--a:${shade[s].toFixed(3)}"` : ""} aria-label="${name(s)}: ${what(code, t.flip)}">${piece(code, t.flip)}${opt.codes ? `<small>${code}</small>` : ""}</button>`;
    }).join("") + (opt.arrow ? arrow(...opt.arrow) : "");
    q(".bcap").innerHTML = caption;
  }
  function arrow(a, b) {
    const xy = (s) => { const i = view(s, true); return [(i & 7) + 0.5, (i >> 3) + 0.5]; }, [x1, y1] = xy(a), [x2, y2] = xy(b), l = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / l, uy = (y2 - y1) / l;
    const hx = x2 - ux * 0.42, hy = y2 - uy * 0.42;
    return `<svg viewBox="0 0 8 8" aria-hidden="true"><g class="best"><line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke-width=".17"/><path d="M${x2} ${y2}L${hx - uy * 0.36} ${hy + ux * 0.36}L${hx + uy * 0.36} ${hy - ux * 0.36}Z"/></g></svg>`;
  }
  function heat(data, w, caption) {
    q(".hbox").hidden = !data;
    if (!data) return;
    paint(q(".heat canvas"), data, w, 64, top(data));
    q(".heat").dataset.w = w;
    q(".heat i").style.top = (100 * sq) / 64 + "%";
    q(".hcap").innerHTML = caption;
  }
  const state = (a, when) => heat(a, d, `<b>The model's whole state ${when}</b>: 64 squares × ${d} numbers = ${num(64 * d)} values. Blue is positive, orange negative. The outlined row is ${name(sq)}.`);
  const stopHere = (p) => { const e = t.early[p]; return `If the model stopped after this pass, it would play <b>${san(e.uci)}</b> (${pct(e.p)}).`; };

  /* ---- the stages ---- */
  function input() {
    const code = t.board[sq];
    board("The position just before the move. Click any square to follow it through the whole model.", null, { codes: true });
    heat(null);
    right(`<p>This is everything the model gets: <b>one code per square</b>, plus two more numbers. 0 is an empty square, 1–6 are its own pawn, knight, bishop, rook, queen and king, and 7–12 are the opponent's. Here the model plays <b>${t.flip ? "Black" : "White"}</b>.</p>
      <p class="eq">${name(sq)} holds ${what(code, t.flip)} → <b>${code}</b></p>
      <p class="small">The exact input, laid out like the board on this page:</p>
      <div class="codes">${Array.from({ length: 64 }, (_, i) => { const s = view(i); return `<span${s === sq ? ' class="on"' : ""}>${t.board[s]}</span>`; }).join("")}</div>
      ${t.flip ? `<p class="small">Internally the model also reads the board from Black's side, so it needs to learn only one side of the game. This page turns the boards back, so they match the real one.</p>` : ""}
      <p>Castling rights: code <b>${t.castle}</b> of 0–15. En passant: code <b>${t.ep}</b>${t.ep ? `, the ${"abcdefgh"[t.ep - 1]}-file` : ", none"}.</p>
      <p>It gets no list of legal moves, no earlier moves and no rules.</p>`);
  }
  function embed() {
    const code = t.board[sq], P = t.parts;
    board(`Following <b>${name(sq)}</b>. Click another square to switch.`);
    state(t.tokens, "at the start");
    right(`<p>A code like ${code} says nothing by itself, so the model looks up lists of ${d} numbers it learned in training. Four lists are added up: for the piece, for the square it stands on, for castling rights and for en passant.</p><p>For <b>${name(sq)}</b>, ${what(code, t.flip)}:</p><div class="sumbox"></div>`);
    const rows = [["piece", row(P.piece, code)], ["square", row(P.square, sq)], ["castling", P.castle], ["en passant", P.ep], ["start value", row(t.tokens, sq)]];
    sum(q(".sumbox"), rows, rows[4][1]);
  }
  function attention(p) {
    const s = t.passes[p], H = c.heads, dh = d / H, share = (h) => s.heads.subarray((h * 64 + sq) * 64, (h * 64 + sq + 1) * 64);
    const hh = head ?? best(Array.from({ length: H }, (_, h) => Math.max(...share(h)))), a = share(hh), mx = Math.max(...a), o = order(a).slice(0, 5);
    const part = (m, i) => m.subarray(i * d + hh * dh, i * d + (hh + 1) * dh), Q = part(s.q, sq);
    const match = (j) => part(s.k, j).reduce((z, v, i) => z + v * Q[i], 0) / Math.sqrt(dh);
    const geo = (j) => (s.rel ? s.rel[hh * 225 + ((sq >> 3) - (j >> 3) + 7) * 15 + (sq & 7) - (j & 7) + 7] : 0);
    board(`Where <b>${name(sq)}</b> looks in head ${hh + 1}: stronger blue = more attention. Click a square to see where that one looks.`, Array.from(a, (v) => v / mx));
    state(s.mid, "after this stage");
    right(`<p>Now the squares exchange information. In each of ${H} <b>attention heads</b>, a square asks a question and every square offers a label, both ${dh} numbers long. The better they match, the more it takes from that square.${s.rel ? " A second score depends only on the distance and direction between the two squares, which suits files, diagonals and knight jumps." : ""}</p>
      <div class="hsel" role="group" aria-label="Attention head">Head ${Array.from({ length: H }, (_, h) => `<button class="tbtn" type="button" data-head="${h}" aria-pressed="${h === hh}">${h + 1}</button>`).join("")}</div>
      <div class="qk"><span>Question from ${name(sq)}</span>${nums(Q)}<span>Label of ${name(o[0])}</span>${nums(part(s.k, o[0]))}</div>
      ${table(["Looks at", "Match", ...(s.rel ? ["Geometry", "Total"] : []), "Attention"], o.map((j) => [label(j), f(match(j)), ...(s.rel ? [f(geo(j)), f(match(j) + geo(j))] : []), pct(a[j])]))}
      <p class="small">Match: the two lists multiplied number by number, added up and divided by √${dh}. The attention over all 64 squares adds up to 100%.</p>
      <h4>What ${name(sq)} picked up, all ${H} heads together</h4><div class="sumbox"></div>`);
    const u = row(s.pr, sq);
    q(".sumbox").insertAdjacentHTML("beforebegin", `<p class="small">These numbers grow from pass to pass, because every stage adds to them. Before each use, the model scales every square's list back to a standard size, so what matters is the pattern, not the size.</p>`);
    sum(q(".sumbox"), [["before", row(s.x0, sq)], ["picked up", u], ["after", row(s.mid, sq)]], u);
  }
  function feed(p) {
    const s = t.passes[p], hid = s.gated.length / 64, g = row(s.gated, sq, hid), up = row(s.up, sq, 2 * hid), o = order(g.map(Math.abs)).slice(0, 5);
    const size = Array.from({ length: 64 }, (_, i) => Math.hypot(...row(s.dn, i))), mx = Math.max(...size);
    board(`How much this stage changes each square: stronger blue = larger change. ${stopHere(p)}`, size.map((v) => v / mx));
    state(s.out, "after this stage");
    right(`<p>Now every square works <b>on its own</b>, with what it just picked up. Its ${d} numbers feed ${hid} small detectors. Each has a <b>gate</b>, which decides how far it opens, and a <b>value</b>, which is what it lets through.</p>
      ${table([`Strongest for ${name(sq)}`, "Gate", "Opens to", "Value", "Output"], o.map((i) => [`Detector ${i + 1}`, f(up[i]), f(up[i] / (1 + Math.exp(-up[i]))), "× " + f(up[hid + i]), "= " + f(g[i])]))}
      <p class="small">The detectors were learned, so they have no names, and most don't stand for one simple idea.</p>
      <h4>All ${hid} outputs, turned back into ${d} numbers and added</h4><div class="sumbox"></div>`);
    const u = row(s.dn, sq);
    sum(q(".sumbox"), [["before", row(s.mid, sq)], ["change", u], ["after", row(s.out, sq)]], u);
  }
  function scores() {
    const P = row(t.policy, sq, 64), pd = c.policy_dim, o = order(P).slice(0, 6), dst = to ?? o[0], A = row(t.final.pq, sq, pd), B = row(t.final.pk, dst, pd);
    const mx = Math.max(...P), mean = t.policy.reduce((a, b) => a + b, 0) / 4096, prod = A.map((v, i) => v * B[i]), z = prod.reduce((a, b) => a + b, 0);
    board(`Scores for moving <b>from ${name(sq)}</b>: stronger blue = higher score. Click a square to score moves from there.`, Array.from(P, (v) => Math.exp((v - mx) / 2)));
    heat(t.policy.map((v) => v - mean), 64, `<b>All 4,096 scores.</b> Rows are the square a piece leaves, columns the one it lands on. Blue is above average, orange below. The outlined row is ${name(sq)}.`);
    right(`<p>The thinking is done. Every square now makes two short lists of ${pd} numbers: one for <b>leaving</b> it and one for <b>landing</b> on it. Multiplying the two gives a score for every from–to pair, even impossible ones.</p>
      <div class="qk"><span>Leaving ${name(sq)}</span>${nums(A)}<span>Landing on ${name(dst)}</span>${nums(B)}<span>Multiplied</span>${nums(prod)}</div>
      <p class="eq">added up: ${f(z)} ÷ √${pd} = <b>${f(P[dst])}</b> for ${name(sq)}→${name(dst)}</p>
      ${table([`Best from ${name(sq)}`, "Score", "Rank of 4,096", "Legal?"], o.map((j) => Object.assign([`<button class="lnk" type="button" data-to="${j}">${name(sq)}→${name(j)}</button>`, f(P[j]), num(1 + t.policy.reduce((a, v) => a + (v > P[j]), 0)), t.legal.has(sq * 64 + j) ? "yes" : "no"], { on: j === dst })))}
      <p class="small">Click a pair to see its numbers.</p>`);
  }
  function filter() {
    const P = t.policy, o = order(P).slice(0, 8), mv = run.moves, z = 1 / mv[0].p, no = o.findIndex((i) => t.legal.has(i));
    const [a, b] = t.played;
    board(`The outlined square is <b>${name(sq)}</b>. The arrow is the best legal move.`, null, { arrow: [a, b] });
    heat(null);
    right(`<p>The model never learned a rulebook, only examples. So the page's chess library lists the <b>${mv.length} legal moves</b>, and the other ${num(4096 - mv.length)} scores are thrown away.</p>
      <h4>Its highest raw scores</h4><p class="pills">${o.map((i) => `<span class="${t.legal.has(i) ? "" : "no"}">${name(i >> 6)}→${name(i & 63)} <small>${f(P[i])} ${t.legal.has(i) ? "legal" : "illegal"}</small></span>`).join("")}</p>
      <p>${no === 0 ? "Its top choice was already legal." : no < 0 ? "None of these is legal, so the filter mattered here." : `The filter removed ${no} higher-scoring illegal ${no === 1 ? "move" : "moves"}.`}</p>
      <h4>Scores of legal moves become percentages</h4>
      ${table(["Move", "Score", "e^(score − best)", "Confidence"], mv.slice(0, 6).map((m) => [`<b>${san(m.uci)}</b>`, f(m.s), Math.exp(m.s - mv[0].s).toFixed(3), pct(m.p)]))}
      <p class="small">Each value in the third column is divided by the total over all legal moves, ${z.toFixed(3)}.</p>`);
  }
  function move() {
    const m = run.moves[0], s = san(m.uci), [a, b] = t.played;
    board(`The chosen move, <b>${s}</b>, on the real board.`, null, { arrow: [a, b] });
    heat(null);
    right(`<p class="big"><b>${s}</b> ${pct(m.p)}</p><p>The highest score wins. The model never tried a move out or looked at a reply: it went through these ${stages.length} stages once, and that is the whole decision.</p>
      <h4>How the choice formed</h4><p>The same scoring, applied after every pass:</p>
      ${table(["After", "Would play", "Confidence", `Confidence in ${s}`], t.early.map((e, p) => Object.assign([`Pass ${p + 1}`, `<b>${san(e.uci)}</b>`, pct(e.p), `<span class="mbar"><i style="width:${100 * e.mine}%"></i></span><span class="mp">${pct(e.mine)}</span>`], { on: e.uci === m.uci })))}
      <p class="small">Highlighted rows already agree with the final move. The model was only trained to answer after the last pass, so early answers can look odd.</p>
      ${t.win === null ? "" : `<p>A separate part of this model also puts its winning chances at <b>${pct(t.win)}</b>. That doesn't affect the move.</p>`}`);
  }

  /* ---- navigation ---- */
  function draw() {
    const s = stages[at];
    q(".ititle").innerHTML = `<small>Stage ${at + 1} of ${stages.length}</small> ${s.title}`;
    root.querySelectorAll(".rail button").forEach((b, i) => { b.className = i < at ? "done" : i === at ? "here" : ""; i === at ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"); });
    q("[data-go='-1']").disabled = at === 0;
    q("[data-go='1']").textContent = at === stages.length - 1 ? "Start again" : "Next";
    s.draw();
  }
  function go(i) {
    at = (i + stages.length) % stages.length; draw();
    if (q(".igrid").getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" });
  }
  function redraw(sel) { draw(); if (sel) q(sel)?.focus({ preventScroll: true }); }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"), n = e.target.closest(".sumbox [data-k]"), st = e.target.closest(".strip"), h = e.target.closest(".heat");
    if (b?.dataset.go) return go(at + +b.dataset.go);
    if (b?.dataset.stage) { go(+b.dataset.stage); return; }
    if (b?.dataset.i) { sq = +b.dataset.i; to = null; return redraw(`[data-i="${sq}"]`); }
    if (b?.dataset.head) { head = +b.dataset.head; return redraw(`[data-head="${head}"]`); }
    if (b?.dataset.to) { to = +b.dataset.to; return redraw(`[data-to="${to}"]`); }
    if (n) { k = +n.dataset.k; return draw(); }
    const inBox = (el, x) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(0.9999, x ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height)); };
    if (st) { k = Math.floor(inBox(st, true) * d); return draw(); }
    if (h) { sq = Math.floor(inBox(h) * 64); to = +h.dataset.w === 64 && stages[at].draw === scores ? Math.floor(inBox(h, true) * 64) : null; return draw(); }
  });
  root.addEventListener("input", (e) => { if (e.target.type === "range") { k = +e.target.value; redraw(".follow input"); } });
  root.addEventListener("keydown", (e) => {
    if (e.target.type === "range" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight" && at < stages.length - 1) go(at + 1); else if (e.key === "ArrowLeft" && at > 0) go(at - 1);
  });

  return {
    /** run: as for the overview; trace: the full trace of the same position */
    show(r, trace, restart) {
      run = r; c = r.model.config; d = c.dim;
      const at0 = viewer(trace.flip, r.flipped), back = []; for (let i = 0; i < 64; i++) back[at0(i)] = i;
      view = (i, inverse) => (inverse ? back[i] : at0(i)); // drawn position -> model's square, or the other way round
      real = (i) => (trace.flip ? i ^ 56 : i);
      const names = {}; san = (u) => (names[u] ??= new Chess(run.fen).move(u).san);
      const pair = (u) => [real(sqIdx(u)), real(sqIdx(u.slice(2)))];
      t = { ...trace, played: pair(r.moves[0].uci), legal: new Set(r.moves.map((m) => { const [a, b] = pair(m.uci); return a * 64 + b; })) };
      const n = t.passes.length, loops = c.loops || 1;
      const again = (p) => (loops > 1 ? ` <small>${c.layers > 1 ? `layer ${(p % c.layers) + 1}, ` : "same layer, "}${["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"][Math.floor(p / c.layers)]} time through</small>` : "");
      stages = [{ g: "Input", title: "The input: 64 codes", draw: input }, { g: "Input", title: "Codes become numbers", draw: embed },
        ...Array.from({ length: n }, (_, p) => [{ g: p + 1, title: `Pass ${p + 1}, attention: squares look at each other${again(p)}`, draw: () => attention(p) },
          { g: p + 1, title: `Pass ${p + 1}, feed-forward: each square thinks${again(p)}`, draw: () => feed(p) }]).flat(),
        { g: "Output", title: "Score every from–to pair", draw: scores }, { g: "Output", title: "Keep only legal moves", draw: filter }, { g: "Output", title: "Play the best one", draw: move }];
      if (restart) { at = 0; k = head = null; }
      at = Math.min(at, stages.length - 1); if (k >= d) k = null; if (head >= c.heads) head = null;
      sq = t.played[0]; to = null;
      const groups = [...new Set(stages.map((s) => s.g))];
      q(".rail").innerHTML = groups.map((g) => `<div style="flex:${stages.filter((s) => s.g === g).length}"><span>${stages.map((s, i) => (s.g === g ? `<button type="button" data-stage="${i}" title="${s.title.replace(/ <small>.*/, "")}" aria-label="Stage ${i + 1}: ${s.title.replace(/ <small>.*/, "")}"></button>` : "")).join("")}</span><em>${typeof g === "number" ? `<u>Pass </u>${g}` : g}</em></div>`).join("");
      draw();
    },
  };
}
