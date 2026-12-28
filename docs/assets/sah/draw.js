// Drawing helpers shared by the overview (viz.js) and the walkthrough (inside.js).
export const GLYPH = ["", "♟", "♞", "♝", "♜", "♛", "♚"], VS = "\uFE0E", FILES = "abcdefgh";
const NAMES = ["empty square", "pawn", "knight", "bishop", "rook", "queen", "king"];
export const num = (n) => n.toLocaleString("en-US");
export const pct = (x) => (x > 0 && x < 0.001 ? "<0.1" : (100 * x).toFixed(1)) + "%";
export const sqName = (i) => FILES[i & 7] + ((i >> 3) + 1), sqIdx = (s) => s.charCodeAt(0) - 97 + 8 * (s.charCodeAt(1) - 49);
// The model always sees its own side as White at the bottom. The page draws everything as on the real board instead:
// t.flip = the model plays Black, turned = Black is at the bottom of the page.
export const viewer = (flip, turned) => (i) => (turned ? i ^ 7 : i ^ 56) ^ (flip ? 56 : 0); // drawn position -> model's square
export const piece = (code, flip) => (code ? `<span class="pc ${code < 7 !== flip ? "w" : "b"}">${GLYPH[((code - 1) % 6) + 1]}${VS}</span>` : "");
export const what = (code, flip) => (code ? (code < 7 ? "its own " : "the opponent's ") + (code < 7 !== flip ? "white " : "black ") + NAMES[((code - 1) % 6) + 1] : "an empty square");
/* diverging colours that work on a light or a dark page: more opaque = larger */
export const BLUE = [42, 120, 214], ORANGE = [222, 112, 38];
export function paint(cv, data, w, h, scale) {
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d"), im = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = data[i] / scale;
    im.data.set([...(v > 0 ? BLUE : ORANGE), 255 * Math.min(1, Math.abs(v))], 4 * i);
  }
  g.putImageData(im, 0, 0);
}
export const top = (a) => { const s = Float32Array.from(a, Math.abs).sort(); return s[Math.floor(0.98 * (s.length - 1))] || 1; };
