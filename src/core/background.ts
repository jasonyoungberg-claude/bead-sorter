// Background removal for imports: guess the background color from the border, and turn matching cells into gaps,
// either only where they connect to the picture's edge (like a magic wand from outside) or everywhere, plus areas
// picked by hand (enclosed background to remove, or art in a background color to keep).
import { toOklab } from './palette-reduce.ts';

/** Background removal: off, only where connected to the border, or every matching cell. */
export type BgMode = 'off' | 'edges' | 'all';
export const isBgMode = (x: unknown): x is BgMode => x === 'off' || x === 'edges' || x === 'all';
/** Background settings: mode, colors (0xBBGGRR) and tolerance. */
export interface BgSettings { mode?: BgMode; colors?: number[]; tol?: number }
/** Areas picked by hand, as a cell index inside each: enclosed background to cut, art to keep. */
export interface BgAreas { cut?: number[]; keep?: number[] }
/** Each cell: KEEP, CUT or ENCLOSED (background color, not connected to the edge), and how many are ENCLOSED. */
export interface BgMask { mask: Uint8Array; enclosed: number }
/** Work kept between calls while only the picked areas change: cell classes and the mask before any picks. */
export interface BgCache { bgc?: Uint8Array; base?: BgMask }

const opaque = (p: number) => (p >>> 24) >= 128;

/** Perceptual matcher: is a color within `tol` (colorDistance units) of any of `colors`? Memoized per color. */
function matcher(colors: number[], tol: number) {
  const labs = colors.map((c) => toOklab(c, [0, 0, 0])), t2 = (tol / 100) ** 2, memo = new Map<number, boolean>();
  const q: [number, number, number] = [0, 0, 0];
  let lastRgb = -1, lastR = false; // neighbouring cells mostly share a color
  return (rgb: number) => {

    if (rgb === lastRgb) return lastR;
    let r = memo.get(rgb);
    if (r !== undefined) { lastRgb = rgb; lastR = r; return r; }
    if (r !== undefined) return r;
    toOklab(rgb, q);
    r = false;
    for (const l of labs) if ((l[0] - q[0]) ** 2 + (l[1] - q[1]) ** 2 + (l[2] - q[2]) ** 2 <= t2 + 1e-12) { r = true; break; }
    if (memo.size < 1 << 16) memo.set(rgb, r);
    lastRgb = rgb; lastR = r;
    return r;
  };
}

/**
 * Guess background colors from the border cells: the most common border color (with near matches) when it covers
 * at least 40% of the border, plus a second gray when the two together look like a baked-in transparency checker.
 * Returns [] when the border is already transparent or busy.
 */
