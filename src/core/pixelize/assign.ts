// Cell colors for the pixelize pipeline: nearest palette color, per-cell votes over a working image (no invented
// in-between colors), Potts smoothing by iterated conditional modes (a penalty per differing neighbor, corners
// included), and checkerboard mixing (a 50% checker of two neighboring palette colors as an extra shade; corners join
// groups, so each color of a checker stays one connected group).
import { labToLin, linToLab, dist2 } from './oklab.ts';
import type { Work } from './cells.ts';

const UNIT = 0.05 * 0.05;   // Potts: a squared OKLab distance of UNIT costs as much as β per differing neighbor
const MIX_MAX = 0.15;       // checker pairs: colors at most this far apart (OKLab) read as one shade
const MIX_MIN_AREA = 16;    // a checker area smaller than this (cells) goes back to plain colors

/** Index of the nearest of k palette colors to color i of `lab`. */
export function nearest(lab: ArrayLike<number>, i: number, pal: ArrayLike<number>, k: number) {
  let best = Infinity, b = 0;
  for (let c = 0; c < k; c++) { const d = dist2(lab, i, pal, c); if (d < best) { best = d; b = c; } }
  return b;
}

/** Per cell of a W × H grid over a working image (f × f pixels per cell): the palette color most of its pixels are
 * nearest to, pixels in the cell's middle counting double. Cells with gap[c] get −1. */
export function vote(work: Work, f: number, W: number, H: number, pal: ArrayLike<number>, k: number, gap: Uint8Array) {
  const labels = new Int32Array(W * H).fill(-1), counts = new Float64Array(k), q = f / 4;
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const c = cy * W + cx;
    if (gap[c]) continue;
    counts.fill(0);
    for (let y = 0; y < f; y++) for (let x = 0; x < f; x++) {
      const p = (cy * f + y) * work.W + cx * f + x;
      if (work.alpha[p] < 0.5) continue;
      const mid = x >= q && x < f - q && y >= q && y < f - q;
      counts[nearest(work.lab, p, pal, k)] += mid ? 2 : 1;
    }
    let b = 0;
    for (let l = 1; l < k; l++) if (counts[l] > counts[b]) b = l;
    labels[c] = b;
  }
  return labels;
}

/**
 * Potts smoothing: each cell takes the label minimizing its color error (in units of UNIT) plus β per neighbor
 * (8 around) with another label; candidates are its own label and its neighbors'. Cells in `keep` don't change.
 */
export function smooth(labels: Int32Array, W: number, H: number, cellLab: ArrayLike<number>, pal: ArrayLike<number>,
  beta: number, keep: Uint8Array, sweeps = 3) {
  const cand: number[] = [];
  for (let s = 0; s < sweeps; s++) {
    let changed = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, own = labels[i];
      if (own < 0 || keep[i]) continue;
      cand.length = 0; cand.push(own);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const l = labels[yy * W + xx];
        if (l >= 0 && !cand.includes(l)) cand.push(l);
      }
      if (cand.length === 1) continue;
      let best = Infinity, pick = own;
      for (const l of cand) {
        let diff = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const m = labels[yy * W + xx];
          if (m >= 0 && m !== l) diff++;
        }
        const cost = dist2(cellLab, i, pal, l) / UNIT + beta * diff;
        if (cost < best) { best = cost; pick = l; }
      }
      if (pick !== own) { labels[i] = pick; changed++; }
    }
    if (!changed) break;
  }
}

/** Checker pairs of a k-color palette: colors close enough to mix into one shade. Returns the pairs and the palette
 * extended with each pair's mix (the linear-RGB average) at index k + p. */
export function checkerPairs(pal: Float32Array, k: number) {
  const pairs: [number, number][] = [], ext: number[] = Array.from(pal.subarray(0, k * 3));
  const a = new Float64Array(3), b = new Float64Array(3), m = new Float64Array(3);
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
    if (dist2(pal, i, pal, j) > MIX_MAX * MIX_MAX) continue;
    labToLin(pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2], a); labToLin(pal[j * 3], pal[j * 3 + 1], pal[j * 3 + 2], b);
    linToLab((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, m);
    pairs.push([i, j]); ext.push(m[0], m[1], m[2]);
  }
  return { pairs, ext: Float32Array.from(ext) };
}

/** Turn checker labels (k + p) into their two colors by the parity of x + y; areas under MIX_MIN_AREA cells take the
 * nearer plain color instead. */
export function expandChecker(labels: Int32Array, W: number, H: number, k: number, pairs: readonly [number, number][],
  cellLab: ArrayLike<number>, pal: ArrayLike<number>) {
  const done = new Uint8Array(W * H), stack: number[] = [], area: number[] = [];
  for (let s = 0; s < W * H; s++) {
    const l = labels[s];
    if (l < k || done[s]) continue;
    area.length = 0; stack.push(s); done[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W;
      area.push(i);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (!done[j] && labels[j] === l) { done[j] = 1; stack.push(j); }
      }
    }
    const [a, b] = pairs[l - k]!;
    for (const i of area) {
      if (area.length < MIX_MIN_AREA) labels[i] = dist2(cellLab, i, pal, a) <= dist2(cellLab, i, pal, b) ? a : b;
      else { const x = i % W, y = (i - x) / W; labels[i] = (x + y) % 2 ? b : a; }
    }
  }
}

/** Squared OKLab distance from each cell to its neighbors' colors, largest (contrast with the surroundings). */
export function contrast(cellLab: ArrayLike<number>, W: number, H: number, use: Uint8Array, four = true) {
  const out = new Float32Array(W * H), min = new Float32Array(W * H).fill(Infinity);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!use[i]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || (four && dx && dy)) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H || !use[yy * W + xx]) continue;
      const d = dist2(cellLab, i, cellLab, yy * W + xx);
      if (d > out[i]) out[i] = d;
      if (d < min[i]) min[i] = d;
    }
  }
  return { max: out, min };
}
