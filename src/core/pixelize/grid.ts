// Pixel-art grid recovery from edges (pixelize): column and row edge profiles, the largest cell size whose
// boundaries collect the edge energy (fractional sizes allowed), a half-size check on in-cell variance, and boundaries
// snapped to the nearest edge peak so resized pictures that drift (cells of 3 and 4 px) still line up.
import type { Grid } from './types.ts';

const MAX_SIZE = 64;    // largest cell size searched, in source pixels
const ACCEPT = 0.6;     // a size must explain this much of the edge energy beyond chance (0..1)
const NOISE = 24;      // channel-difference sum below which a step is noise
const UNIFORM = 0.3;
const STEPS = 0.05;      // and its in-cell variance must be this small next to the steps between cells    // and leave at most this share of the picture's brightness variance inside cells

/** Color step between two pixels (sum of channel differences) above a dead zone that JPEG noise rarely crosses. */
function step(rgba: ArrayLike<number>, i: number, j: number) {
  const d = Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]) + Math.abs(rgba[i + 3] - rgba[j + 3]);
  return d > NOISE ? d - NOISE : 0;
}

/** Edge energy across each column boundary (px[x]: between pixels x − 1 and x) and each row boundary (py). */
export function edgeProfiles(w: number, h: number, rgba: ArrayLike<number>) {
  const px = new Float64Array(w + 1), py = new Float64Array(h + 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (x > 0) px[x] += step(rgba, i, i - 4);
    if (y > 0) py[y] += step(rgba, i, i - w * 4);
  }
  return { px, py };
}

/** Non-maximum suppression: a blurred boundary keeps only its strongest position. */
export function peaks(p: Float64Array) {
  const q = new Float64Array(p.length), n = p.length;
  for (let x = 0; x < n; x++) {
    const v = p[x], l = x > 0 ? p[x - 1] : 0, r = x + 1 < n ? p[x + 1] : 0;
    if (v > 0 && v >= l && v > r) q[x] = v;
  }
  return q;
}

const tolFor = (s: number) => (s >= 6 ? 1 : 0);

/** Edge energy on boundaries o + k·s (each ± tol), for the best offset o. */
function capture(q: Float64Array, s: number) {
  const L = q.length - 1, tol = tolFor(s), step = s < 4 ? 0.25 : 0.5;
  let best = 0, bo = 0;
  for (let o = 0; o < s; o += step) {
    let sum = 0;
    for (let k = 0; ; k++) {
      const p = Math.round(o + k * s);
      if (p > L) break;
      if (tol) sum += Math.max(p > 0 ? q[p - 1] : 0, q[p], p < L ? q[p + 1] : 0);
      else sum += q[p];
    }
    if (sum > best) { best = sum; bo = o; }
  }
  return { e: best, o: bo };
}

interface Fit { s: number; z: number; ox: number; oy: number }

function fit(qx: Float64Array, qy: Float64Array, tot: number, s: number): Fit {
  const cx = capture(qx, s), cy = capture(qy, s), e = (cx.e + cy.e) / tot;
  const chance = Math.min(1, (2 * tolFor(s) + 1) / s);
  return { s, z: chance >= 1 ? 0 : (e - chance) / (1 - chance), ox: cx.o, oy: cy.o };
}

/**
 * Cell statistics for a grid of size s at offsets ox, oy, over the middle of each cell (20% margins left out, where
 * blur and JPEG ringing sit): `inner`, the brightness variance inside cells (unbiased: a one-pixel cell tells
 * nothing), and `between`, the mean squared brightness step between neighboring cells. Pixel art is flat inside its
 * cells and steps between them; a photo's JPEG blocks line up too, but its steps are as small as its texture.
 */
function cellStats(w: number, h: number, rgba: ArrayLike<number>, s: number, ox: number, oy: number) {
  const cw = Math.ceil((w - ox) / s) + 1, ch = Math.ceil((h - oy) / s) + 1, n = cw * ch;
  const sum = new Float64Array(n), sq = new Float64Array(n), cnt = new Uint32Array(n);
  let used = 0;
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5 - oy) / s, ry = fy - Math.floor(fy);
    if (ry < 0.2 || ry > 0.8) continue;
    const cy = Math.floor(fy) + 1;
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5 - ox) / s, rx = fx - Math.floor(fx);
      if (rx < 0.2 || rx > 0.8) continue;
      const i = (y * w + x) * 4, v = rgba[i] + rgba[i + 1] + rgba[i + 2] + rgba[i + 3];
      const c = cy * cw + Math.floor(fx) + 1;
      sum[c] += v; sq[c] += v * v; cnt[c]++; used++;
    }
  }
  let t = 0, free = used, steps = 0, pairs = 0;
  for (let c = 0; c < n; c++) {
    if (!cnt[c]) continue;
    t += sq[c] - sum[c] * sum[c] / cnt[c]; free--;
    const m = sum[c] / cnt[c];
    for (const d of [c + 1, c + cw]) {
      if (d >= n || !cnt[d] || (d === c + 1 && d % cw === 0)) continue;
      steps += (m - sum[d] / cnt[d]) ** 2; pairs++;
    }
  }
  return { inner: free > 0 ? t / free : 0, between: pairs ? steps / pairs : 0 };
}
const cellVariance = (w: number, h: number, rgba: ArrayLike<number>, s: number, ox: number, oy: number) => cellStats(w, h, rgba, s, ox, oy).inner;

