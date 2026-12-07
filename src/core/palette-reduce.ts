// Palette reduction for imports: merge colors that look alike and cap the number of colors.
// Works in OKLab (perceptual: equal distances look about equally different) with agglomerative clustering, and can
// use memory distance (core/memory-distance.ts) to merge colors players would mix up in play.
// Colors are 0xBBGGRR ints (the low 24 bits of an ABGR pixel).
import { seen, memoryDistance, confusion } from './memory-distance.ts';
import type { Seen } from './memory-distance.ts';
import type { Triple } from './types.ts';

/** Shared borders: color → neighbor color → number of cell edges between them (countEdges). */
export type Edges = Map<number, Map<number, number>>;
/** How a merged color shows: its members' average, that average with their saturation, or the most common member. */
export type ColorPick = 'mean' | 'vivid' | 'common';
export const isColorPick = (x: unknown): x is ColorPick => x === 'mean' || x === 'vivid' || x === 'common';
/** Options of reduceColors; see there. */
export interface ReduceOptions {
  merge?: number; rare?: number; max?: number; pick?: ColorPick; alike?: number; alikeFirst?: boolean; outlines?: boolean;
}

const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const LIN = Float64Array.from({ length: 256 }, (_, i) => lin(i));
const gam = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
};

/** sRGB (0xBBGGRR) → OKLab [L, a, b] (Björn Ottosson, 2020). */
export function toOklab(rgb: number, out: Triple = [0, 0, 0]): Triple {
  const r = LIN[rgb & 255], g = LIN[(rgb >>> 8) & 255], b = LIN[(rgb >>> 16) & 255];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}

/** OKLab → sRGB (0xBBGGRR), clamped. */
export function fromOklab(L: number, A: number, B: number) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  const r = gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const b = gam(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  return (b << 16) | (g << 8) | r;
}

/** Perceptual distance between two colors, ×100 (about 2 is barely visible, 10+ is clearly different). */
export function colorDistance(a: number, b: number) {
  const p = toOklab(a), q = toOklab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100;
}

const MAX_START = 2048; // larger inputs (photos) are pre-bucketed so clustering stays fast

/**
 * How many cell edges each pair of colors shares in a grid (4-neighbors; transparent cells skipped):
 * Map from color → Map from neighbor color → count, both ways. Feeds the `outlines` option of reduceColors.
 */
export function countEdges(cells: ArrayLike<number>, W: number): Edges {
  const out: Edges = new Map(), H = cells.length / W;
  const add = (a: number, b: number) => { let m = out.get(a); if (!m) out.set(a, (m = new Map())); m.set(b, (m.get(b) || 0) + 1); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = cells[y * W + x];
    if ((p >>> 24) < 128) continue;
    const a = p & 0xffffff;
    for (const q of [x + 1 < W ? cells[y * W + x + 1] : 0, y + 1 < H ? cells[(y + 1) * W + x] : 0]) {
      if ((q >>> 24) < 128 || (q & 0xffffff) === a) continue;
      add(a, q & 0xffffff); add(q & 0xffffff, a);
    }
  }
  return out;
}

/** Unique opaque colors of a cell grid with their counts. */
export function countColors(cells: ArrayLike<number>) {
  const map = new Map<number, number>();
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    if ((p >>> 24) < 128) continue;
    const c = p & 0xffffff;
    map.set(c, (map.get(c) || 0) + 1);
  }
  return map;
}

/**
 * Cluster colors. Up to four passes over the same agglomerative merge loop:
 *  0. "alike": while two groups are closer than `alike` in memory distance (players would mix them up in play), merge
 *     them.
 *  1. "merge": while the two closest groups are nearer than `merge` (same units as colorDistance), merge them.
 *  2. "rare": groups covering less than `rare` percent of all cells join their nearest group (compression specks
 *     and blended edge pixels are rare; real details are usually rare *and* clearly different, so set it low).
 *  3. "max": while there are more than `max` groups, merge the pair with the lowest Ward cost
 *     (n1·n2/(n1+n2)·d², the increase in total squared error), so rare colors fold into close common ones first
 *     and big distinct areas keep their own color.
 *     `alikeFirst`: look-alikes are cheaper to merge (the cost shrinks by up to 90% with their chance of a mix-up).
 *     `outlines` (needs `edges` from countEdges): merging two colors that share a long border costs more, so thin
 *     outlines, eyes and highlights between big areas survive.
 * Each group is shown as the count-weighted OKLab average of its members (`pick: 'mean'`, the default), as that average
 * with its members' mean saturation (`pick: 'vivid'`, so merged colors don't turn grayer than their members), or as its
 * most common member (`pick: 'common'`, keeps the artist's exact colors). A color that merged with nothing stays as it is.
 * Returns a Map from every input color to its output color.
 */
