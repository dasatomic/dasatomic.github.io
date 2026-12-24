// The game and the network's view of it, plus the glue to the WebAssembly engine. Used by the page's worker and by the tests.
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; // up, right, down, left

export class Snake {
  // body: 0 = free, k = this cell frees up in k moves (the head holds the length)
  constructor(size) {
    this.s = size; this.body = new Int16Array(size * size);
    const c = size >> 1;
    for (let i = 0; i < 4; i++) this.body[c * size + c - i] = 4 - i;
    this.x = this.y = c; this.dir = 1; this.length = 4; this.hunger = 0; this.moves = 0; this.end = null;
    this.placeApple();
  }
  placeApple() {
    const free = [];
    for (let i = 0; i < this.body.length; i++) if (!this.body[i]) free.push(i);
    this.apple = free[Math.floor(Math.random() * free.length)];
  }
  step(a) { // 0 left, 1 straight, 2 right
    const { s, body } = this;
    this.dir = (this.dir + a + 3) % 4; this.moves++;
    const x = this.x + DX[this.dir], y = this.y + DY[this.dir];
    if (x < 0 || y < 0 || x >= s || y >= s) return (this.end = "wall");
    const n = y * s + x, eat = n === this.apple;
    if (body[n] > (eat ? 0 : 1)) return (this.end = "body");
    if (eat) this.length++;
    else for (let i = 0; i < body.length; i++) if (body[i] > 0) body[i]--;
    body[n] = this.length; this.x = x; this.y = y;
    if (!eat) { if (++this.hunger >= s * s) this.end = "circling"; return this.end; }
    this.hunger = 0;
    if (this.length === s * s) { this.apple = -1; return (this.end = "won"); }
    this.placeApple();
    return null;
  }
}

const f16 = (h) => { const s = h & 32768 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };

export class Net {
  static async load(buf, wasm) { // buf: 16-bit weights; wasm: compiled module
    const n = new Net(), e = (await WebAssembly.instantiate(wasm, {})).exports;
    n.e = e; n.nf = buf.byteLength / 2 === 565123 ? 12 : 36; // two generations of the network, with 12 and 36 inputs per cell
    const h = new Uint16Array(buf), f = (p, l) => new Float32Array(e.memory.buffer, p, l), w = f(e.w(), h.length);
    for (let i = 0; i < h.length; i++) w[i] = f16(h[i]);
    e.prepare(n.nf, 4);
    n.X = f(e.x(), 400 * n.nf); n.CO = f(e.co(), 6400); n.SI = f(e.si(), 6400); n.out = f(e.out(), 3);
    return n;
  }
  // scores for left / straight / right
  run(g) {
    const { s } = g, t = s * s, { X, CO, SI, nf } = this, L = g.length;
    const fx = DX[g.dir], fy = DY[g.dir], rx = DX[(g.dir + 1) % 4], ry = DY[(g.dir + 1) % 4];
    const ox = (s - 1) * ((fx > 0) + (rx < 0)), oy = (s - 1) * ((fy > 0) + (ry < 0));
    const b = (this.b ??= new Float32Array(400)); // body on the board turned so that the snake faces up
    let head = 0, apple = -1;
    for (let r = 0, i = 0; r < s; r++) for (let c = 0; c < s; c++, i++) {
      const x = ox - r * fx + c * rx, y = oy - r * fy + c * ry, k = y * s + x;
      b[i] = g.body[k]; if (x === g.x && y === g.y) head = i; if (k === g.apple) apple = i;
    }
    const hr = Math.floor(head / s), hc = head % s, hun = g.hunger / t, old = nf === 12;
    for (let r = 0, i = 0; r < s; r++) for (let c = 0; c < s; c++, i++) {
      const p = i * nf, v = b[i];
      X[p] = +(i === head); X[p + 1] = +(v > 0); X[p + 2] = +(v === 1); X[p + 3] = v / L; X[p + 4] = Math.min(v, 32) / 32;
      if (old) {
        X[p + 5] = +(i === apple); X[p + 6] = hun; X[p + 7] = L / t;
        X[p + 8] = (2 * r) / (s - 1) - 1; X[p + 9] = (2 * c) / (s - 1) - 1; X[p + 10] = (r - hr) / (s - 1); X[p + 11] = (c - hc) / (s - 1);
      } else {
        X[p + 5] = v > 0 ? 1 / v : 0; X[p + 6] = +(i === apple); X[p + 7] = hun; X[p + 8] = L / t; X[p + 9] = Math.min(t - L, 16) / 16;
        X[p + 10] = r / 20; X[p + 11] = (s - 1 - r) / 20; X[p + 12] = c / 20; X[p + 13] = (s - 1 - c) / 20; X[p + 14] = (r - hr) / 20; X[p + 15] = (c - hc) / 20;
        for (let d = 0; d < 4; d++) { // neighbours: up, down, left, right
          const q = d === 0 ? (r ? b[i - s] : -9) : d === 1 ? (r < s - 1 ? b[i + s] : -9) : d === 2 ? (c ? b[i - 1] : -9) : c < s - 1 ? b[i + 1] : -9, o = p + 16 + 5 * d;
          X[o] = +(q < 0); X[o + 1] = +(q === 0); X[o + 2] = +(q === v + 1 && v > 0); X[o + 3] = +(q === v - 1 && q > 0); X[o + 4] = q > 0 ? (q - v) / L : 0;
        }
      }
      for (let j = 0; j < 16; j++) {
        const a = old ? (j < 8 ? r : c) * 100 ** (-(j % 8) / 8) : j < 6 ? r * 50 ** (-j / 6) : j < 12 ? c * 50 ** (-(j - 6) / 6) : v * 400 ** (-(j - 12) / 4);
        CO[i * 16 + j] = Math.cos(a); SI[i * 16 + j] = Math.sin(a);
      }
    }
    this.e.run(t, head);
    return [this.out[0], this.out[1], this.out[2]];
  }
}
export const probs = (z) => { const m = Math.max(...z), e = z.map((v) => Math.exp(v - m)), t = e[0] + e[1] + e[2]; return e.map((v) => v / t); };