export function guessBackground(W: number, H: number, cells: ArrayLike<number>, tol = 6): number[] {
  const border: number[] = [];
  for (let x = 0; x < W; x++) { border.push(cells[x]); if (H > 1) border.push(cells[(H - 1) * W + x]); }
  for (let y = 1; y < H - 1; y++) { border.push(cells[y * W]); if (W > 1) border.push(cells[y * W + W - 1]); }
  const op = border.filter(opaque).map((p) => p & 0xffffff);
  if (op.length < border.length * 0.5) return [];
  const counts = new Map<number, number>();
  for (const c of op) counts.set(c, (counts.get(c) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 32).map((e) => e[0]);
  const cover = (cs: number[]) => { const m = matcher(cs, tol); let k = 0; for (const c of op) if (m(c)) k++; return k / border.length; };
  const first = ranked[0], c1 = cover([first]);
  // Checker: two similar grays (not, say, a white background and a black outline) covering most of the border
  const gray = (c: number) => { const l = toOklab(c); return Math.hypot(l[1], l[2]) < 0.02; };
  const same = matcher([first], tol), second = ranked.find((c) => !same(c));
  if (second !== undefined && gray(first) && gray(second) && Math.abs(toOklab(first)[0] - toOklab(second)[0]) < 0.3 &&
    cover([second]) >= 0.2 && cover([first, second]) >= 0.7) {
    return [first, second];
  }
  if (c1 < 0.4) return [];
  return [first];
}

/** Is an RGB color one of the background colors (within the tolerance)? */
export const isBackgroundColor = ({ colors = [], tol = 6 }: BgSettings, rgb: number) => matcher(colors, tol)(rgb);

/** Background mask values: a bead, a gap, or a bead in a background color that is enclosed (removing it is a tap away). */
export const KEEP = 0, CUT = 1, ENCLOSED = 2;

/**
 * Classify every cell once, so the floods below only read a typed array: 1 an opaque cell in a background color,
 * 2 transparent, 0 anything else. Reuse it while the cells, colors and tolerance stay the same.
 */
export function backgroundCells(cells: ArrayLike<number>, { colors = [], tol = 6 }: BgSettings = {}) {
  const out = new Uint8Array(cells.length), m = matcher(colors, tol), any = colors.length > 0;
  // Pictures have few colors: a small direct-mapped cache (pixel → class) answers almost every cell
  const keys = new Uint32Array(4096), vals = new Uint8Array(4096), has = new Uint8Array(4096);
  let last = -1, v = 0;
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    if (p !== last) {
      const h = Math.imul(p, 0x9e3779b1) >>> 20;
      if (has[h] && keys[h] === p) v = vals[h];
      else { v = (p >>> 24) < 128 ? 2 : any && m(p & 0xffffff) ? 1 : 0; keys[h] = p; vals[h] = v; has[h] = 1; }
      last = p;
    }
    out[i] = v;
  }
  return out;
}

/**
 * Flood the area around cell i, for picking areas by hand: the 4-connected opaque cells of a background color when
 * cell i is one, else of cell i's own color (within `tol`). `bgc` is backgroundCells(). `seen` marks visited cells
 * (shared between floods, so no area is walked twice) and `stack` is scratch space. Sets out[j] = v in the area and
 * returns how many of those cells were ENCLOSED before.
 */
function floodArea(W: number, cells: ArrayLike<number>, bgc: Uint8Array, tol: number, i: number, seen: Uint8Array,
  stack: Int32Array, out: Uint8Array, v: number) {
  const n = bgc.length;
  if (i < 0 || i >= n || seen[i] || bgc[i] === 2) return 0;
  const own = bgc[i] === 1 ? null : matcher([cells[i] & 0xffffff], tol);
  const ok = own ? (j: number) => bgc[j] === 0 && own(cells[j] & 0xffffff) : (j: number) => bgc[j] === 1;
  let sp = 0, was = 0;
  seen[i] = 1; stack[sp++] = i;
  while (sp) {
    const j = stack[--sp], x = j % W;
    if (out[j] === ENCLOSED) was++;
    out[j] = v;
    if (x > 0 && !seen[j - 1] && ok(j - 1)) { seen[j - 1] = 1; stack[sp++] = j - 1; }
    if (x < W - 1 && !seen[j + 1] && ok(j + 1)) { seen[j + 1] = 1; stack[sp++] = j + 1; }
    if (j >= W && !seen[j - W] && ok(j - W)) { seen[j - W] = 1; stack[sp++] = j - W; }
    if (j < n - W && !seen[j + W] && ok(j + W)) { seen[j + W] = 1; stack[sp++] = j + W; }
  }
  return was;
}

/** The cells of the area around cell i (see floodArea) as a 0/1 Uint8Array. */
export function areaAt(W: number, H: number, cells: ArrayLike<number>, bg: BgSettings, i: number,
  bgc: Uint8Array = backgroundCells(cells, bg)) {

  const out = new Uint8Array(W * H);
  floodArea(W, cells, bgc, bg.tol ?? 6, i, out, new Int32Array(W * H), out, 1);
  return out;
}

/**
 * The mode's mask: CUT for every background-colored cell ('all') or those connected to the border ('edges'), ENCLOSED
 * for the background-colored cells left, KEEP for the rest. Returns {mask, enclosed}.
 */
