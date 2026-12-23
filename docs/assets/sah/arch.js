// Parameter and operation counts of a Pawn model, derived from its config.
export function arch(c) {
  const d = c.dim, L = c.layers, h = c.heads, dh = d / h, hid = Math.trunc(c.mlp_mult * d);
  const G = c.gab_hidden, nt = c.gab_templates, pd = c.policy_dim, vd = c.value_dim, inG = 64 * c.gab_pool;
  const parts = [
    ["Input embeddings", (13 + 64 + 16 + 9) * d],
    ["Attention", L * (4 * d * d + 2 * dh + d)],
    ["Feed-forward (SwiGLU)", L * (3 * d * hid + d)],
    ["Geometric attention bias", c.gab ? L * (inG * G + 3 * G + (G + 1) * h * nt + 2 * nt) + (nt + 1) * 4096 : 0],
    ["Move head", 2 * (d + 1) * pd + d], // includes the final norm
    ["Value head", (d + 1) * vd + (64 * vd + 1) * 64 + 65],
  ].filter((p) => p[1]);
  const total = parts.reduce((a, p) => a + p[1], 0);
  const macs = L * (64 * (4 * d * d + 3 * d * hid) + 2 * 4096 * d + (c.gab ? inG * G + G * h * nt + h * nt * 4096 : 0)) +
    2 * 64 * d * pd + 4096 * pd + 64 * d * vd + 64 * vd * 64 + 64;
  return { parts, total, macs, dh, hid, L, h, d };
}
