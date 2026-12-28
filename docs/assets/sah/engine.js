// Pawn in plain JavaScript: reads the weights (.safetensors / .pawnq) and runs one forward pass.
// A pass can be traced: tokens, attention and the move the network leans towards after every layer.
// Same computation as pawn/model_torch.py, in float32. Runs in a Web Worker and in Node.

const EPS = 1e-5;

/* ---------------------------------------------------------------- weights */
function half(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}
const halves = (buf, pos, n) => {
  const dv = new DataView(buf, pos, n * 2), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = half(dv.getUint16(2 * i, true));
  return out;
};

function readSafetensors(buf) {
  const n = Number(new DataView(buf).getBigUint64(0, true));
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const T = {};
  for (const [k, t] of Object.entries(head)) {
    if (k === "__metadata__") continue;
    const [a, b] = t.data_offsets, raw = buf.slice(8 + n + a, 8 + n + b);
    if (t.dtype === "F32") T[k] = new Float32Array(raw);
    else if (t.dtype === "BF16") {
      const src = new Uint16Array(raw), bits = new Uint32Array(src.length);
      for (let i = 0; i < src.length; i++) bits[i] = src[i] << 16;
      T[k] = new Float32Array(bits.buffer);
    } else throw new Error("dtype " + t.dtype);
  }
  return T;
}

/* PAWNQ2, the compact play file: a JSON header with config and format, then the tensors in a fixed order,
   without the value head. "intBm-gN" = B-bit integers packed high bit first, one 16-bit scale per N weights. */