function modeMask(W: number, H: number, bgc: Uint8Array, mode: 'all' | 'edges' | 'none'): BgMask {
  const n = W * H, mask = new Uint8Array(n);
  if (mode === 'all') {
    for (let i = 0; i < n; i++) if (bgc[i] === 1) mask[i] = CUT;
  } else if (mode === 'edges') {
    const stack = new Int32Array(n);
    let sp = 0;
    const push = (i: number) => { if (!mask[i] && bgc[i]) { mask[i] = CUT; stack[sp++] = i; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) { // the hot loop: neighbours inline
      const i = stack[--sp], x = i % W;
      let j = i - 1;
      if (x > 0 && !mask[j] && bgc[j]) { mask[j] = CUT; stack[sp++] = j; }
      j = i + 1;
      if (x < W - 1 && !mask[j] && bgc[j]) { mask[j] = CUT; stack[sp++] = j; }
      j = i - W;
      if (i >= W && !mask[j] && bgc[j]) { mask[j] = CUT; stack[sp++] = j; }
      j = i + W;
      if (j < n && !mask[j] && bgc[j]) { mask[j] = CUT; stack[sp++] = j; }
    }
  }
  let enclosed = 0;
  for (let i = 0; i < n; i++) if (!mask[i] && bgc[i] === 1) { mask[i] = ENCLOSED; enclosed++; }
  return { mask, enclosed };
}

/**
 * Which cells are background (KEEP, CUT or ENCLOSED per cell). mode 'edges': matching cells connected (4-way, through
 * matching or already transparent cells) to the picture's border. mode 'all': every matching cell. Then the areas
 * picked by hand: `cut` and `keep` list one cell index in each area (see areaAt) to remove or keep whatever the mode
 * says. ENCLOSED marks the background-colored beads that are left. Returns {mask, enclosed} (enclosed: cell count).
 * `cache`: an object kept by the caller while the cells, mode, colors and tolerance stay the same; it keeps the
 * per-cell classes (bgc) and the mode's mask (base), so picking areas only redoes the areas.
 */
export function backgroundMask(W: number, H: number, cells: ArrayLike<number>, bg: BgSettings = {},
  { cut = [], keep = [] }: BgAreas = {}, cache: BgCache = {}): BgMask {
  const n = W * H;
  if (!bg.mode || bg.mode === 'off') return { mask: new Uint8Array(n), enclosed: 0 };
  const tol = bg.tol ?? 6, hasColors = !!(bg.colors && bg.colors.length);
  const bgc = cache.bgc || (cache.bgc = backgroundCells(cells, bg));
  if (!cache.base) cache.base = modeMask(W, H, bgc, bg.mode === 'all' ? 'all' : hasColors ? 'edges' : 'none');
  const mask = cache.base.mask.slice();
  let enclosed = cache.base.enclosed;
  if (cut.length || keep.length) { // only the picked areas change: work proportional to them
    const stack = new Int32Array(n);
    let seen = new Uint8Array(n);
    for (const i of cut) enclosed -= floodArea(W, cells, bgc, tol, i, seen, stack, mask, CUT);
    if (keep.length && cut.length) seen = new Uint8Array(n);
    for (const i of keep) enclosed -= floodArea(W, cells, bgc, tol, i, seen, stack, mask, KEEP);
  }
  return { mask, enclosed };
}

/** Turn background cells into gaps (see backgroundMask for `bg` and `areas`). Returns a new array. */
export function removeBackground(W: number, H: number, cells: Uint32Array, bg: BgSettings = {}, areas?: BgAreas) {

  const out = cells.slice();
  if (!bg.mode || bg.mode === 'off') return out;
  const { mask } = backgroundMask(W, H, cells, bg, areas);
  for (let i = 0; i < out.length; i++) if (mask[i] === CUT) out[i] = 0;
  return out;
}
