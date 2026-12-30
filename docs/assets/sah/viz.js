// "How the move was found": every step of one forward pass, drawn from the numbers the model really produced.
import { Chess } from "./chess.js";
import { createInside } from "./inside.js?v=10";
import { GLYPH, VS, num, pct, sqName, sqIdx, viewer, piece, what, paint, top } from "./draw.js?v=10";
const calm = matchMedia("(prefers-reduced-motion:reduce)");

/** full: (run) => Promise of the full trace, fetched only while the walkthrough is open */
export function createViz(root, full) {
  let cur = null, pick = 0, timers = [];
  const q = (s) => root.querySelector(s);
  root.innerHTML = `
  <div class="vhead"><div><h2 class="vt">How the move was found</h2><p class="vcap" role="status"></p></div><div class="vbtns"><button class="tbtn main" type="button" id="vInside" aria-expanded="false" aria-controls="inside">Look inside the model</button><button class="tbtn" type="button" id="vReplay">Replay</button></div></div>
  <div id="inside" hidden></div>
  <div class="flow">
    <article class="st s1"><h3><b>1</b>Read the board</h3><p class="t1"></p><div class="vb in" role="group" aria-label="The position before the move"></div><p class="small x1"></p></article>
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

  function drawPicked() {
    const { t, dim: d } = cur, code = t.board[pick], name = sqName(real(pick));
    root.querySelectorAll(".vb.in button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.i === pick));
    q(".t2").innerHTML = `Four learned lists of ${d} numbers are added up. For <b>${name}</b>, ${what(code, t.flip)}:`;
    const rows = [["piece", t.parts.piece.subarray(code * d, (code + 1) * d)], ["+ square", t.parts.square.subarray(pick * d, (pick + 1) * d)],
      ["+ castling", t.parts.castle], ["+ en passant", t.parts.ep], ["= token", t.tokens.subarray(pick * d, (pick + 1) * d)]];
    q(".sum").replaceChildren(...rows.flatMap(([k, v]) => {
      const s = document.createElement("span"), c = document.createElement("canvas");
      s.textContent = k; paint(c, v, d, 1, cur.scale);
      return [s, c];
    }));
    q(".tok i").style.top = (100 * pick) / 64 + "%";
    q(".t3").innerHTML = `Each square looks at the others and picks up what it needs. The boards show where <b>${name}</b> looks in every pass (stronger blue = more attention, averaged over ${cur.m.config.heads} heads). ${cur.loops > 1 ? `${cur.m.config.layers > 1 ? `The same ${cur.m.config.layers} layers are` : "The same layer is"} used ${cur.loops} times.` : `${cur.m.config.layers} layers, each used once.`} Below each board is the legal move it would play if it stopped there.`;
    root.querySelectorAll(".pass .vb").forEach((b, p) => {
      const a = t.attn[p].subarray(pick * 64, pick * 64 + 64), mx = Math.max(...a);
      [...b.children].forEach((e, i) => {
        const s = cur.at(i);
        e.style.setProperty("--a", (a[s] / mx).toFixed(3)); e.classList.toggle("me", s === pick);
      });
      let best = 0; a.forEach((x, i) => { if (x > a[best]) best = i; });
      b.setAttribute("aria-label", `Pass ${p + 1}: ${name} looks most at ${sqName(real(best))} (${pct(a[best])})`);
      b.title = `${name} looks most at ${sqName(real(best))} (${pct(a[best])})`;
    });
  }

  function draw() {
    const { t, m, fen, moves, dim: d, prev } = cur, white = !t.flip, san = (u) => { const c = new Chess(fen); return c.move(u).san; };
    const best = moves[0], bf = sqIdx(best.uci), bt = sqIdx(best.uci.slice(2)), n = fen.split(" ")[5];
    const side = white ? "White" : "Black";
    q(".vt").textContent = `How ${side} found ${san(best.uci)}`;
    q(".vcap").textContent = `Move ${n}, ${side}: the ${m.name} (${(m.bytes / 1000).toFixed(1)} KB) ${prev ? `answered ${prev} with` : "opened with"} ${san(best.uci)}. It plays the ${side.toLowerCase()} pieces. The boards show the position just before this move, and all numbers are the model's own.`;

    q(".t1").textContent = white ? "Every square becomes a code: 0 is empty, 1–6 are its own (white) pieces, 7–12 the opponent's (black)."
      : "Every square becomes a code: 0 is empty, 1–6 are its own (black) pieces, 7–12 the opponent's (white).";
    q(".vb.in").innerHTML = Array.from({ length: 64 }, (_, i) => {
      const s = cur.at(i), c = t.board[s];
      return `<button type="button" data-i="${s}" class="${((i >> 3) + i) % 2 ? "d" : "l"}" aria-label="${sqName(real(s))}: ${what(c, t.flip)}, code ${c}">${piece(c, t.flip)}<small>${c}</small></button>`;
    }).join("");
    q(".x1").textContent = `Also read: castling rights (code ${t.castle} of 0–15) and ${t.ep ? `en passant on the ${"abcdefgh"[t.ep - 1]}-file` : "no en passant"}. Not read: earlier moves.`;

    cur.scale = top(t.tokens);
    paint(q(".tok canvas"), t.tokens, d, 64, cur.scale);
    q(".passes").innerHTML = t.attn.map((_, p) => `<div class="pass"><b>Pass ${p + 1}</b> ${m.config.layers > 1 ? `<small>layer ${(p % m.config.layers) + 1}</small>` : ""}<div class="vb att" role="img">${
      Array.from({ length: 64 }, (_, i) => `<i>${piece(t.board[cur.at(i)], t.flip)}</i>`).join("")}</div><span>${san(t.early[p].uci)} <small>${pct(t.early[p].p)}</small></span></div>`).join("");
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

  const inside = createInside(q("#inside"));
  let open = false;
  async function look(restart) {
    const run = cur, trace = await full(run);
    if (!open || run !== cur) return; // closed, or another move was played meanwhile
    if (!trace) return toggle(false);
    inside.show(run, trace, restart);
    q("#inside").hidden = false; q(".flow").hidden = true;
  }
  function toggle(on) {
    open = on; stop();
    q("#vInside").textContent = on ? "Back to the overview" : "Look inside the model";
    q("#vInside").setAttribute("aria-expanded", on); q("#vInside").classList.toggle("main", !on);
    q("#vReplay").hidden = on;
    if (on) return look(true);
    q("#inside").hidden = true; q(".flow").hidden = false;
  }
  q("#vInside").onclick = () => toggle(!open);

  return {
    /** nothing to explain yet: the model has not moved */
    wait(text) {
      toggle(false); cur = null; root.hidden = false; root.classList.add("empty");
      q(".vt").textContent = "How the move was found"; q(".vcap").textContent = text;
    },
    /** run: { model, fen, moves, trace, prev: the move it answered or null, flipped: Black at the bottom } */
    show(run, moving) {
      root.hidden = false;
      cur = { ...run, m: run.model, t: run.trace, dim: run.model.config.dim, loops: run.model.config.loops || 1, view: run.flipped, at: viewer(run.trace.flip, run.flipped) };
      root.classList.remove("empty");
      pick = real(sqIdx(run.moves[0].uci));
      draw();
      if (open) { stop(); look(false); } else if (moving) animate(); else stop();
    },
    hide() { stop(); cur = null; root.hidden = true; },
  };
}
