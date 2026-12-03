// Grid fitting for imports: find the cell size and offset of upscaled pixel art (fractional sizes and JPEG noise
// included) and sample one color per cell. A grid is {px, ox, py, oy}: cell size and line offset per axis, in pixels.
// Pixels are Uint32 ABGR, as everywhere in core/.

const NOISE = 24; // per-pixel color change (|dr|+|dg|+|db|+|da|) below this is treated as compression noise

function diff(a, b) {
  if (a === b) return 0;
  const aa = a >>> 24, ab = b >>> 24;
  if (aa < 128 && ab < 128) return 0;
  return Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) +
    Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) + Math.abs(aa - ab);
}

/** Edge strength at each boundary along one axis: E[x] sums color changes between column x-1 and x (or rows). */
export function edgeProfile(w, h, px, horizontal) {
  const len = horizontal ? w : h, E = new Float64Array(len);
  const other = horizontal ? h : w, step = Math.max(1, Math.floor(other / 1024)); // sample at most ~1024 lines
  for (let t = 0; t < other; t += step) {
    for (let x = 1; x < len; x++) {
      const d = horizontal ? diff(px[t * w + x - 1], px[t * w + x]) : diff(px[(x - 1) * w + t], px[x * w + t]);
      if (d > NOISE) E[x] += d - NOISE;
    }
  }
  return E;
}

/**
 * How well grid lines at o + k·p explain the edges. Edges are folded modulo p into quarter-pixel bins (centered on whole pixels) and a
 * triangular window about 1.25 px wide is slid over them: the best spot is the line phase. Coherence c is the
 * weighted share of edge energy on the lines, rescaled so randomly placed edges score 0 (and edges that drift off
 * the lines, as with a slightly wrong size, lose weight). Score c²·p peaks at the true size: half the size catches
 * the same edges but has twice the lines (score p/2), double the size misses half the edges (score ≤ p/2).
 */
function evalPitch(xs, vs, T, p, fold) {
  const B = Math.max(8, Math.ceil(p * 4)), k = Math.max(1, Math.round(0.5 * B / p));
  fold.fill(0, 0, B);
  for (let i = 0; i < xs.length; i++) fold[Math.round(((xs[i] % p) / p) * B) % B] += vs[i];
  let wsum = 0;
  for (let j = -k; j <= k; j++) wsum += 1 - Math.abs(j) / (k + 1);
  let best = -1, bb = 0;
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let j = -k; j <= k; j++) s += fold[(b + j + B) % B] * (1 - Math.abs(j) / (k + 1));
    if (s > best) { best = s; bb = b; }
  }
  // Phase: energy-weighted mean position inside the window
  let m = 0, e = 0;
  for (let j = -k; j <= k; j++) { const f = fold[(bb + j + B) % B]; m += f * j; e += f; }
  const o = (((bb + (e > 0 ? m / e : 0)) / B) * p + p) % p;
  const u = wsum / B, c = u >= 1 ? 0 : (best / T - u) / (1 - u);
  return { p, o, c, score: c > 0 ? c * c * p : 0 };
}

/**
 * Edges as (position, energy) pairs. A smoothly resized edge spreads over 2-3 neighbouring columns, so short runs
 * of nonzero columns become one edge at their weighted center (a sub-pixel position).
 */
function sparse(E) {
  const xs = [], vs = [];
  let T = 0;
  // Columns with under 10% of a typical strong edge are noise (summed over many rows, noise never quite vanishes).
  const sorted = Float64Array.from(E).sort(), thr = 0.1 * sorted[Math.floor(sorted.length * 0.95)];
  const on = (x) => E[x] > thr;
  for (let x = 1; x < E.length;) {
    if (!on(x)) { x++; continue; }
    let e = x;
    while (e + 1 < E.length && on(e + 1)) e++;
    if (e - x <= 2) {
      let v = 0, m = 0;
      for (let i = x; i <= e; i++) { v += E[i]; m += E[i] * i; }
      xs.push(m / v); vs.push(v); T += v;
    } else for (let i = x; i <= e; i++) { xs.push(i); vs.push(E[i]); T += E[i]; }
    x = e + 1;
  }
  return { xs, vs, T };
}

