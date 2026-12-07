// Import pipeline: picture pixels → level, in three adjustable steps (grid, background, colors).
// autoSettings() picks the defaults that batch imports use as-is and the import editor starts from.
import { detectScale, buildLevel } from './pixel-art.ts';
import { fitGrid, sampleGrid } from './grid-fit.ts';
import { guessBackground, backgroundMask, backgroundCells, areaAt, isBackgroundColor, CUT } from './background.ts';
import { countColors, countEdges, reduceColors, recolor } from './palette-reduce.ts';
import type { Grid, Sampled } from './grid-fit.ts';
import type { BgCache, BgMode } from './background.ts';
import type { ReduceOptions } from './palette-reduce.ts';
import type { Level } from './types.ts';

/** A point in source pixels. */
export type Point = [number, number];
/** The background step's settings (see background.ts), with hand-picked areas as source-pixel points. */
export interface ImportBg { mode: BgMode; colors: number[]; tol: number; cut?: Point[]; keep?: Point[] }
export interface ImportSettings { grid: Grid; bg: ImportBg; colors: ReduceOptions }
/** Choices carried over from another picture (bulk imports). */
export interface ImportPrefs { bg?: Pick<ImportBg, 'mode' | 'tol' | 'colors'>; colors?: ReduceOptions }
/** How the grid was found: an exact upscale, a fitted grid, or one cell per pixel. */
export interface Detected { grid: Grid; how: 'exact' | 'fit' | 'pixels'; confidence: number }
/** Cells with the transparent margins cropped off, and where the crop starts. */
export interface Trimmed { W: number; H: number; cells: Uint32Array; x0: number; y0: number }
/** The background step's result: cropped cells, the sampled grid's mask (null when off) and the cache to reuse. */
export interface BgResult extends Trimmed { mask: Uint8Array | null; enclosed: number; cache: BgCache }

/**
 * Settings shape: {grid: {px, ox, py, oy}, bg: {mode, colors, tol, cut, keep},
 * colors: {merge, rare, max, pick, alike, alikeFirst, outlines}} (see reduceColors). bg.cut and bg.keep (optional)
 * are areas picked by hand, each as an [x, y] point in source pixels so they survive grid changes (see tapBackground).
 */
export const PIXELS: Grid = { px: 1, ox: 0, py: 1, oy: 0 };

function countColorsUpTo(px: Uint32Array, limit: number) {
  const set = new Set();
  for (let i = 0; i < px.length; i++) {
    const p = px[i]!;
    if ((p >>> 24) < 128) continue;
    set.add(p & 0xffffff);
    if (set.size > limit) break;
  }
  return set.size;
}

/**
 * Find the grid: an exact block grid first (clean upscales are never touched by noise handling), then, for images
 * with many colors (JPEG, smooth resizes), a fitted grid. Clean art with few colors is kept 1:1.
 * Returns {grid, how: 'exact'|'fit'|'pixels', confidence}.
 */
export function detectGrid(w: number, h: number, px: Uint32Array): Detected {
  const sc = detectScale(w, h, px, 0);
  if (sc.sx > 1 || sc.sy > 1) return { grid: { px: sc.sx, ox: sc.ox, py: sc.sy, oy: sc.oy }, how: 'exact', confidence: 1 };
  if (w * h > 64 && countColorsUpTo(px, 64) > 64) {
    const g = fitGrid(w, h, px);
    if (g) return { grid: { px: g.px, ox: g.ox, py: g.py, oy: g.oy }, how: 'fit', confidence: g.confidence };
  }
  return { grid: { ...PIXELS }, how: 'pixels', confidence: 1 };
}

/**
 * Default settings for a picture, plus what detection found ({detect, bgGuess}). `prefs` carries choices over from
 * another picture (bulk imports): {bg: {mode, tol, colors}, colors}. The grid is always detected per picture, and so
 * is the background color unless this picture's border gives no guess (then prefs.bg.colors are used).
 */