function playTensors(c) {
  const d = c.dim, hid = Math.trunc(c.mlp_mult * d), dh = d / c.heads, G = c.gab_hidden, nt = c.gab_templates;
  const t = [["square", 64, d]];
  if (c.loops > 1) t.push(["film", c.loops * c.layers * 4, d]);
  t.push(["piece.weight", 13, d], ["castle.weight", 16, d], ["ep.weight", 9, d], ["templates.weight", 225, nt]);
  for (let l = 0; l < c.layers; l++) t.push(...[
    ["n1.weight", d], ["qkv.weight", 3 * d, d], ["qn.weight", dh], ["kn.weight", dh], ["proj.weight", d, d],
    ["gab.compress.weight", G, 64 * c.gab_pool], ["gab.compress.bias", G], ["gab.norm1.weight", G], ["gab.norm1.bias", G],
    ["gab.mix.weight", c.heads * nt, G], ["gab.mix.bias", c.heads * nt], ["gab.norm2.weight", nt], ["gab.norm2.bias", nt],
    ["n2.weight", d], ["up.weight", 2 * hid, d], ["down.weight", d, hid]].map(([n, ...s]) => [`blocks.${l}.${n}`, ...s]));
  t.push(["norm.weight", d]);
  for (const n of ["pq", "pk"]) t.push([n + ".weight", c.policy_dim, d], [n + ".bias", c.policy_dim]);
  return t;
}
function readPlay(buf) {
  const hl = new DataView(buf).getUint16(6, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  if (!head.config.gab_rel) throw new Error("unsupported play file");
  const T = {};
  let pos = 8 + hl;
  const f16 = (n) => { const o = halves(buf, pos, n); pos += 2 * n; return o; };
  for (const [name, rows, cols] of playTensors(head.config)) {
    if (!cols) { T[name] = f16(rows); continue; }
    const out = (T[name] = new Float32Array(rows * cols));
    if (name === "film") {
      const c = new Int8Array(buf, pos, rows * cols); pos += rows * cols;
      const scale = f16(rows);
      for (let i = 0; i < out.length; i++) out[i] = c[i] * scale[(i / cols) | 0];
      continue;
    }
    const mixed = head.format.startsWith("mixed:") ? head.format.slice(6).split("/") : [head.format, head.format];
    const [, bits, g] = /^int(\d)m-g(\d+)$/.exec(mixed[name.startsWith("blocks") ? 0 : 1]).map(Number);
    const groups = Math.ceil(cols / g), n = rows * groups * g, len = Math.ceil((n * bits) / 8), top = 2 ** (bits - 1) - 1;
    const c = new Uint8Array(buf, pos, len); pos += len;
    const scale = f16(rows * groups);
    for (let r = 0; r < rows; r++) for (let j = 0; j < cols; j++) {
      const at = (r * groups * g + j) * bits, two = (c[at >> 3] << 8) | (c[(at >> 3) + 1] ?? 0);
      out[r * cols + j] = (((two >> (16 - bits - (at & 7))) & (2 ** bits - 1)) - top) * scale[r * groups + ((j / g) | 0)];
    }
  }
  if (pos !== buf.byteLength) throw new Error("trailing or missing bytes in the model file");
  return T;
}

/* ---------------------------------------------------------------- math */
// y[n, o] = x[n, i] @ W[o, i]^T + b
function linear(x, n, W, b, i, o) {
  const y = new Float32Array(n * o), i4 = i - (i % 4);
  for (let r = 0; r < n; r++) {
    const xr = r * i;
    for (let c = 0; c < o; c++) {
      const w = c * i;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, k = 0;
      for (; k < i4; k += 4) {
        s0 += x[xr + k] * W[w + k];
        s1 += x[xr + k + 1] * W[w + k + 1];
        s2 += x[xr + k + 2] * W[w + k + 2];
        s3 += x[xr + k + 3] * W[w + k + 3];
      }
      for (; k < i; k++) s0 += x[xr + k] * W[w + k];
      y[r * o + c] = s0 + s1 + s2 + s3 + (b ? b[c] : 0);
    }
  }
  return y;
}
function rmsnorm(x, d, w) {
  const y = new Float32Array(x.length);
  for (let r = 0; r < x.length; r += d) {
    let s = 0;
    for (let k = 0; k < d; k++) s += x[r + k] * x[r + k];
    s = 1 / Math.sqrt(s / d + EPS);
    for (let k = 0; k < d; k++) y[r + k] = x[r + k] * s * w[k];
  }
  return y;
}
function layernorm(x, d, w, b) {
  for (let r = 0; r < x.length; r += d) {
    let m = 0, v = 0;
    for (let k = 0; k < d; k++) m += x[r + k];
    m /= d;
    for (let k = 0; k < d; k++) v += (x[r + k] - m) ** 2;
    v = 1 / Math.sqrt(v / d + EPS);
    for (let k = 0; k < d; k++) x[r + k] = (x[r + k] - m) * v * w[k] + b[k];
  }
  return x;
}
function erf(x) { // Numerical Recipes erfc, error < 1.2e-7
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const c = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? 1 - c : c - 1;
}
function gelu(x) {
  for (let i = 0; i < x.length; i++) x[i] *= 0.5 * (1 + erf(x[i] * Math.SQRT1_2));
  return x;
}
export const sigmoid = (v) => 1 / (1 + Math.exp(-v));

/* ---------------------------------------------------------------- model */
export class Pawn {
  constructor(buf, cfg) {
    this.cfg = cfg;
    const magic = new TextDecoder().decode(new Uint8Array(buf, 0, 6));
    this.T = magic === "PAWNQ2" ? readPlay(buf) : readSafetensors(buf);
  }

  /** board: 64 pieces (0..12), castle 0..15, ep 0..8 -> { policy: Float32Array(4096), value or null }
   *  trace: optional object, filled with tokens (64 x dim), attn (per pass: 64 x 64, from x to, mean over
   *  the heads) and early (per pass: the policy the move head would give at that point). With trace.full also
   *  every intermediate result: passes (see below) and final (the two lists the move head compares). */
  forward(board, castle, ep, trace) {
    const { T, cfg } = this, d = cfg.dim, h = cfg.heads, dh = d / h, passes = cfg.layers * (cfg.loops || 1);
    let x = new Float32Array(64 * d);
    const P = T["piece.weight"], S = T.square, C = T["castle.weight"], E = T["ep.weight"];
    for (let s = 0; s < 64; s++) for (let k = 0; k < d; k++)
      x[s * d + k] = P[board[s] * d + k] + S[s * d + k] + C[castle * d + k] + E[ep * d + k];

    if (trace) Object.assign(trace, { tokens: x.slice(), attn: [], early: [], passes: [], final: {} });
    const full = trace?.full;

    for (let step = 0; step < passes; step++) {
      const W = (n) => T[`blocks.${step % cfg.layers}.${n}`];
      // per-pass gain and shift: lets a block that is used several times behave differently each time
      const film = (y, k) => {
        if (!T.film) return y;
        const g = (step * 4 + k) * d, b = g + d;
        for (let i = 0; i < y.length; i++) y[i] = y[i] * (1 + T.film[g + (i % d)]) + T.film[b + (i % d)];
        return y;
      };
      const seen = trace && new Float32Array(4096), rec = full && { x0: x.slice(), heads: new Float32Array(h * 4096) };
      const y = film(rmsnorm(x, d, W("n1.weight")), 0);
      const qkv = linear(y, 64, W("qkv.weight"), null, d, 3 * d);
      const part = (p) => {
        const o = new Float32Array(64 * d);
        for (let s = 0; s < 64; s++) o.set(qkv.subarray((3 * s + p) * d, (3 * s + p + 1) * d), s * d);
        return o;
      };
      const q = rmsnorm(part(0), dh, W("qn.weight")), k = rmsnorm(part(1), dh, W("kn.weight")), v = part(2);
      const bias = cfg.gab ? this.gab(y, W) : null;

      const a = new Float32Array(64 * d), row = new Float64Array(64), sc = 1 / Math.sqrt(dh);
      for (let hh = 0; hh < h; hh++) for (let i = 0; i < 64; i++) {
        const qi = i * d + hh * dh;
        let mx = -Infinity;
        for (let j = 0; j < 64; j++) {
          const kj = j * d + hh * dh;
          let s = 0;
          for (let c = 0; c < dh; c++) s += q[qi + c] * k[kj + c];
          s = s * sc + (bias ? bias[(hh * 64 + i) * 64 + j] : 0);
          row[j] = s;
          if (s > mx) mx = s;
        }
        let z = 0;
        for (let j = 0; j < 64; j++) z += row[j] = Math.exp(row[j] - mx);
        for (let j = 0; j < 64; j++) {
          const p = row[j] / z, vj = j * d + hh * dh;
          if (seen) seen[i * 64 + j] += p / h;
          if (rec) rec.heads[(hh * 64 + i) * 64 + j] = p;
          for (let c = 0; c < dh; c++) a[qi + c] += p * v[vj + c];
        }
      }
      const pr = linear(a, 64, W("proj.weight"), null, d, d);
      for (let i = 0; i < x.length; i++) x[i] += pr[i];
      if (rec) Object.assign(rec, { q, k, rel: bias?.rel ?? null, pr, mid: x.slice() });

      const hid = Math.trunc(cfg.mlp_mult * d);
      const up = linear(film(rmsnorm(x, d, W("n2.weight")), 2), 64, W("up.weight"), null, d, 2 * hid);
      const gated = new Float32Array(64 * hid);
      for (let s = 0; s < 64; s++) for (let c = 0; c < hid; c++) {
        const g = up[s * 2 * hid + c];
        gated[s * hid + c] = g * sigmoid(g) * up[(s * 2 + 1) * hid + c];
      }
      const dn = linear(gated, 64, W("down.weight"), null, hid, d);
      for (let i = 0; i < x.length; i++) x[i] += dn[i];
      if (rec) trace.passes.push(Object.assign(rec, { up, gated, dn, out: x.slice() }));
      if (trace) { trace.attn.push(seen); trace.early.push(this.moveHead(rmsnorm(x, d, T["norm.weight"]))); }
    }

    x = rmsnorm(x, d, T["norm.weight"]);
    const policy = this.moveHead(x, full && trace.final);
    if (!T["v1.weight"]) return { policy, value: null };
    const v1 = gelu(linear(x, 64, T["v1.weight"], T["v1.bias"], d, cfg.value_dim));
    const v2 = gelu(linear(v1, 1, T["v2.weight"], T["v2.bias"], 64 * cfg.value_dim, 64));
    return { policy, value: linear(v2, 1, T["v3.weight"], T["v3.bias"], 64, 1)[0] };
  }

  /** x: normalised tokens -> 64 x 64 scores, from-square x to-square */
  moveHead(x, keep) {
    const { T, cfg } = this, d = cfg.dim, pd = cfg.policy_dim;
    const pq = linear(x, 64, T["pq.weight"], T["pq.bias"], d, pd), pk = linear(x, 64, T["pk.weight"], T["pk.bias"], d, pd);
    if (keep) Object.assign(keep, { pq, pk });
    return linear(pq, 64, pk, null, pd, 64).map((v) => v / Math.sqrt(pd));
  }

  gab(y, W) {
    const { T, cfg } = this, d = cfg.dim, pool = cfg.gab_pool, m = d / pool, nt = cfg.gab_templates;
    const z = new Float32Array(64 * pool);
    for (let i = 0; i < z.length; i++) {
      let s = 0;
      for (let k = 0; k < m; k++) s += y[i * m + k];
      z[i] = s / m;
    }
    const c = layernorm(gelu(linear(z, 1, W("gab.compress.weight"), W("gab.compress.bias"), 64 * pool, cfg.gab_hidden)),
      cfg.gab_hidden, W("gab.norm1.weight"), W("gab.norm1.bias"));
    const mix = layernorm(gelu(linear(c, 1, W("gab.mix.weight"), W("gab.mix.bias"), cfg.gab_hidden, cfg.heads * nt)),
      nt, W("gab.norm2.weight"), W("gab.norm2.bias"));
    if (!cfg.gab_rel) return linear(mix, cfg.heads, T["templates.weight"], T["templates.bias"], nt, 4096);
    // 225 values per head, one for every (rank, file) offset between two squares
    const rel = linear(mix, cfg.heads, T["templates.weight"], null, nt, 225), out = new Float32Array(cfg.heads * 4096);
    for (let h = 0; h < cfg.heads; h++) for (let i = 0; i < 64; i++) for (let j = 0; j < 64; j++)
      out[(h * 64 + i) * 64 + j] = rel[h * 225 + ((i >> 3) - (j >> 3) + 7) * 15 + (i & 7) - (j & 7) + 7];
    out.rel = rel;
    return out;
  }
}

/* ---------------------------------------------------------------- chess encoding */
export function encodeFen(fen) {
  const [place, stm, castling, ep] = fen.split(" "), flip = stm === "b";
  const board = new Uint8Array(64);
  let r = 7, f = 0;
  for (const ch of place) {
    if (ch === "/") { r--; f = 0; }
    else if (ch >= "1" && ch <= "8") f += +ch;
    else {
      const up = ch.toUpperCase(), mine = (ch === up) !== flip;
      board[(r * 8 + f) ^ (flip ? 56 : 0)] = "PNBRQK".indexOf(up) + (mine ? 1 : 7);
      f++;
    }
  }
  let castle = 0;
  (flip ? "kqKQ" : "KQkq").split("").forEach((c, i) => { if (castling.includes(c)) castle |= 1 << i; });
  return { board, castle, ep: ep === "-" ? 0 : ep.charCodeAt(0) - 96, flip };
}
const sq = (s) => s.charCodeAt(0) - 97 + 8 * (s.charCodeAt(1) - 49);

/** legal: UCI moves. Returns them sorted by probability, plus the win estimate for the side to move (null if
 *  the model has no value head). With trace: everything the page needs to show how the move was found; with "full", every
 *  intermediate number as well (several MB). */
export function think(model, fen, legal, trace) {
  const e = encodeFen(fen), x = e.flip ? 56 : 0, tr = trace ? { full: trace === "full" } : null;
  const { policy, value } = model.forward(e.board, e.castle, e.ep, tr);
  const usable = legal.filter((u) => u.length < 5 || u[4] === "q");
  const rank = (pol) => {
    const mv = usable.map((uci) => ({ uci, s: pol[(sq(uci) ^ x) * 64 + (sq(uci.slice(2)) ^ x)] })).sort((a, b) => b.s - a.s);
    let z = 0;
    for (const m of mv) z += m.p = Math.exp(m.s - mv[0].s);
    for (const m of mv) m.p /= z;
    return mv;
  };
  const out = { moves: rank(policy), win: value === null ? null : sigmoid(value), policy, value };
  if (tr) {
    const { T, cfg: { dim: d } } = model;
    out.trace = { ...e, policy, tokens: tr.tokens, attn: tr.attn, win: out.win, passes: tr.passes, final: tr.final,
      early: tr.early.map((p) => { const r = rank(p); return { ...r[0], mine: r.find((m) => m.uci === out.moves[0].uci).p }; }),
      parts: { piece: T["piece.weight"].slice(), square: T.square.slice(),
        castle: T["castle.weight"].slice(e.castle * d, (e.castle + 1) * d), ep: T["ep.weight"].slice(e.ep * d, (e.ep + 1) * d) } };
  }
  return out;
}
