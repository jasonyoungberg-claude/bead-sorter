// Pixelize pipeline (prototype import, see the import research doc): picture → cells (recovered pixel-art grid, or
// a resampled drawing or flattened photo) → background mask → palette tree (OKLab clusters, look-alikes merged or
// separated by memory distance) → cell colors (votes, Potts smoothing, checkerboard mixing) → trimmed level and play
// metrics. createPixelizer() keeps each stage, so changing a later setting doesn't redo the earlier stages.
import { detectGrid } from './grid.ts';
import { gridCells, pixelCells, resample, flatten, blockCells } from './cells.ts';
import type { Work } from './cells.ts';
import { removeBlends, backgroundMask } from './cleanup.ts';
import { buildPalette, stepAt, maxValid, autoSize } from './palette.ts';
import type { PaletteTree } from './palette.ts';
import { vote, smooth, checkerPairs, expandChecker, contrast } from './assign.ts';
import { playMetrics } from './metrics.ts';
import type { Cells, Grid, PixelizeOptions, PixelizeResult, PixRoute, Tap } from './types.ts';
import type { Level } from '../types.ts';

/** What the picture looks like before any setting: its pixel grid if it has one, and the route that fits it. */
export interface Analysis { readonly w: number; readonly h: number; readonly grid: Grid | null; readonly autoRoute: PixRoute }

const SMOOTH: Record<PixRoute, number> = { pixel: 0, flat: 0.15, photo: 0.35 };
const BEADS = { flat: 4096, photo: 2500 };   // automatic board size, in beads
const MAX_NATIVE = 2048 * 2048;              // pixel art at its own size up to this many pixels
const MAX_WIDTH = 256;
const KEEP = 0.15;                           // a cell this far (OKLab) from all its neighbors is detail: never smoothed

/** Find the grid and guess the route: pixel art (a grid, or a small picture with few colors), a flat drawing (most
 * pixels in a few dozen coarse color bins) or a photo. */
export function analyze(w: number, h: number, rgba: ArrayLike<number>): Analysis {
  const grid = detectGrid(w, h, rgba);
  if (grid) return { w, h, grid, autoRoute: 'pixel' };
  const exact = new Set<number>(), hist = new Uint32Array(32768);
  let opaque = 0;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    if (rgba[p + 3] < 128) continue;
    opaque++;
    if (exact.size <= 256) exact.add((rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2]);
    hist[((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3)]++;
  }
  if (opaque && exact.size <= 256 && w * h <= 512 * 512) return { w, h, grid: null, autoRoute: 'pixel' };
  const counts = Array.from(hist).filter((c) => c > 0).sort((a, b) => b - a);
  let acc = 0, bins = 0;
  for (const c of counts) { if (acc >= opaque * 0.95) break; acc += c; bins++; }
  return { w, h, grid: null, autoRoute: bins <= 96 ? 'flat' : 'photo' };
}

/** Automatic board width for a drawing or photo: about BEADS beads at the picture's aspect ratio. */
export function autoWidth(route: 'flat' | 'photo', w: number, h: number) {
  return clampWidth(Math.round(Math.sqrt(BEADS[route] * w / h)), w);
}
const clampWidth = (W: number, w: number) => Math.max(4, Math.min(W, MAX_WIDTH, w));

/** Sort key that orders bead colors like a rainbow: grays first by lightness, then 24 hue steps, then lightness. */
function hueKey(L: number, a: number, b: number) {
  if (Math.hypot(a, b) < 0.03) return L;
  const hue = (Math.atan2(b, a) + 2 * Math.PI) % (2 * Math.PI);
  return 1 + Math.floor(hue / (2 * Math.PI) * 24) + L * 0.999;
}

/** The trimmed level of a full grid of labels (0 = gap). */
function trim(labels: Uint16Array, W: number, H: number, palette: Uint8Array): Level {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (labels[y * W + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) throw new Error('No beads left: the whole picture is background');
  const w = x1 - x0 + 1, h = y1 - y0 + 1, target = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) target[y * w + x] = labels[(y + y0) * W + x + x0];
  return { w, h, palette, target };
}

interface CellStage { key: string; route: PixRoute; grid: Grid | null; cells: Cells; work: Work | null; f: number; width: number }
interface MaskStage { key: string; use: Uint8Array; weight: Float32Array; keep: Uint8Array }
interface TreeStage { key: string; tree: PaletteTree }

