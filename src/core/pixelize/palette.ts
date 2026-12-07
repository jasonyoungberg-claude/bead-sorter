// Palette for the pixelize pipeline. Cell colors go into fine OKLab buckets (importance-weighted), are clustered to
// at most `start` colors (k-means seeded at the heaviest, then farthest-weighted buckets), and are merged pair by pair
// by Ward cost (the error a merge adds). Pairs the player would mix up (memory distance under `distinct`) merge first,
// unless both are heavy: then their lightness is pushed apart, the cheapest way to make them distinct. Every palette
// size along the way is kept, so the Colors slider only picks a step.
import { seen, memoryDistance } from '../memory-distance.ts';
import type { Seen, Vision } from '../memory-distance.ts';
import { LIN, linToLab, labToRgb, dist2 } from './oklab.ts';

/** One palette size: its colors (OKLab and sRGB), the mean squared error, whether every pair clears the memory
 * distance, the Ward cost of the merge that leads to the next smaller size, and initial cluster → color index. */
export interface PaletteStep {
  readonly k: number;
  readonly mse: number;
  readonly valid: boolean;
  readonly next: number;
  readonly lab: Float32Array;
  readonly rgb: Uint8Array;
  readonly map: Int32Array;
}

export interface PaletteTree {
  /** Steps by size (index = k); missing sizes are undefined. */
  readonly steps: (PaletteStep | undefined)[];
  /** Per cell: its bucket, or −1 for cells left out. */
  readonly bucketOf: Int32Array;
  /** Per bucket: its initial cluster. */
  readonly clusterOf: Int32Array;
}

export interface PaletteOptions {
  readonly distinct: number;
  readonly vision: Vision;
  /** Bead colors as cluster means with a 10% chroma boost (photos), instead of the most common color (pixel art). */
  readonly mean: boolean;
  /** Most clusters before merging. */
  readonly start: number;
}

const HEAVY = 0.03;     // a color with this share of the weight is worth separating rather than merging
const MAX_SHIFT = 0.06; // most lightness each color of a pair may move (OKLab L) to become distinct
const APART = 0.05;     // only colors at least this far apart (OKLab) are separated: closer ones are one color's noise

