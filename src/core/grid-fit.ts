// Grid fitting for imports: find the cell size and offset of upscaled pixel art (fractional sizes and JPEG noise
// included) and sample one color per cell. A grid is {px, ox, py, oy}: cell size and line offset per axis, in pixels.
// Pixels are Uint32 ABGR, as everywhere in core/.

/** Cell size and line offset per axis, in pixels. */
export interface Grid { px: number; ox: number; py: number; oy: number }
/** A pitch tried along one axis: size p, offset o, coherence c and its score. */
interface Pitch { p: number; o: number; c: number; score: number }
/** A fitted axis, with the number of distinct grid lines that carry a real edge. */
export interface AxisFit extends Pitch { lines: number }
/** Sampled cells: W × H colors and each cell's span [start, end) per axis (pairs in xs and ys). */
export interface Sampled { W: number; H: number; cells: Uint32Array; xs: Float64Array; ys: Float64Array }
const NOISE = 24; // per-pixel color change (|dr|+|dg|+|db|+|da|) at or below this is never an edge

function diff(a: number, b: number) {
  if (a === b) return 0;
  const aa = a >>> 24, ab = b >>> 24;
  if (aa < 128 && ab < 128) return 0;
  return Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) +
    Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) + Math.abs(aa - ab);
}

/**
 * Edge strength at each boundary along one axis: E[x] sums color changes between column x-1 and x (or rows).
 * Changes up to the noise level are ignored: 3× the median change (most neighbours sit inside the same cell, so the
 * median measures compression noise), and at least NOISE.
 */
export function edgeProfile(w: number, h: number, px: Uint32Array, horizontal: boolean) {
  const len = horizontal ? w : h, E = new Float64Array(len);
  const other = horizontal ? h : w, step = Math.max(1, Math.floor(other / 1024)); // sample at most ~1024 lines
  const d = (t: number, x: number) => horizontal ? diff(px[t * w + x - 1], px[t * w + x]) : diff(px[(x - 1) * w + t], px[x * w + t]);
  const hist = new Uint32Array(1021);
  let n = 0;
  for (let t = 0; t < other; t += step) for (let x = 1; x < len; x++) { hist[d(t, x)]++; n++; }
  let med = 0;
  for (let acc = 0; med < 1020 && (acc += hist[med]) < n / 2;) med++;
  const noise = Math.max(NOISE, 3 * med);
  for (let t = 0; t < other; t += step) {
    for (let x = 1; x < len; x++) { const v = d(t, x); if (v > noise) E[x] += v - noise; }
  }
  return E;
}

/**
 * How well grid lines at o + k·p explain the edges. Edges are folded modulo p into quarter-pixel bins (centered on
 * whole pixels) and a window is slid over them: full weight within ½ px of the line (a nearest-neighbour resize puts
 * edges up to ½ px off), fading to zero at 1 px. The best spot is the line phase. Coherence c is the weighted share
 * of edge energy on the lines, rescaled so randomly placed edges score 0; edges that drift off the lines, as with a
 * slightly wrong size, lose weight. Score c²·p peaks at the true size: half the size catches the same edges but has
 * twice the lines (score p/2), double the size misses half the edges (score ≤ p/2).
 */
function evalPitch(xs: number[], vs: number[], T: number, p: number, fold: Float64Array): Pitch {
  const B = Math.max(8, Math.ceil(p * 4)), bin = p / B, k = Math.min(Math.floor(B / 2), Math.floor(1 / bin));
  const wt: number[] = [];
  let wsum = 0;
  for (let j = -k; j <= k; j++) { const v = Math.max(0, Math.min(1, (1 - Math.abs(j) * bin) / 0.5)); wt.push(v); wsum += v; }
  fold.fill(0, 0, B);
  for (let i = 0; i < xs.length; i++) fold[Math.round(((xs[i] % p) / p) * B) % B] += vs[i];
  let best = -1, bb = 0;
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let j = -k; j <= k; j++) s += fold[(b + j + B) % B] * wt[j + k];
    if (s > best) { best = s; bb = b; }
  }
  // Phase: energy-weighted mean position within ½ px
  let m = 0, e = 0;
  for (let j = -k; j <= k; j++) {
    if (Math.abs(j) * bin > 0.5 + 1e-9) continue;
    const f = fold[(bb + j + B) % B]; m += f * j; e += f;
  }
  const o = (((bb + (e > 0 ? m / e : 0)) / B) * p + p) % p;
  const u = Math.min(1, wsum / B), c = u >= 1 ? 0 : (best / T - u) / (1 - u);
  return { p, o, c, score: c > 0 ? c * c * p : 0 };
}

/**
 * Edges as (position, energy) pairs: the local peaks of the profile. A smoothly resized edge spreads over two or
 * three columns, so each peak takes in its direct neighbours and sits at their weighted center (sub-pixel).
 * Columns under 10% of a typical strong edge are noise (summed over many rows, noise never quite vanishes).
 */