/** A pipeline for one picture that remembers its stages between runs. */
export function createPixelizer(w: number, h: number, rgba: ArrayLike<number>) {
  const analysis = analyze(w, h, rgba);
  let cs: CellStage | null = null, ms: MaskStage | null = null, ts: TreeStage | null = null;

  function cellStage(route: PixRoute, width: number | null): CellStage {
    let grid = route === 'pixel' ? analysis.grid : null;
    if (route === 'pixel' && !grid && w * h > MAX_NATIVE) route = 'flat';
    const W = route === 'pixel' ? (grid ? grid.xs.length - 1 : w) : clampWidth(width ?? autoWidth(route as 'flat' | 'photo', w, h), w);
    const key = `${route}|${W}`;
    if (cs && cs.key === key) return cs;
    if (route === 'pixel') {
      const cells = removeBlends(grid ? gridCells(w, rgba, grid) : pixelCells(w, h, rgba));
      return { key, route, grid, cells, work: null, f: 1, width: W };
    }
    grid = null;
    const H = Math.max(1, Math.round(W * h / w)), f = Math.max(1, Math.min(6, Math.floor(Math.min(w / W, h / H))));
    let work = resample(w, h, rgba, W * f, H * f);
    if (route === 'photo') work = flatten(work);
    return { key, route, grid, cells: blockCells(work, f), work, f, width: W };
  }

  /** The cell of the full grid under a tap, or −1. */
  function tapCell(stage: CellStage, t: Tap) {
    const { W, H } = stage.cells, x = t.fx * w, y = t.fy * h;
    let cx: number, cy: number;
    if (stage.grid) {
      const { xs, ys } = stage.grid;
      cx = -1; cy = -1;
      for (let i = 0; i < W; i++) if (x >= xs[i]! && x < xs[i + 1]!) cx = i;
      for (let i = 0; i < H; i++) if (y >= ys[i]! && y < ys[i + 1]!) cy = i;
    } else { cx = Math.floor(t.fx * W); cy = Math.floor(t.fy * H); }
    return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx;
  }

  function run(o: PixelizeOptions): PixelizeResult {
    const stage = cs = cellStage(o.route === 'auto' ? analysis.autoRoute : o.route, o.width);
    const { route, cells } = stage, { W, H } = cells, n = W * H;

    const mkey = `${stage.key}|${o.background}|${JSON.stringify(o.taps)}`;
    if (!ms || ms.key !== mkey) {
      const mask = backgroundMask(cells, o.background, o.taps.map((t) => tapCell(stage, t)));
      const use = new Uint8Array(n);
      for (let i = 0; i < n; i++) use[i] = cells.opaque[i]! && !mask[i] ? 1 : 0;
      const c4 = contrast(cells.lab, W, H, use, true), c8 = contrast(cells.lab, W, H, use, false);
      const weight = new Float32Array(n), keep = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        weight[i] = 0.3 + 0.7 * Math.min(1, Math.sqrt(c4.max[i]!) / 0.15);
        keep[i] = c8.min[i]! > KEEP * KEEP && c8.min[i]! < Infinity ? 1 : 0;
      }
      ms = { key: mkey, use, weight, keep };
    }
    const { use, weight, keep } = ms;

    const tkey = `${mkey}|${o.distinct}|${o.vision}`;
    if (!ts || ts.key !== tkey) {
      ts = { key: tkey, tree: buildPalette(cells.lab, cells.rgb, weight, use,
        { distinct: o.distinct, vision: o.vision, mean: route === 'photo', start: route === 'pixel' ? 256 : 128 }) };
    }
    const { tree } = ts, maxColors = maxValid(tree);
    if (!maxColors) throw new Error('No beads left: the whole picture is background');
    const autoColors = autoSize(tree, route === 'photo' ? { kind: 'error', rmse: 0.035, min: 6, cap: 32 }
      : { kind: 'detail', step: 2e-5, cap: route === 'pixel' ? 64 : 48 });
    const step = stepAt(tree, Math.max(1, Math.min(o.colors ?? autoColors, maxColors)))!, k = step.k;

    const strength = o.smooth ?? SMOOTH[route], blend = route !== 'pixel' && (o.blend ?? route === 'photo');
    const mix = blend ? checkerPairs(step.lab, k) : null, pal = mix ? mix.ext : step.lab, kk = mix ? k + mix.pairs.length : k;
    let labels: Int32Array;
    if (route === 'pixel' || !stage.work) {
      labels = new Int32Array(n).fill(-1);
      for (let i = 0; i < n; i++) if (use[i]) labels[i] = step.map[tree.clusterOf[tree.bucketOf[i]!]!]!;
    } else {
      const gap = new Uint8Array(n);
      for (let i = 0; i < n; i++) gap[i] = use[i] ? 0 : 1;
      labels = vote(stage.work, stage.f, W, H, pal, kk, gap);
    }
    if (strength > 0) smooth(labels, W, H, cells.lab, pal, 2 * strength, keep);
    if (mix) expandChecker(labels, W, H, k, mix.pairs, cells.lab, step.lab);

    // Keep the colors in use, ordered like a rainbow.
    const count = new Uint32Array(k);
    for (let i = 0; i < n; i++) if (labels[i]! >= 0) count[labels[i]!]!++;
    const order = [...Array(k).keys()].filter((c) => count[c]! > 0)
      .sort((a, b) => hueKey(step.lab[a * 3]!, step.lab[a * 3 + 1]!, step.lab[a * 3 + 2]!) - hueKey(step.lab[b * 3]!, step.lab[b * 3 + 1]!, step.lab[b * 3 + 2]!));
    const rank = new Int32Array(k), palette = new Uint8Array(order.length * 3), palLab = new Float32Array(order.length * 3);
    order.forEach((c, r) => {
      rank[c] = r + 1;
      for (let j = 0; j < 3; j++) { palette[r * 3 + j] = step.rgb[c * 3 + j]!; palLab[r * 3 + j] = step.lab[c * 3 + j]!; }
    });
    const full = new Uint16Array(n);
    for (let i = 0; i < n; i++) if (labels[i]! >= 0) full[i] = rank[labels[i]!]!;
    const level = trim(full, W, H, palette);
    const grid = stage.grid;
    return {
      level, route, autoRoute: analysis.autoRoute, grid, W, H, labels: full, palette, width: stage.width,
      colors: order.length, autoColors, maxColors, smooth: strength, blend,
      metrics: playMetrics(full, W, H, palette, palLab, cells.lab, o.vision),
      tapAt: (x, y) => grid
        ? { fx: (grid.xs[x]! + grid.xs[x + 1]!) / 2 / w, fy: (grid.ys[y]! + grid.ys[y + 1]!) / 2 / h }
        : { fx: (x + 0.5) / W, fy: (y + 0.5) / H },
    };
  }

  return { analysis, run };
}

/** One run with fresh stages. */
export const pixelize = (w: number, h: number, rgba: ArrayLike<number>, o: PixelizeOptions) => createPixelizer(w, h, rgba).run(o);
