// Parameter and operation counts of a Pawn model, derived from its config.
export function arch(c, hasValue = true) {
  const d = c.dim, L = c.layers, h = c.heads, dh = d / h, hid = Math.trunc(c.mlp_mult * d), loops = c.loops || 1, passes = L * loops;
  const G = c.gab_hidden, nt = c.gab_templates, pd = c.policy_dim, vd = c.value_dim, inG = 64 * c.gab_pool;
  const bank = c.gab_rel ? 225 : 4096;
  const parts = [
    ["Input embeddings", (13 + 64 + 16 + 9) * d],
    ["Attention", L * (4 * d * d + 2 * dh + d)],
    ["Feed-forward (SwiGLU)", L * (3 * d * hid + d)],
    ["Geometric attention bias", c.gab ? L * (inG * G + 3 * G + (G + 1) * h * nt + 2 * nt) + (c.gab_rel ? nt : nt + 1) * bank : 0],
    ["Per-pass adjustments", loops > 1 ? passes * 4 * d : 0],
    ["Move head", 2 * (d + 1) * pd + d], // includes the final norm
    ["Value head", hasValue ? (d + 1) * vd + (64 * vd + 1) * 64 + 65 : 0],
  ].filter((p) => p[1]);
  const total = parts.reduce((a, p) => a + p[1], 0);
  const macs = passes * (64 * (4 * d * d + 3 * d * hid) + 2 * 4096 * d + (c.gab ? inG * G + G * h * nt + h * nt * bank : 0)) +
    2 * 64 * d * pd + 4096 * pd + (hasValue ? 64 * d * vd + 64 * vd * 64 + 64 : 0);
  return { parts, total, macs, dh, hid, L, h, d, loops, passes };
}