export function autoSettings(w: number, h: number, px: Uint32Array, prefs: ImportPrefs | null = null) {
  const detect = detectGrid(w, h, px);
  const s = sampleGrid(w, h, px, detect.grid);
  const bgGuess = guessBackground(s.W, s.H, s.cells);
  const settings: ImportSettings = {
    grid: { ...detect.grid },
    bg: { mode: 'off', colors: bgGuess, tol: 6 },
    // A fitted (noisy) grid leaves near-duplicates and specks of blended color; clean those up by default.
    // Clean art keeps every color.
    // Look-alike merging is off by default; when colors do merge, look-alikes go first, borders and saturation are kept.
    colors: { merge: detect.how === 'fit' ? 8 : 0, rare: detect.how === 'fit' ? 0.5 : 0, max: 0, pick: 'vivid',
      alike: 0, alikeFirst: true, outlines: true },
  };
  if (prefs && prefs.bg) {
    settings.bg = { mode: prefs.bg.mode, tol: prefs.bg.tol, colors: bgGuess.length ? bgGuess : [...(prefs.bg.colors || [])] };
  }
  if (prefs && prefs.colors) settings.colors = { ...prefs.colors };
  return { settings, detect, bgGuess };
}

/** Crop fully transparent rows and columns off the edges. */
export function trimGaps(W: number, H: number, cells: Uint32Array): Trimmed {
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if ((cells[y * W + x]! >>> 24) < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { W, H, cells, x0: 0, y0: 0 };
  if (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1) return { W, H, cells, x0, y0 };
  const nW = x1 - x0 + 1, nH = y1 - y0 + 1, out = new Uint32Array(nW * nH);
  for (let y = 0; y < nH; y++) out.set(cells.subarray((y + y0) * W + x0, (y + y0) * W + x0 + nW), y * nW);
  return { W: nW, H: nH, cells: out, x0, y0 };
}

/** The sampled cell under a source-pixel point (clamped to the grid), or -1 outside the picture. */
export function cellAt(sampled: Pick<Sampled, 'xs' | 'ys' | 'W'>, sx: number, sy: number) {
  const { xs, ys, W } = sampled;
  if (!(sx >= 0 && sy >= 0 && sx < (xs.at(-1) ?? 0) && sy < (ys.at(-1) ?? 0))) return -1;
  const find = (spans: Float64Array, v: number) => { for (let i = 0; i < spans.length; i += 2) if (v < spans[i + 1]!) return i / 2; return spans.length / 2 - 1; };
  return find(ys, sy) * W + find(xs, sx);
}

/** bg.cut / bg.keep points as cell indices of a sampled grid. */
function areaCells(sampled: Sampled, bg: ImportBg) {
  const at = (pts: Point[] | undefined) => (pts || []).map(([x, y]) => cellAt(sampled, x, y)).filter((i) => i >= 0);
  return { cut: at(bg.cut), keep: at(bg.keep) };
}

/**
 * Background step on a sampled grid, then crop the transparent margins (gaps at the edge are never holes).
 * Also returns the background `mask` of the sampled grid (null when off) and how many cells are `enclosed`
 * background-colored beads (see backgroundMask). `cache` (returned too) can be passed back while the sampled grid
 * and the mode, colors and tolerance stay the same (sameBgCache), so picking areas doesn't redo the whole picture.
 */
export function applyBackground(sampled: Sampled, bg: ImportBg, cache: BgCache = {}): BgResult {
  const { W, H } = sampled;
  if (bg.mode === 'off') return { ...trimGaps(W, H, sampled.cells), mask: null, enclosed: 0, cache };
  const { mask, enclosed } = backgroundMask(W, H, sampled.cells, bg, areaCells(sampled, bg), cache);
  const cells = sampled.cells.slice();
  for (let i = 0; i < cells.length; i++) if (mask[i] === CUT) cells[i] = 0;
  return { ...trimGaps(W, H, cells), mask, enclosed, cache };
}

/**
 * A tap on the picture at source pixel (sx, sy) while picking the background. Every tap flips the tapped cell
 * between bead and gap, by the smallest change that does it:
 * - a removed cell comes back: a hand-picked removal of its area is dropped, or else its area is kept by hand;
 * - a bead goes: a hand-picked keep of its area is dropped; or its color is picked when that removes it (no colors
 *   picked yet, or it touches the background at the edge, or the mode is Everywhere); or else (an enclosed area)
 *   just its area is removed by hand, leaving the colors alone. Removal turns on (Outside) if it was off.
 * `cur`: applyBackground's result for these settings ({mask, cache}), to skip recomputing them.
 * Returns the new bg settings, or null when the tap changes nothing (a gap in the picture, or outside it).
 */
export function tapBackground(sampled: Sampled, bg: ImportBg, sx: number, sy: number,
  cur: Pick<BgResult, 'mask' | 'cache'> | null = null): ImportBg | null {
  const { W, H, cells } = sampled, i = cellAt(sampled, sx, sy);
  const px = cells[i];
  if (px === undefined || (px >>> 24) < 128) return null;
  const pt: Point = [Math.round(sx * 100) / 100, Math.round(sy * 100) / 100];
  const cut = bg.cut || [], keep = bg.keep || [];
  const cache: BgCache = cur && cur.cache && cur.cache.bgc ? cur.cache : {}, bgc = cache.bgc || (cache.bgc = backgroundCells(cells, bg));
  const mask = cur && cur.mask;
  const removed = (b: ImportBg) => b.mode !== 'off' &&
    backgroundMask(W, H, cells, b, areaCells(sampled, b), sameBg(b, bg) ? cache : {}).mask[i] === CUT;
  // Hand-picked areas that hold the tapped cell
  let area: Uint8Array | null = null;
  const inArea = ([x, y]: Point) => {
    area = area || areaAt(W, H, cells, bg, i, bgc);
    const j = cellAt(sampled, x, y);
    return j >= 0 && area[j] === 1;
  };
  if (bg.mode !== 'off' && (mask ? mask[i] === CUT : removed(bg))) {
    if (cut.some(inArea)) {
      const next = { ...bg, cut: cut.filter((p) => !inArea(p)) };
      if (!removed(next)) return next;
      return { ...next, keep: [...keep, pt] };
    }
    return { ...bg, keep: [...keep, pt] };
  }
  let on = { ...bg, mode: bg.mode === 'off' ? 'edges' : bg.mode };
  if (keep.some(inArea)) {
    on = { ...on, keep: keep.filter((p) => !inArea(p)) };
    if (removed(on)) return on;
  } else if (bg.mode === 'off' && removed(on)) return on;
  const c = px & 0xffffff;
  if (!isBackgroundColor(on, c)) {
    const picked = { ...on, colors: [...on.colors, c] };
    if (!on.colors.length || removed(picked)) return picked;
  }
  return { ...on, cut: [...cut, pt] };
}

/** Do two background settings give the same backgroundMask cache (same mode, colors and tolerance)? */
export const sameBgCache = (a: ImportBg, b: ImportBg) => a.mode === b.mode && a.tol === b.tol && a.colors.length === b.colors.length &&
  a.colors.every((c, k) => c === b.colors[k]);
const sameBg = sameBgCache;

/** Colors step (W: grid width, for the outlines option): returns {cells, sourceColors, colorMap}. */
export function applyColors(cells: Uint32Array, opts: ReduceOptions, W = 0) {
  const counts = countColors(cells);
  const map = reduceColors(counts, opts, opts.outlines && W ? countEdges(cells, W) : null);
  return { cells: recolor(cells, map), sourceColors: counts.size, colorMap: map };
}

/** Run all three steps. Returns {level, sampled, cut, sourceColors}. Throws if nothing is left. */
export function processImage(w: number, h: number, px: Uint32Array, settings: ImportSettings) {
  const sampled = sampleGrid(w, h, px, settings.grid);
  const cut = applyBackground(sampled, settings.bg);
  const col = applyColors(cut.cells, settings.colors, cut.W);
  return { level: buildLevel(cut.W, cut.H, col.cells), sampled, cut, sourceColors: col.sourceColors };
}

/** Import without the editor: automatic settings (plus `prefs`, see autoSettings). Returns {level, scale, tolerant}. */
export function imageToLevel(w: number, h: number, data: Uint8Array | Uint8ClampedArray, prefs: ImportPrefs | null = null):
  { level: Level; scale: { sx: number; ox: number; sy: number; oy: number }; tolerant: boolean } {

  const px = new Uint32Array(data.buffer, data.byteOffset, w * h);
  const auto = autoSettings(w, h, px, prefs);
  const g = auto.settings.grid;
  const level = processImage(w, h, px, auto.settings).level;
  return { level, scale: { sx: g.px, ox: g.ox, sy: g.py, oy: g.oy }, tolerant: auto.detect.how === 'fit' };
}
