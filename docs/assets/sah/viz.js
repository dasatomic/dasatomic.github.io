// "How the move was found": every step of one forward pass, drawn from the numbers the model really produced.
import { Chess } from "./chess.js";
const GLYPH = ["", "♟", "♞", "♝", "♜", "♛", "♚"], VS = "\uFE0E", num = (n) => n.toLocaleString("en-US");
const NAMES = ["empty square", "pawn", "knight", "bishop", "rook", "queen", "king"];
const pct = (x) => (x > 0 && x < 0.001 ? "<0.1" : (100 * x).toFixed(1)) + "%";
const sqName = (i) => "abcdefgh"[i & 7] + ((i >> 3) + 1), sqIdx = (s) => s.charCodeAt(0) - 97 + 8 * (s.charCodeAt(1) - 49);
const calm = matchMedia("(prefers-reduced-motion:reduce)");

export function createViz(root) {
  let cur = null, pick = 0, timers = [];
  const q = (s) => root.querySelector(s);
  root.innerHTML = `
  <div class="vhead"><div><h2>How the move was found</h2><p class="vcap" role="status"></p></div><button class="tbtn" type="button" id="vReplay">Replay</button></div>
  <div class="flow">
    <article class="st s1"><h3><b>1</b>Read the board</h3><p class="t1"></p><div class="vb in" role="group" aria-label="The board as the model sees it"></div><p class="small x1"></p></article>
    <article class="st s2"><h3><b>2</b>Turn every square into numbers</h3><p class="t2"></p><div class="sum"></div>
      <p class="small">All 64 squares, one row each. The outlined row is the chosen square.</p><div class="cv tok"><canvas></canvas><i></i></div>
      <p class="small lg"><span class="sw neg"></span>negative <span class="sw pos"></span>positive</p></article>
    <article class="st s3 wide"><h3><b>3</b>Let the squares exchange information</h3><p class="t3"></p><div class="passes"></div></article>
    <article class="st s4"><h3><b>4</b>Score every from–to pair</h3><p>64 × 64 = 4,096 scores. Rows are the square a piece leaves, columns the square it lands on.</p>
      <div class="cv mat"><canvas width="64" height="64" role="img" aria-label="Map of all 4,096 scores"></canvas><svg viewBox="0 0 64 64" aria-hidden="true"></svg></div><p class="small x4"></p></article>
    <article class="st s5"><h3><b>5</b>Throw out illegal moves</h3><p class="t5"></p><ol class="raw"></ol><p class="small x5"></p></article>
    <article class="st s6"><h3><b>6</b>Play the best one left</h3><p class="t6"></p><div class="vb out" role="img"></div><p class="small x6"></p></article>
  </div>`;

  const real = (i) => (cur.t.flip ? i ^ 56 : i); // model's square <-> square on the real board
  const cell = (row, col) => (7 - row) * 8 + col; // drawn with the model's own side at the bottom
  const piece = (code) => (code ? `<span class="pc ${code < 7 ? "w" : "b"}">${GLYPH[((code - 1) % 6) + 1]}${VS}</span>` : "");
  const what = (code) => (code ? (code < 7 ? "its own " : "the opponent's ") + NAMES[((code - 1) % 6) + 1] : "an empty square");

  /* diverging colours that work on a light or a dark page: more opaque = larger */
  function paint(cv, data, w, h, scale) {
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d"), im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = data[i] / scale;
      im.data.set([...(v > 0 ? [42, 120, 214] : [222, 112, 38]), 255 * Math.min(1, Math.abs(v))], 4 * i);
    }
    g.putImageData(im, 0, 0);
  }
  const top = (a) => { const s = Float32Array.from(a, Math.abs).sort(); return s[Math.floor(0.98 * (s.length - 1))] || 1; };

  function drawPicked() {
    const { t, dim: d } = cur, code = t.board[pick], name = sqName(real(pick));
    root.querySelectorAll(".vb.in button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.i === pick));
    q(".t2").innerHTML = `Four learned lists of ${d} numbers are added up. For <b>${name}</b>, ${what(code)}:`;
    const rows = [["piece", t.parts.piece.subarray(code * d, (code + 1) * d)], ["+ square", t.parts.square.subarray(pick * d, (pick + 1) * d)],
      ["+ castling", t.parts.castle], ["+ en passant", t.parts.ep], ["= token", t.tokens.subarray(pick * d, (pick + 1) * d)]];
    q(".sum").replaceChildren(...rows.flatMap(([k, v]) => {
      const s = document.createElement("span"), c = document.createElement("canvas");
      s.textContent = k; paint(c, v, d, 1, cur.scale);
      return [s, c];
    }));
    q(".tok i").style.top = (100 * pick) / 64 + "%";
    q(".t3").innerHTML = `Each square looks at the others and picks up what it needs. The boards show where <b>${name}</b> looks in every pass (stronger blue = more attention, averaged over ${cur.m.config.heads} heads). ${cur.loops > 1 ? `The same ${cur.m.config.layers} layers are used ${cur.loops} times.` : `${cur.m.config.layers} layers, each used once.`} Below each board is the legal move it would play if it stopped there.`;
    root.querySelectorAll(".pass .vb").forEach((b, p) => {
      const a = t.attn[p].subarray(pick * 64, pick * 64 + 64), mx = Math.max(...a);
      [...b.children].forEach((e, i) => {
        const s = cell(i >> 3, i & 7);
        e.style.setProperty("--a", (a[s] / mx).toFixed(3)); e.classList.toggle("me", s === pick);
      });
      let best = 0; a.forEach((x, i) => { if (x > a[best]) best = i; });
      b.setAttribute("aria-label", `Pass ${p + 1}: ${name} looks most at ${sqName(real(best))} (${pct(a[best])})`);
      b.title = `${name} looks most at ${sqName(real(best))} (${pct(a[best])})`;
    });
  }

  function draw() {
    const { t, m, fen, moves, dim: d, note } = cur, white = !t.flip, san = (u) => { const c = new Chess(fen); return c.move(u).san; };
    const best = moves[0], bf = sqIdx(best.uci), bt = sqIdx(best.uci.slice(2)), n = fen.split(" ")[5];
    q(".vcap").textContent = note || `Move ${n}, ${white ? "White" : "Black"}: the ${m.name} (${num(m.bytes)} bytes) played ${san(best.uci)}. These are its actual numbers. Click a square in step 1 to follow it.`;

    q(".t1").textContent = white ? "Every square becomes a code: 0 is empty, 1–6 are its own pieces, 7–12 the opponent's."
      : "Every square becomes a code: 0 is empty, 1–6 are its own pieces, 7–12 the opponent's. The model plays Black here, so the board is flipped and the colours swapped: it always sees itself as White.";
    q(".vb.in").innerHTML = Array.from({ length: 64 }, (_, i) => {
      const s = cell(i >> 3, i & 7), c = t.board[s];
      return `<button type="button" data-i="${s}" class="${((i >> 3) + i) % 2 ? "d" : "l"}" aria-label="${sqName(real(s))}: ${what(c)}, code ${c}">${piece(c)}<small>${c}</small></button>`;
    }).join("");
    q(".x1").textContent = `Also read: castling rights (code ${t.castle} of 0–15) and ${t.ep ? `en passant on the ${"abcdefgh"[t.ep - 1]}-file` : "no en passant"}. Not read: earlier moves.`;

    cur.scale = top(t.tokens);
    paint(q(".tok canvas"), t.tokens, d, 64, cur.scale);
    q(".passes").innerHTML = t.attn.map((_, p) => `<div class="pass"><b>Pass ${p + 1}</b> <small>layer ${(p % m.config.layers) + 1}</small><div class="vb att" role="img">${
      Array.from({ length: 64 }, (_, i) => `<i>${piece(t.board[cell(i >> 3, i & 7)])}</i>`).join("")}</div><span>${san(t.early[p].uci)} <small>${pct(t.early[p].p)}</small></span></div>`).join("");
    drawPicked();

    // 4: scores as colours, from the average upwards and downwards; dots are the legal moves
    const P = t.policy, mean = P.reduce((a, b) => a + b, 0) / 4096, dev = P.map((v) => v - mean);
    paint(q(".mat canvas"), dev, 64, 64, top(dev));
    const at = (u) => [real(sqIdx(u.slice(2))), real(sqIdx(u))];
    const [cx, cy] = at(best.uci);
    q(".mat svg").innerHTML = moves.map((x) => { const [a, b] = at(x.uci); return `<circle cx="${a + 0.5}" cy="${b + 0.5}" r=".42"/>`; }).join("") + `<rect x="${cx - 1}" y="${cy - 1}" width="3" height="3"/>`;
    q(".x4").textContent = `Blue is above average, orange below. Dots mark the ${moves.length} legal moves; the box is the one it played.`;

    // 5: the raw ranking, before anything is filtered
    const mx = Math.max(...P), e = P.map((v) => Math.exp(v - mx)), z = e.reduce((a, b) => a + b, 0);
    const legal = new Set(moves.map((x) => real(sqIdx(x.uci)) * 64 + real(sqIdx(x.uci.slice(2)))));
    const order = Array.from(P.keys()).sort((a, b) => P[b] - P[a]), kept = [...legal].reduce((a, i) => a + e[i], 0) / z;
    const above = order.findIndex((i) => legal.has(i));
    q(".t5").innerHTML = `The model was never told the rules. The page's chess library knows them, and keeps <b>${num(moves.length)}</b> of the 4,096 pairs.`;
    q(".raw").innerHTML = order.slice(0, 7).map((i) => `<li class="${legal.has(i) ? "" : "no"}"><span>${sqName(real(i >> 6))}→${sqName(real(i & 63))}</span><i style="width:${(100 * e[i]) / z}%"></i><span>${pct(e[i] / z)}</span><em>${legal.has(i) ? "legal" : "illegal"}</em></li>`).join("");
    q(".x5").textContent = `Its seven highest scores, before filtering. ${pct(kept)} of its confidence was already on legal moves${above ? `, but ${above === 1 ? "one illegal move" : above + " illegal moves"} scored higher than the one it played.` : ", and its top choice was legal."}`;

    q(".t6").innerHTML = `The highest score wins, with no looking ahead: <b>${san(best.uci)}</b>, with ${pct(best.p)} of the confidence among legal moves.`;
    const flip = cur.view, c = new Chess(fen), xy = (s) => (flip ? [7 - (s & 7), s >> 3] : [s & 7, 7 - (s >> 3)]).map((v) => v + 0.5);
    const arrows = moves.slice(0, 3).map((x, k) => {
      const [x1, y1] = xy(sqIdx(x.uci)), [x2, y2] = xy(sqIdx(x.uci.slice(2))), len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const w = k ? 0.09 : 0.17, hx = x2 - ux * 0.42, hy = y2 - uy * 0.42, o = 2.1 * w;
      return `<g class="${k ? "alt" : "best"}"><line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke-width="${w}"/><path d="M${x2} ${y2}L${hx - uy * o} ${hy + ux * o}L${hx + uy * o} ${hy - ux * o}Z"/></g>`;
    }).reverse().join("");
    q(".vb.out").innerHTML = Array.from({ length: 64 }, (_, i) => {
      const s = flip ? i ^ 7 : i ^ 56, p = c.get(sqName(s));
      return `<i class="${((i >> 3) + i) % 2 ? "d" : "l"}${s === bf || s === bt ? " last" : ""}">${p ? `<span class="pc ${p.color}">${GLYPH["pnbrqk".indexOf(p.type) + 1]}${VS}</span>` : ""}</i>`;
    }).join("") + `<svg viewBox="0 0 8 8" aria-hidden="true">${arrows}</svg>`;
    q(".vb.out").setAttribute("aria-label", `The move on the real board: ${san(best.uci)}`);
    q(".x6").textContent = moves.length > 1 ? "Next in line: " + moves.slice(1, 3).map((x) => `${san(x.uci)} (${pct(x.p)})`).join(", ") + "." : "It was the only legal move.";
  }

  function stop() { timers.forEach(clearTimeout); timers = []; root.querySelectorAll(".wait").forEach((e) => e.classList.remove("wait")); root.querySelectorAll(".now").forEach((e) => e.classList.remove("now")); }
  function animate() {
    stop();
    if (calm.matches) return;
    const st = [...root.querySelectorAll(".st")], ps = [...root.querySelectorAll(".pass")];
    [...st, ...ps].forEach((e) => e.classList.add("wait"));
    let at = 100;
    const go = (e, wait) => { timers.push(setTimeout(() => { if (e.matches(".st")) { q(".now")?.classList.remove("now"); e.classList.add("now"); } e.classList.remove("wait"); }, at)); at += wait; };
    st.forEach((e, i) => { go(e, i === 2 ? 250 : 800); if (i === 2) { ps.forEach((p) => go(p, 1400 / ps.length)); at += 300; } });
    timers.push(setTimeout(() => q(".now")?.classList.remove("now"), at + 300));
  }
  function choose(e) {
    const b = e.target.closest("button[data-i]");
    if (!b || !cur) return;
    pick = +b.dataset.i; stop(); drawPicked();
  }
  q(".vb.in").addEventListener("click", choose);
  q("#vReplay").onclick = animate;

  return {
    /** run: { model, fen, moves, trace, note?, flipped } */
    show(run, moving) {
      root.hidden = false;
      cur = { ...run, m: run.model, t: run.trace, dim: run.model.config.dim, loops: run.model.config.loops || 1, view: run.flipped };
      pick = real(sqIdx(run.moves[0].uci));
      draw();
      if (moving) animate(); else stop();
    },
    hide() { stop(); cur = null; root.hidden = true; },
  };
}