/** Build the merge tree from cells (`use` = 1 for cells that become beads). */
export function buildPalette(lab: Float32Array, rgb: Uint8Array, weight: Float32Array, use: Uint8Array, o: PaletteOptions): PaletteTree {
  const n = use.length, bucketOf = new Int32Array(n).fill(-1), keys = new Map<number, number>();
  const bw: number[] = [], bc: number[] = [], bL: number[] = [], bA: number[] = [], bB: number[] = [];
  const br: number[] = [], bg: number[] = [], bb: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!use[i]) continue;
    const L = lab[i * 3], A = lab[i * 3 + 1], B = lab[i * 3 + 2], w = weight[i];
    const key = Math.round(L * 100) * 1e6 + (Math.round(A * 100) + 500) * 1e3 + Math.round(B * 100) + 500;
    let b = keys.get(key);
    if (b === undefined) { b = bw.length; keys.set(key, b); bw.push(0); bc.push(0); bL.push(0); bA.push(0); bB.push(0); br.push(0); bg.push(0); bb.push(0); }
    bucketOf[i] = b;
    bw[b] += w; bc[b]++; bL[b] += w * L; bA[b] += w * A; bB[b] += w * B;
    br[b] += w * LIN[rgb[i * 3]]; bg[b] += w * LIN[rgb[i * 3 + 1]]; bb[b] += w * LIN[rgb[i * 3 + 2]];
  }
  const U = bw.length, bm = new Float64Array(U * 3);
  for (let b = 0; b < U; b++) { bm[b * 3] = bL[b] / bw[b]; bm[b * 3 + 1] = bA[b] / bw[b]; bm[b * 3 + 2] = bB[b] / bw[b]; }
  const clusterOf = kmeans(bm, bw, Math.min(U, o.start));
  const K0 = U ? Math.max(...clusterOf) + 1 : 0;

  // Cluster sums: weight, count, OKLab, linear RGB; the most common bucket; lightness shift.
  const cw = new Float64Array(K0), cc = new Float64Array(K0), cs = new Float64Array(K0 * 6), med = new Int32Array(K0).fill(-1);
  const shift = new Float64Array(K0), alive = new Uint8Array(K0).fill(1), owner = new Int32Array(K0);
  for (let k = 0; k < K0; k++) owner[k] = k;
  for (let b = 0; b < U; b++) {
    const k = clusterOf[b];
    cw[k] += bw[b]; cc[k] += bc[b];
    cs[k * 6] += bL[b]; cs[k * 6 + 1] += bA[b]; cs[k * 6 + 2] += bB[b]; cs[k * 6 + 3] += br[b]; cs[k * 6 + 4] += bg[b]; cs[k * 6 + 5] += bb[b];
    if (med[k] < 0 || bc[b] > bc[med[k]]) med[k] = b;
  }
  let total = 0, sse = 0;
  for (let k = 0; k < K0; k++) total += cw[k];
  const mean = (k: number, out: Float64Array, at = 0) => { for (let j = 0; j < 3; j++) out[at + j] = cs[k * 6 + j] / cw[k]; };
  const m3 = new Float64Array(K0 * 3);
  for (let k = 0; k < K0; k++) mean(k, m3, k * 3);
  for (let b = 0; b < U; b++) sse += bw[b] * dist2(bm, b, m3, clusterOf[b]);

  // The color a cluster shows as a bead.
  const show = new Float64Array(K0 * 3), seenOf: Seen[] = [], px = new Uint8Array(3);
  const display = (k: number) => {
    if (o.mean) {
      linToLab(cs[k * 6 + 3] / cw[k], cs[k * 6 + 4] / cw[k], cs[k * 6 + 5] / cw[k], show, k * 3);
      show[k * 3 + 1] *= 1.1; show[k * 3 + 2] *= 1.1;
    } else { const b = med[k]; show[k * 3] = bm[b * 3]; show[k * 3 + 1] = bm[b * 3 + 1]; show[k * 3 + 2] = bm[b * 3 + 2]; }
    show[k * 3] += shift[k];
    labToRgb(show[k * 3], show[k * 3 + 1], show[k * 3 + 2], px);
    seenOf[k] = seen(px[0], px[1], px[2], o.vision);
  };
  for (let k = 0; k < K0; k++) display(k);

  const ward = new Float64Array(K0 * K0), md = new Float64Array(K0 * K0);
  const pair = (i: number, j: number) => {
    const a = Math.min(i, j), b = Math.max(i, j), d = dist2(m3, a, m3, b);
    ward[a * K0 + b] = cw[a] * cw[b] / (cw[a] + cw[b]) * d;
    md[a * K0 + b] = memoryDistance(seenOf[a]!, seenOf[b]!);
  };
  for (let i = 0; i < K0; i++) for (let j = i + 1; j < K0; j++) pair(i, j);

  const steps: (PaletteStep | undefined)[] = [];
  const snapshot = (k: number, valid: boolean, next: number) => {
    const slot = new Int32Array(K0).fill(-1), labOut = new Float32Array(k * 3), rgbOut = new Uint8Array(k * 3);
    let s = 0;
    for (let c = 0; c < K0; c++) if (alive[c]) {
      slot[c] = s;
      for (let j = 0; j < 3; j++) labOut[s * 3 + j] = show[c * 3 + j];
      labToRgb(show[c * 3], show[c * 3 + 1], show[c * 3 + 2], rgbOut, s * 3);
      s++;
    }
    const map = new Int32Array(K0);
    for (let c = 0; c < K0; c++) map[c] = slot[owner[c]];
    steps[k] = { k, mse: total ? sse / total : 0, valid, next: total ? next / total : 0, lab: labOut, rgb: rgbOut, map };
  };

  let count = K0, tries = 2 * K0;
  const tried = new Set<number>();
  while (count > 1) {
    // The cheapest pair; look-alike pairs come first.
    let bi = -1, bj = -1, best = Infinity, forced = false;
    for (let i = 0; i < K0; i++) if (alive[i]) for (let j = i + 1; j < K0; j++) if (alive[j]) {
      const close = md[i * K0 + j] < o.distinct, c = ward[i * K0 + j];
      if ((close && !forced) || ((close === forced) && c < best)) { best = c; bi = i; bj = j; forced = close; }
    }
    if (forced && tries > 0 && !tried.has(bi * K0 + bj) && cw[bi] >= HEAVY * total && cw[bj] >= HEAVY * total &&
      dist2(m3, bi, m3, bj) >= APART * APART) {
      tried.add(bi * K0 + bj); tries--;
      if (separate(bi, bj)) continue;
    }
    snapshot(count, !forced, best);
    // Merge bj into bi.
    sse += best;
    cw[bi] += cw[bj]; cc[bi] += cc[bj];
    for (let j = 0; j < 6; j++) cs[bi * 6 + j] += cs[bj * 6 + j];
    if (bc[med[bj]] > bc[med[bi]]) med[bi] = med[bj];
    shift[bi] = (shift[bi] * (cw[bi] - cw[bj]) + shift[bj] * cw[bj]) / cw[bi];
    alive[bj] = 0; count--;
    for (let c = 0; c < K0; c++) if (owner[c] === bj) owner[c] = bi;
    mean(bi, m3, bi * 3); display(bi);
    for (let j = 0; j < K0; j++) if (alive[j] && j !== bi) pair(bi, j);
  }
  if (K0) snapshot(1, true, 0);
  return { steps, bucketOf, clusterOf };

  /** Push a heavy look-alike pair apart in lightness until they clear the memory distance; false if they can't. */
  function separate(i: number, j: number) {
    const up = show[i * 3] >= show[j * 3] ? i : j, down = up === i ? j : i, s0 = shift[up], s1 = shift[down];
    for (let d = 0.004; d <= MAX_SHIFT + 1e-9; d += 0.004) {
      shift[up] = s0 + d; shift[down] = s1 - d;
      display(up); display(down);
      if (memoryDistance(seenOf[up]!, seenOf[down]!) >= o.distinct) {
        for (let c = 0; c < K0; c++) if (alive[c] && c !== up) pair(up, c);
        for (let c = 0; c < K0; c++) if (alive[c] && c !== down && c !== up) pair(down, c);
        return true;
      }
    }
    shift[up] = s0; shift[down] = s1; display(up); display(down);
    return false;
  }
}

