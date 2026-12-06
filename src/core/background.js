// Background removal for imports: guess the background color from the border, and turn matching cells into gaps,
// either only where they connect to the picture's edge (like a magic wand from outside) or everywhere, plus areas
// picked by hand (enclosed background to remove, or art in a background color to keep).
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

/** Is an RGB color one of the background colors (within the tolerance)? */
export const isBackgroundColor = ({ colors = [], tol = 6 }, rgb) => matcher(colors, tol)(rgb);

/** Background mask values: a bead, a gap, or a bead in a background color that is enclosed (removing it is a tap away). */
export const KEEP = 0, CUT = 1, ENCLOSED = 2;

/**
 * The area around cell i, for picking areas by hand: the 4-connected opaque cells of a background color when cell i
 * is one, else of cell i's own color (both within `tol`). Calls visit(j) for every cell in it, i included.
 */
function floodArea(W, H, cells, isBg, tol, i, visit) {
  if (i < 0 || i >= W * H || !opaque(cells[i])) return;
  const m = isBg(cells[i] & 0xffffff) ? isBg : matcher([cells[i] & 0xffffff], tol);
  const seen = new Uint8Array(W * H), stack = [i];
  seen[i] = 1;
  const push = (j) => { if (!seen[j] && opaque(cells[j]) && m(cells[j] & 0xffffff)) { seen[j] = 1; stack.push(j); } };
  while (stack.length) {
    const j = stack.pop(), x = j % W;
    visit(j);
    if (x > 0) push(j - 1);
    if (x < W - 1) push(j + 1);
    if (j >= W) push(j - W);
    if (j < W * H - W) push(j + W);
  }
}

/** The cells of the area around cell i (see floodArea) as a 0/1 Uint8Array. */
export function areaAt(W, H, cells, { colors = [], tol = 6 } = {}, i) {
  const out = new Uint8Array(W * H);
  floodArea(W, H, cells, matcher(colors, tol), tol, i, (j) => { out[j] = 1; });
  return out;
}

/**
 * Which cells are background (KEEP, CUT or ENCLOSED per cell). mode 'edges': matching cells connected (4-way, through
 * matching or already transparent cells) to the picture's border. mode 'all': every matching cell. Then the areas
 * picked by hand: `cut` and `keep` list one cell index in each area (see areaAt) to remove or keep whatever the mode
 * says. ENCLOSED marks the background-colored beads that are left. Returns {mask, enclosed} (enclosed: cell count).
 */
export function backgroundMask(W, H, cells, { mode = 'off', colors = [], tol = 6 } = {}, { cut = [], keep = [] } = {}) {
  const mask = new Uint8Array(W * H);
  if (mode === 'off') return { mask, enclosed: 0 };
  const m = matcher(colors, tol);
  if (mode === 'all') {
    for (let i = 0; i < mask.length; i++) if (opaque(cells[i]) && m(cells[i] & 0xffffff)) mask[i] = CUT;
  } else if (colors.length) {
    const stack = new Int32Array(W * H);
    let sp = 0;
    const push = (i) => { if (!mask[i] && (!opaque(cells[i]) || m(cells[i] & 0xffffff))) { mask[i] = CUT; stack[sp++] = i; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) {
      const i = stack[--sp], x = i % W, y = (i - x) / W;
      if (x > 0) push(i - 1);
      if (x < W - 1) push(i + 1);
      if (y > 0) push(i - W);
      if (y < H - 1) push(i + W);
    }
  }
  for (const i of cut) floodArea(W, H, cells, m, tol, i, (j) => { mask[j] = CUT; });
  for (const i of keep) floodArea(W, H, cells, m, tol, i, (j) => { mask[j] = ENCLOSED; }); // KEEP below, after counting
  let enclosed = 0;
  if (colors.length) {
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === ENCLOSED) mask[i] = KEEP; // kept by hand: no longer offered
      else if (!mask[i] && opaque(cells[i]) && m(cells[i] & 0xffffff)) { mask[i] = ENCLOSED; enclosed++; }
    }
  } else for (let i = 0; i < mask.length; i++) if (mask[i] === ENCLOSED) mask[i] = KEEP;
  return { mask, enclosed };
}

/** Turn background cells into gaps (see backgroundMask for `bg` and `areas`). Returns a new array. */
export function removeBackground(W, H, cells, bg = {}, areas) {
  const out = cells.slice();
  if (!bg.mode || bg.mode === 'off') return out;
  const { mask } = backgroundMask(W, H, cells, bg, areas);
  for (let i = 0; i < out.length; i++) if (mask[i] === CUT) out[i] = 0;
  return out;
}
