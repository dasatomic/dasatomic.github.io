// Pawn in plain JavaScript: reads the weights (.safetensors / .pawnq) and runs one forward pass.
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

const FP4 = [0, 0.5, 1, 1.5, 2, 3, 4, 6];
function readPawnq(buf) {
  const hl = new DataView(buf).getUint32(6, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 10, hl)));
  const T = {};
  let pos = 10 + hl;
  for (const t of head.tensors) {
    const total = t.shape.reduce((a, b) => a * b, 1);
    if (t.fmt === "fp16") T[t.name] = halves(buf, pos, total);
    else {
      const [rows, cols] = t.shape, out = new Float32Array(total);
      const scale = halves(buf, pos + t.sizes[0], t.sizes[1] / 2);
      if (t.fmt === "int8") {
        const c = new Int8Array(buf, pos, total);
        for (let r = 0; r < rows; r++) for (let j = 0; j < cols; j++) out[r * cols + j] = c[r * cols + j] * scale[r];
      } else {
        const [kind, gs] = t.fmt.split("-g"), g = +gs, groups = Math.ceil(cols / g);
        const c = new Uint8Array(buf, pos, t.sizes[0]);
        for (let r = 0; r < rows; r++) for (let j = 0; j < cols; j++) {
          const i = r * groups * g + j, code = (c[i >> 1] >> (i & 1 ? 4 : 0)) & 15;
          const v = kind === "int4" ? code - 8 : FP4[code & 7] * (code & 8 ? -1 : 1);
          out[r * cols + j] = v * scale[r * groups + ((j / g) | 0)];
        }
      }
      T[t.name] = out;
    }
    pos += t.sizes.reduce((a, b) => a + b, 0);
  }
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
    this.T = magic === "PAWNQ1" ? readPawnq(buf) : readSafetensors(buf);
  }

  /** board: 64 pieces (0..12), castle 0..15, ep 0..8 -> { policy: Float32Array(4096), value, looks }
   *  looks: layers x heads x 64, how much attention each square receives, averaged over all squares. */
  forward(board, castle, ep) {
    const { T, cfg } = this, d = cfg.dim, h = cfg.heads, dh = d / h;
    let x = new Float32Array(64 * d);
    const looks = new Float32Array(cfg.layers * h * 64);
    const P = T["piece.weight"], S = T.square, C = T["castle.weight"], E = T["ep.weight"];
    for (let s = 0; s < 64; s++) for (let k = 0; k < d; k++)
      x[s * d + k] = P[board[s] * d + k] + S[s * d + k] + C[castle * d + k] + E[ep * d + k];

    for (let l = 0; l < cfg.layers; l++) {
      const W = (n) => T[`blocks.${l}.${n}`];
      const y = rmsnorm(x, d, W("n1.weight"));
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
          looks[(l * h + hh) * 64 + j] += p / 64;
          for (let c = 0; c < dh; c++) a[qi + c] += p * v[vj + c];
        }
      }
      const pr = linear(a, 64, W("proj.weight"), null, d, d);
      for (let i = 0; i < x.length; i++) x[i] += pr[i];

      const hid = Math.trunc(cfg.mlp_mult * d);
      const up = linear(rmsnorm(x, d, W("n2.weight")), 64, W("up.weight"), null, d, 2 * hid);
      const gated = new Float32Array(64 * hid);
      for (let s = 0; s < 64; s++) for (let c = 0; c < hid; c++) {
        const g = up[s * 2 * hid + c];
        gated[s * hid + c] = g * sigmoid(g) * up[(s * 2 + 1) * hid + c];
      }
      const dn = linear(gated, 64, W("down.weight"), null, hid, d);
      for (let i = 0; i < x.length; i++) x[i] += dn[i];
    }

    x = rmsnorm(x, d, T["norm.weight"]);
    const pd = cfg.policy_dim;
    const pq = linear(x, 64, T["pq.weight"], T["pq.bias"], d, pd);
    const pk = linear(x, 64, T["pk.weight"], T["pk.bias"], d, pd);
    const policy = linear(pq, 64, pk, null, pd, 64);
    for (let i = 0; i < 4096; i++) policy[i] /= Math.sqrt(pd);
    const v1 = gelu(linear(x, 64, T["v1.weight"], T["v1.bias"], d, cfg.value_dim));
    const v2 = gelu(linear(v1, 1, T["v2.weight"], T["v2.bias"], 64 * cfg.value_dim, 64));
    return { policy, value: linear(v2, 1, T["v3.weight"], T["v3.bias"], 64, 1)[0], looks };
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
    return linear(mix, cfg.heads, T["templates.weight"], T["templates.bias"], nt, 4096);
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

/** legal: UCI moves. Returns them sorted by probability, plus the win estimate for the side to move.
 *  looks is returned in real board squares (a1 = 0), whichever side is to move. */
export function think(model, fen, legal) {
  const e = encodeFen(fen), x = e.flip ? 56 : 0;
  const { policy, value, looks } = model.forward(e.board, e.castle, e.ep);
  const mv = legal.filter((u) => u.length < 5 || u[4] === "q")
    .map((uci) => ({ uci, s: policy[(sq(uci) ^ x) * 64 + (sq(uci.slice(2)) ^ x)] }))
    .sort((a, b) => b.s - a.s);
  let z = 0;
  for (const m of mv) z += m.p = Math.exp(m.s - mv[0].s);
  for (const m of mv) m.p /= z;
  const real = e.flip ? looks.map((_, i) => looks[i ^ 56]) : looks;
  return { moves: mv, win: sigmoid(value), policy, value, looks: real };
}