/** Weighted k-means over bucket colors: seeds at the heaviest bucket, then where weight × squared distance is
 * largest; 8 rounds. Returns each bucket's cluster (clusters numbered from 0, none empty). */
function kmeans(pts: Float64Array, w: number[], k: number) {
  const U = w.length, of = new Int32Array(U);
  if (k >= U) { for (let b = 0; b < U; b++) of[b] = b; return of; }
  const cen = new Float64Array(k * 3), near = new Float64Array(U).fill(Infinity);
  let first = 0;
  for (let b = 1; b < U; b++) if (w[b] > w[first]) first = b;
  for (let c = 0; c < k; c++) {
    let pick = first;
    if (c) { let best = -1; for (let b = 0; b < U; b++) { const v = w[b] * near[b]; if (v > best) { best = v; pick = b; } } }
    for (let j = 0; j < 3; j++) cen[c * 3 + j] = pts[pick * 3 + j];
    for (let b = 0; b < U; b++) near[b] = Math.min(near[b], dist2(pts, b, cen, c));
  }
  const sum = new Float64Array(k * 4);
  for (let round = 0; round < 8; round++) {
    sum.fill(0);
    for (let b = 0; b < U; b++) {
      let best = Infinity, bc = 0;
      for (let c = 0; c < k; c++) { const d = dist2(pts, b, cen, c); if (d < best) { best = d; bc = c; } }
      of[b] = bc;
      sum[bc * 4] += w[b]; for (let j = 0; j < 3; j++) sum[bc * 4 + 1 + j] += w[b] * pts[b * 3 + j];
    }
    for (let c = 0; c < k; c++) if (sum[c * 4] > 0) for (let j = 0; j < 3; j++) cen[c * 3 + j] = sum[c * 4 + 1 + j] / sum[c * 4];
  }
  // Renumber so every cluster in use has an index below the count.
  const renum = new Int32Array(k).fill(-1);
  let next = 0;
  for (let b = 0; b < U; b++) { const c = of[b]; if (renum[c] < 0) renum[c] = next++; of[b] = renum[c]; }
  return of;
}

/** The palette with at most k colors that clears the memory distance (or the closest step down). */
export function stepAt(tree: PaletteTree, k: number): PaletteStep | null {
  for (let s = Math.min(k, tree.steps.length - 1); s >= 1; s--) { const st = tree.steps[s]; if (st && st.valid) return st; }
  return null;
}

/** The largest palette size that clears the memory distance. */
export function maxValid(tree: PaletteTree) {
  for (let s = tree.steps.length - 1; s >= 1; s--) if (tree.steps[s]?.valid) return s;
  return 0;
}

/**
 * Automatic palette size. 'detail' (pixel art, drawings): the largest valid size whose next merge would join real
 * colors (adds more than `step` mean squared error), at most `cap`. 'error' (photos): the smallest valid size whose
 * root mean square error is under `rmse`, between `min` and `cap`.
 */
export function autoSize(tree: PaletteTree, how: { kind: 'detail'; step: number; cap: number } | { kind: 'error'; rmse: number; min: number; cap: number }) {
  const top = Math.min(maxValid(tree), how.cap);
  if (how.kind === 'detail') {
    for (let s = top; s >= 1; s--) { const st = tree.steps[s]; if (st && st.valid && st.next > how.step) return s; }
    return top;
  }
  for (let s = Math.min(how.min, top); s <= top; s++) { const st = tree.steps[s]; if (st && st.valid && Math.sqrt(st.mse) <= how.rmse) return s; }
  return top;
}