/** Count distinct grid lines that carry a real edge, so a couple of stray edges can't make a grid. */
function linesHit(xs, vs, fit) {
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
export function fitAxis(E, fixedP = 0) {
  const len = E.length, { xs, vs, T } = sparse(E);
  if (T === 0 || xs.length < 2) return null;
  const fold = new Float64Array(Math.ceil(Math.max(fixedP, len) * 4) + 16);
  if (fixedP) {
    const f = evalPitch(xs, vs, T, fixedP, fold);
    return { ...f, lines: linesHit(xs, vs, f) };
  }
  const maxP = Math.min(len / 3, 160);
  let best = null;
  // Coarse scan: steps small enough that the grid drifts under 1/4 px across the image
  for (let p = 2; p <= maxP; p += Math.max(0.002, 0.25 * p / len)) {
    const f = evalPitch(xs, vs, T, p, fold);
    if (!best || f.score > best.score) best = f;
  }
  if (!best || best.c <= 0) return null;
  const dp = Math.max(0.002, 0.25 * best.p / len);
  for (let p = best.p - dp; p <= best.p + dp; p += dp / 8) {
    const f = evalPitch(xs, vs, T, p, fold);
    if (f.score > best.score) best = f;
  }
  // Prefer a whole number when it fits about as well (the usual case: an integer upscale with noise)
  const pi = Math.round(best.p);
  if (pi >= 2 && pi !== best.p && Math.abs(best.p - pi) * len / best.p < 0.75) {
    const f = evalPitch(xs, vs, T, pi, fold);
    if (f.c >= best.c * 0.9) best = f;
  }
  return { ...best, lines: linesHit(xs, vs, best) };
}

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * Fit a grid to a noisy or smoothly resized upscale. Returns {px, ox, py, oy, confidence} or null when the edges
 * don't line up on a grid (then every pixel is its own cell).
 */
export function fitGrid(w, h, px) {
  const Ex = edgeProfile(w, h, px, true), Ey = edgeProfile(w, h, px, false);
  const ok = (f) => f && f.c >= 0.5 && f.lines >= 3;
  let fx = fitAxis(Ex), fy = fitAxis(Ey);
  if (!ok(fx) && !ok(fy)) return null;
  if (!ok(fx)) fx = fitAxis(Ex, fy.p) || { p: fy.p, o: 0, c: 0 };
  else if (!ok(fy)) fy = fitAxis(Ey, fx.p) || { p: fx.p, o: 0, c: 0 };
  if (Math.max(fx.p, fy.p) / Math.min(fx.p, fy.p) > 4) return null;
  // Nearly square cells are square: one axis with few edges shouldn't skew the other.
  if (Math.abs(fx.p - fy.p) / Math.min(fx.p, fy.p) < 0.02 && Number.isInteger(fx.p) !== Number.isInteger(fy.p)) {
    const p = Number.isInteger(fx.p) ? fx.p : fy.p;
    fx = fitAxis(Ex, p) || fx; fy = fitAxis(Ey, p) || fy;
  }
  const phase = (o, p) => { const r = round2(((o % p) + p) % p); return r >= round2(p) ? 0 : r; };
  return { px: round2(fx.p), ox: phase(fx.o, fx.p), py: round2(fy.p), oy: phase(fy.o, fy.p),
    confidence: Math.max(0, Math.min(1, Math.min(fx.c, fy.c))) };
}

/**
 * Cell spans [start, end) along one axis for size p and line offset o. Edge cells cut off by the image border are
 * kept when at least a quarter of the cell (and at least one pixel) is visible.
 */
export function gridSpans(len, p, o) {
  const out = [];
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
export function sampleGrid(w, h, px, g) {
  const xs = gridSpans(w, g.px, g.ox), ys = gridSpans(h, g.py, g.oy);
  const W = xs.length / 2, H = ys.length / 2, cells = new Uint32Array(W * H);
  if (g.px === 1 && g.py === 1 && W === w && H === h) { cells.set(px); return { W, H, cells, xs, ys }; }
  const ix0 = new Int32Array(W), ix1 = new Int32Array(W), iy0 = new Int32Array(H), iy1 = new Int32Array(H);
  const inner = (spans, i, lo, hi, len) => {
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

function cellColor(buf, n, ch) {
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