/** Brightness variance of the whole picture. */
function totalVariance(w: number, h: number, rgba: ArrayLike<number>) {
  let sum = 0, sq = 0;
  for (let i = 0; i < w * h; i++) { const v = rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2] + rgba[i * 4 + 3]; sum += v; sq += v * v; }
  return sq / (w * h) - (sum / (w * h)) ** 2;
}

/** Boundaries o + k·s snapped to the strongest peak within ± tol; a sliver under half a cell at either end is dropped. */
function bounds(q: Float64Array, s: number, o: number) {
  const L = q.length - 1, tol = tolFor(s), out: number[] = [];
  for (let k = 0; ; k++) {
    let p = Math.round(o + k * s);
    if (p > L) break;
    if (tol) {
      let best = q[p];
      if (p > 0 && q[p - 1] > best) { best = q[p - 1]; p--; }
      else if (p < L && q[p + 1] > best) p++;
    }
    if (!out.length || p > out[out.length - 1]) out.push(p);
  }
  if (!out.length) return Int32Array.of(0, L);
  if (out[0] > 0 && out[0] >= s / 2) out.unshift(0);
  const last = out[out.length - 1];
  if (last < L && L - last >= s / 2) out.push(L);
  return Int32Array.from(out);
}

/** The pixel grid of an upscaled (possibly blurred, JPEG-damaged or resized) pixel-art picture, or null. */
export function detectGrid(w: number, h: number, rgba: ArrayLike<number>): Grid | null {
  const maxS = Math.min(MAX_SIZE, Math.floor(Math.min(w, h) / 3));
  if (maxS < 2) return null;
  const { px, py } = edgeProfiles(w, h, rgba), qx = peaks(px), qy = peaks(py);
  let tot = 0;
  for (const v of qx) tot += v;
  for (const v of qy) tot += v;
  if (!tot) return null;
  const fits: Fit[] = [];
  for (let t = 40; t <= maxS * 20; t++) fits.push(fit(qx, qy, tot, t / 20));
  // The best fit; near-ties (a half size explains clean edges just as well) go to the larger size.
  let best: Fit | null = null;
  for (const f of fits) if (!best || f.z > best.z + 0.02 || (f.z > best.z - 0.02 && f.s > best.s)) best = f;
  if (!best || best.z < ACCEPT) return null;
  // Around it, sizes within 3%: the best, near-ties going to the size closest to a whole number.
  const off = (x: number) => Math.abs(x - Math.round(x)), around = best;
  for (const f of fits) {
    if (f.s < around.s * 0.97 || f.s > around.s * 1.03) continue;
    if (f.z > best.z + 0.005 || (f.z > best.z - 0.005 && off(f.s) < off(best.s))) best = f;
  }
  // A third or half of the true size also lines up with every edge, and noise inside cells can favor it. A multiple
  // that still explains the edges well, with cells about as uniform, is the real size.
  let inside = cellVariance(w, h, rgba, best.s, best.ox, best.oy);
  for (const m of [4, 3, 2]) {
    if (best.s * m > maxS) continue;
    const mf = fit(qx, qy, tot, best.s * m);
    if (mf.z < Math.max(ACCEPT, best.z - 0.15)) continue;
    const mv = cellVariance(w, h, rgba, mf.s, mf.ox, mf.oy);
    if (mv <= inside * 2 + 50) { best = mf; inside = mv; break; }
  }
  // Twice the true size can still line up with most edges when the art is drawn in pairs of cells: keep the half
  // size if its cells are much more uniform.
  const half = best.s / 2;
  if (half >= 2) {
    const hf = fit(qx, qy, tot, half), hv = cellVariance(w, h, rgba, half, hf.ox, hf.oy);
    if (hf.z >= 0.3 && hv < 0.5 * inside) { best = hf; inside = hv; }
  }
  // Real pixel art is nearly flat inside each cell.
  const st = cellStats(w, h, rgba, best.s, best.ox, best.oy);
  if (st.inner > UNIFORM * totalVariance(w, h, rgba) || st.inner > STEPS * st.between) return null;
  const xs = bounds(qx, best.s, best.ox), ys = bounds(qy, best.s, best.oy);
  if (xs.length < 3 || ys.length < 3) return null;
  return { xs, ys, size: best.s, score: best.z };
}