export function reduceColors(counts: Map<number, number>, { merge = 0, rare = 0, max = 0, pick = 'mean', alike = 0,
  alikeFirst = false, outlines = false }: ReduceOptions = {}, edges: Edges | null = null) {
  const out = new Map<number, number>();
  let colors = [...counts.keys()];
  if (!colors.length) return out;
  if (merge <= 0 && rare <= 0 && alike <= 0 && (!max || colors.length <= max)) { for (const c of colors) out.set(c, c); return out; }

  // Pre-bucket by dropping low bits until few enough groups remain (only matters for photo-like inputs).
  let groupOf: Map<number, number> | null = null, bits = 8;
  while (colors.length > MAX_START && bits > 2) {
    bits--;
    const mask = (0xff << (8 - bits)) & 0xff, m = mask | (mask << 8) | (mask << 16);
    const keys = new Map<number, number>();
    groupOf = new Map();
    for (const c of counts.keys()) {
      const k = c & m;
      let g = keys.get(k);
      if (g === undefined) { g = keys.size; keys.set(k, g); }
      groupOf.set(c, g);
    }
    if (keys.size <= MAX_START) break;
  }
  const n0 = groupOf ? new Set(groupOf.values()).size : colors.length;
  const n = new Float64Array(n0), L = new Float64Array(n0), A = new Float64Array(n0), B = new Float64Array(n0);
  const Cm = new Float64Array(n0); // mean chroma (for pick 'vivid')
  const best = new Int32Array(n0).fill(-1), bestN = new Float64Array(n0);
  const lab: Triple = [0, 0, 0];
  const idx = new Map<number, number>();
  colors.forEach((c, i) => {
    const g = groupOf ? groupOf.get(c)! : i, k = counts.get(c)!;
    toOklab(c, lab);
    n[g] += k; L[g] += lab[0] * k; A[g] += lab[1] * k; B[g] += lab[2] * k; Cm[g] += Math.hypot(lab[1], lab[2]) * k;
    if (k > bestN[g]) { bestN[g] = k; best[g] = c; }
    idx.set(c, g);
  });
  for (let g = 0; g < n0; g++) { L[g] /= n[g]; A[g] /= n[g]; B[g] /= n[g]; Cm[g] /= n[g]; }
  // The color a group shows as: its most common member until it merges (or with pick 'common'), else its average.
  const shown = (g: number) => {
    if (pick === 'common' || n[g] <= bestN[g]) return best[g];
    if (pick !== 'vivid') return fromOklab(L[g], A[g], B[g]);
    const c = Math.hypot(A[g], B[g]), k = c > 1e-9 ? Cm[g] / c : 1;
    return fromOklab(L[g], A[g] * k, B[g] * k);
  };
  // Memory distance between groups, from the color each one shows as (cached per group, cleared when it merges).
  const memo = new Array<Seen | null>(n0).fill(null);
  const look = (g: number) =>
    memo[g] || (memo[g] = ((c: number) => seen(c & 255, (c >>> 8) & 255, (c >>> 16) & 255))(shown(g)));
  const mem = (i: number, j: number) => memoryDistance(look(i), look(j));
  // Shared borders between groups (for outlines).
  const E = outlines && edges ? Array.from({ length: n0 }, () => new Map<number, number>()) : null;
  if (E) for (const [a, m] of edges!) {
    const ga = idx.get(a);
    if (ga === undefined) continue;
    for (const [b, k] of m) { const gb = idx.get(b); if (gb !== undefined && gb !== ga) E[ga].set(gb, (E[ga].get(gb) || 0) + k); }
  }

  // Union-find parent for the merge tree
  const parent = Int32Array.from({ length: n0 }, (_, i) => i);
  const root = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const alive = new Uint8Array(n0).fill(1);
  let live = n0;
  const nn = new Int32Array(n0), nd = new Float64Array(n0);
  const d2 = (i: number, j: number) => (L[i] - L[j]) ** 2 + (A[i] - A[j]) ** 2 + (B[i] - B[j]) ** 2;
  let mode: 'near' | 'alike' | 'ward' = 'near'; // 'near': OKLab distance, 'alike': memory distance, 'ward': cost of a merge for max colors
  const cost = (i: number, j: number) => {
    if (mode === 'near') return d2(i, j);
    if (mode === 'alike') return mem(i, j);
    const dd = d2(i, j);
    let c = n[i] * n[j] / (n[i] + n[j]) * dd;
    if (alikeFirst) c *= 1 - 0.9 * confusion(mem(i, j));
    if (E) c += (E[i].get(j) || 0) * dd;
    return c;
  };
  const findNN = (i: number) => {
    let bj = -1, bd = Infinity;
    for (let j = 0; j < n0; j++) if (j !== i && alive[j]) { const d = cost(i, j); if (d < bd) { bd = d; bj = j; } }
    nn[i] = bj; nd[i] = bd;
  };
  const combine = (i: number, j: number) => { // j joins i
    const t = n[i] + n[j];
    L[i] = (L[i] * n[i] + L[j] * n[j]) / t; A[i] = (A[i] * n[i] + A[j] * n[j]) / t; B[i] = (B[i] * n[i] + B[j] * n[j]) / t;
    Cm[i] = (Cm[i] * n[i] + Cm[j] * n[j]) / t;
    n[i] = t; alive[j] = 0; parent[j] = i; live--;
    if (bestN[j] > bestN[i]) { bestN[i] = bestN[j]; best[i] = best[j]; }
    memo[i] = null;
    if (E) {
      for (const [k, c] of E[j]) { if (k === i) continue; E[i].set(k, (E[i].get(k) || 0) + c); E[k].delete(j); E[k].set(i, (E[k].get(i) || 0) + c); }
      E[i].delete(j); E[j].clear();
    }
  };
  const doMerge = (i: number, j: number) => {
    combine(i, j);
    findNN(i);
    for (let k = 0; k < n0; k++) {
      if (!alive[k] || k === i) continue;
      if (nn[k] === i || nn[k] === j) findNN(k);
      else { const d = cost(k, i); if (d < nd[k]) { nd[k] = d; nn[k] = i; } }
    }
  };
  const run = (stop: (i: number, j: number) => boolean) => {
    for (let i = 0; i < n0; i++) if (alive[i]) findNN(i);
    while (live > 1) {
      let bi = -1, bd = Infinity;
      for (let i = 0; i < n0; i++) if (alive[i] && nd[i] < bd) { bd = nd[i]; bi = i; }
      if (bi < 0 || stop(bi, nn[bi])) break;
      doMerge(bi, nn[bi]);
    }
  };
  if (alike > 0) { mode = 'alike'; run((i, j) => mem(i, j) >= alike); mode = 'near'; }
  if (merge > 0) { const t = (merge / 100) ** 2; run((i, j) => d2(i, j) >= t); }
  if (rare > 0) {
    let total = 0;
    for (let g = 0; g < n0; g++) if (alive[g]) total += n[g];
    const minN = total * rare / 100;
    for (;;) {
      let si = -1;
      for (let i = 0; i < n0; i++) if (alive[i] && (si < 0 || n[i] < n[si])) si = i;
      if (live <= 1 || n[si] >= minN) break;
      let bj = -1, bd = Infinity;
      for (let j = 0; j < n0; j++) if (j !== si && alive[j]) { const d = d2(si, j); if (d < bd) { bd = d; bj = j; } }
      combine(bj, si);
    }
  }
  if (max > 0 && live > max) { mode = 'ward'; run(() => live <= max); }

  for (const c of colors) out.set(c, shown(root(idx.get(c)!)));
  return out;
}

/** Apply a color map to a cell grid (alpha kept, so gaps stay gaps). */
export function recolor(cells: ArrayLike<number>, map: Map<number, number>) {
  const out = new Uint32Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    out[i] = (p >>> 24) < 128 ? 0 : (0xff000000 | map.get(p & 0xffffff)!) >>> 0;

  }
  return out;
}