function sparse(E: Float64Array) {
  const xs: number[] = [], vs: number[] = [], len = E.length;
  let T = 0;
  const sorted = Float64Array.from(E).sort(), thr = 0.1 * sorted[Math.floor(len * 0.95)];
  const at = (x: number) => (x > 0 && x < len && E[x] > thr ? E[x] : 0);
  for (let x = 1; x < len; x++) {
    const e = at(x);
    if (!e || e < at(x - 1) || e <= at(x + 1)) continue;
    const a = at(x - 1), b = at(x + 1), v = a + e + b;
    xs.push(x + (b - a) / v); vs.push(v); T += v;
  }
  return { xs, vs, T };
}

/** Count distinct grid lines that carry a real edge, so a couple of stray edges can't make a grid. */
function linesHit(xs: number[], vs: number[], fit: Pitch) {
  let vmax = 0;
  for (const v of vs) vmax = Math.max(vmax, v);
  const hit = new Set();
  for (let i = 0; i < xs.length; i++) {
    if (vs[i] < vmax * 0.1) continue;
    const k = Math.round((xs[i] - fit.o) / fit.p);
    if (Math.abs(xs[i] - (fit.o + k * fit.p)) <= 0.75) hit.add(k);
  }
  return hit.size;
}

/** Best cell size and offset along one axis, or null. With `fixedP`, only the offset is fitted. */
export function fitAxis(E: Float64Array, fixedP = 0): AxisFit | null {
  const len = E.length, { xs, vs, T } = sparse(E);
  if (T === 0 || xs.length < 2) return null;
  const fold = new Float64Array(Math.ceil(Math.max(fixedP, len) * 4) + 16);
  const done = (f: Pitch) => ({ ...f, lines: linesHit(xs, vs, f) });
  if (fixedP) return done(refine(xs, vs, evalPitch(xs, vs, T, fixedP, fold), true));
  const maxP = Math.min(len / 3, 160);
  let best: Pitch | null = null;
  // Coarse scan: steps small enough that the grid drifts under 1/4 px across the image
  for (let p = 2; p <= maxP; p += Math.max(0.002, 0.25 * p / len)) {
    const f = evalPitch(xs, vs, T, p, fold);
    if (!best || f.score > best.score) best = f;
  }
  if (!best || best.c <= 0) return null;
  best = refine(xs, vs, best, false);
  // Snap to a whole number when that is within rounding (the usual case: an integer upscale with noise)
  const pi = Math.round(best.p);
  if (pi >= 2 && Math.abs(best.p - pi) * len / best.p < 0.5) best = refine(xs, vs, { ...best, p: pi }, true);
  return done(best);
}

/**
 * Least-squares fit of the lines to the edges near them: x ≈ o + k·p, weighted by edge strength. The scan only
 * finds p to within the drift its window tolerates; this pins it down (and the offset) to a fraction of a pixel.
 */
function refine(xs: number[], vs: number[], f: Pitch, fixed: boolean): Pitch {
  let { p, o } = f;
  for (let it = 0; it < 3; it++) {
    let sw = 0, sk = 0, skk = 0, sx = 0, skx = 0, kmin = Infinity, kmax = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      const k = Math.round((xs[i] - o) / p);
      if (Math.abs(xs[i] - o - k * p) > 0.75) continue;
      const w = vs[i];
      sw += w; sk += w * k; skk += w * k * k; sx += w * xs[i]; skx += w * k * xs[i];
      kmin = Math.min(kmin, k); kmax = Math.max(kmax, k);
    }
    if (!sw) break;
    const den = sw * skk - sk * sk;
    if (!fixed && kmax - kmin >= 2 && den > 0) p = (sw * skx - sk * sx) / den;
    o = (sx - p * sk) / sw;
  }
  return { ...f, p, o: ((o % p) + p) % p };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Fit a grid to a noisy or smoothly resized upscale. Returns {px, ox, py, oy, confidence} or null when the edges
 * don't line up on a grid (then every pixel is its own cell).
 */
