// Background removal for imports: guess the background color from the border, and turn matching cells into gaps,
// either only where they connect to the picture's edge (like a magic wand from outside) or everywhere.
import { toOklab } from './palette-reduce.js';

const opaque = (p) => (p >>> 24) >= 128;

/** Perceptual matcher: is a color within `tol` (colorDistance units) of any of `colors`? Memoized per color. */
function matcher(colors, tol) {
  const labs = colors.map((c) => toOklab(c, [0, 0, 0])), t2 = (tol / 100) ** 2, memo = new Map(), q = [0, 0, 0];
  return (rgb) => {
    let r = memo.get(rgb);
    if (r !== undefined) return r;
    toOklab(rgb, q);
    r = false;
    for (const l of labs) if ((l[0] - q[0]) ** 2 + (l[1] - q[1]) ** 2 + (l[2] - q[2]) ** 2 <= t2 + 1e-12) { r = true; break; }
    if (memo.size < 1 << 16) memo.set(rgb, r);
    return r;
  };
}

/**
 * Guess background colors from the border cells: the most common border color (with near matches) when it covers
 * at least 40% of the border, plus a second gray when the two together look like a baked-in transparency checker.
 * Returns [] when the border is already transparent or busy.
 */
export function guessBackground(W, H, cells, tol = 6) {
  const border = [];
  for (let x = 0; x < W; x++) { border.push(cells[x]); if (H > 1) border.push(cells[(H - 1) * W + x]); }
  for (let y = 1; y < H - 1; y++) { border.push(cells[y * W]); if (W > 1) border.push(cells[y * W + W - 1]); }
  const op = border.filter(opaque).map((p) => p & 0xffffff);
  if (op.length < border.length * 0.5) return [];
  const counts = new Map();
  for (const c of op) counts.set(c, (counts.get(c) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 32).map((e) => e[0]);
  const cover = (cs) => { const m = matcher(cs, tol); let k = 0; for (const c of op) if (m(c)) k++; return k / border.length; };
  const first = ranked[0], c1 = cover([first]);
  // Checker: two similar grays (not, say, a white background and a black outline) covering most of the border
  const gray = (c) => { const l = toOklab(c); return Math.hypot(l[1], l[2]) < 0.02; };
  const same = matcher([first], tol), second = ranked.find((c) => !same(c));
  if (second !== undefined && gray(first) && gray(second) && Math.abs(toOklab(first)[0] - toOklab(second)[0]) < 0.3 &&
    cover([second]) >= 0.2 && cover([first, second]) >= 0.7) {
    return [first, second];
  }
  if (c1 < 0.4) return [];
  return [first];
}

/**
 * Turn background cells into gaps. mode 'edges': only cells connected (4-way, through matching or already
 * transparent cells) to the picture's border. mode 'all': every matching cell. Returns a new array.
 */
export function removeBackground(W, H, cells, { mode = 'off', colors = [], tol = 6 } = {}) {
  const out = cells.slice();
  if (mode === 'off' || !colors.length) return out;
  const m = matcher(colors, tol);
  const hit = (i) => !opaque(cells[i]) || m(cells[i] & 0xffffff);
  if (mode === 'all') {
    for (let i = 0; i < out.length; i++) if (opaque(out[i]) && m(out[i] & 0xffffff)) out[i] = 0;
    return out;
  }
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  let sp = 0;
  const push = (i) => { if (!seen[i] && hit(i)) { seen[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp) {
    const i = stack[--sp], x = i % W, y = (i - x) / W;
    out[i] = 0;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  return out;
}