export function fitGrid(w: number, h: number, px: Uint32Array): (Grid & { confidence: number }) | null {
  const Ex = edgeProfile(w, h, px, true), Ey = edgeProfile(w, h, px, false);
  // fitAxis may return null; ok() rules that out before any field is read.
  type Fit = Pick<Pitch, 'p' | 'o' | 'c'> & { lines?: number };
  const ok = (f: Fit) => f && f.c >= 0.5 && f.lines! >= 3;
  let fx = fitAxis(Ex) as Fit, fy = fitAxis(Ey) as Fit;
  if (!ok(fx) && !ok(fy)) return null;
  if (!ok(fx)) fx = fitAxis(Ex, fy.p) || { p: fy.p, o: 0, c: 0 };
  else if (!ok(fy)) fy = fitAxis(Ey, fx.p) || { p: fx.p, o: 0, c: 0 };

  if (Math.max(fx.p, fy.p) / Math.min(fx.p, fy.p) > 4) return null;
  // Nearly square cells are square: one axis with few edges shouldn't skew the other.
  if (Math.abs(fx.p - fy.p) / Math.min(fx.p, fy.p) < 0.02 && Number.isInteger(fx.p) !== Number.isInteger(fy.p)) {
    const p = Number.isInteger(fx.p) ? fx.p : fy.p;
    fx = fitAxis(Ex, p) || fx; fy = fitAxis(Ey, p) || fy;
  }
  const phase = (o: number, p: number) => { const r = round2(((o % p) + p) % p); return r >= round2(p) ? 0 : r; };
  return { px: round2(fx.p), ox: phase(fx.o, fx.p), py: round2(fy.p), oy: phase(fy.o, fy.p),
    confidence: Math.max(0, Math.min(1, Math.min(fx.c, fy.c))) };
}

/**
 * Cell spans [start, end) along one axis for size p and line offset o. Edge cells cut off by the image border are
 * kept when at least a quarter of the cell (and at least one pixel) is visible.
 */
export function gridSpans(len: number, p: number, o: number) {
  const out: number[] = [];
  o = ((o % p) + p) % p;
  for (let s = o > 0 ? o - p : 0; s < len - 1e-9; s += p) {
    const a = Math.max(0, s), b = Math.min(len, s + p);
    if (b - a >= Math.max(1, p * 0.25) - 1e-9) out.push(a, b);
  }
  return Float64Array.from(out);
}

/**
 * One color per cell. Each cell is sampled from its middle 60% (so blurred edges don't leak in): an exact color
 * that covers half the samples wins, otherwise the per-channel median (robust to JPEG ringing).
 * Returns {W, H, cells, xs, ys} where xs/ys are the cell spans.
 */
export function sampleGrid(w: number, h: number, px: Uint32Array, g: Grid): Sampled {
  const xs = gridSpans(w, g.px, g.ox), ys = gridSpans(h, g.py, g.oy);
  const W = xs.length / 2, H = ys.length / 2, cells = new Uint32Array(W * H);
  if (g.px === 1 && g.py === 1 && W === w && H === h) { cells.set(px); return { W, H, cells, xs, ys }; }
  const ix0 = new Int32Array(W), ix1 = new Int32Array(W), iy0 = new Int32Array(H), iy1 = new Int32Array(H);
  const inner = (spans: Float64Array, i: number, lo: Int32Array, hi: Int32Array, len: number) => {
    const a = spans[2 * i], b = spans[2 * i + 1], m = (b - a) * 0.2;
    let s = Math.ceil(a + m - 0.5), e = Math.floor(b - m - 0.5); // pixels whose centers are inside
    if (e < s) s = e = Math.min(len - 1, Math.max(0, Math.floor((a + b) / 2)));
    lo[i] = Math.max(0, s); hi[i] = Math.min(len - 1, e);
  };
  for (let i = 0; i < W; i++) inner(xs, i, ix0, ix1, w);
  for (let j = 0; j < H; j++) inner(ys, j, iy0, iy1, h);
  const buf = new Uint32Array(256), ch = new Uint8Array(256);
  for (let j = 0; j < H; j++) {
    const ny = iy1[j] - iy0[j] + 1, sy = Math.max(1, Math.ceil(ny / 16));
    for (let i = 0; i < W; i++) {
      const nx = ix1[i] - ix0[i] + 1, sx = Math.max(1, Math.ceil(nx / 16));
      let n = 0;
      for (let y = iy0[j]; y <= iy1[j]; y += sy) for (let x = ix0[i]; x <= ix1[i]; x += sx) buf[n++] = px[y * w + x];
      cells[j * W + i] = n === 1 ? buf[0] : cellColor(buf, n, ch);
    }
  }
  return { W, H, cells, xs, ys };
}

function cellColor(buf: Uint32Array, n: number, ch: Uint8Array) {

  // Majority: sort and find the longest run
  const s = buf.subarray(0, n).sort();
  let bestV = s[0], bestN = 1, run = 1;
  for (let i = 1; i < n; i++) {
    run = s[i] === s[i - 1] ? run + 1 : 1;
    if (run > bestN) { bestN = run; bestV = s[i]; }
  }
  if (bestN * 2 >= n) return bestV;
  let out = 0;
  for (let sh = 0; sh < 32; sh += 8) {
    for (let i = 0; i < n; i++) ch[i] = (s[i] >>> sh) & 255;
    const c = ch.subarray(0, n).sort();
    out |= c[n >> 1] << sh;
  }
  return out >>> 0;
}
