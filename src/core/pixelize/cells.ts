// Cells for the pixelize pipeline: one robust color per recovered grid cell (dominant color of the cell's inner part,
// else the OKLab median), one cell per pixel for native pixel art, and for drawings and photos an area-averaged
// working image (linear RGB), an optional edge-preserving flatten (bilateral filter in OKLab) and block means.
import { LIN, linToLab, labToRgb, rgbToLab, dist2 } from './oklab.ts';
import type { Cells, Grid } from './types.ts';

const NEAR = 0.05; // pixels this close (OKLab) to a cell's dominant color count toward it

/** Inner margin of a cell side of `n` pixels: about 20% each side, where blur and JPEG ringing live. */
const margin = (n: number) => (n >= 5 ? Math.floor(n * 0.2) : n >= 3 ? 1 : 0);

/** One cell per grid cell: the dominant color of its inner part when it clearly wins (5% ahead), else the median. */
export function gridCells(w: number, rgba: ArrayLike<number>, grid: Grid): Cells {
  const { xs, ys } = grid, W = xs.length - 1, H = ys.length - 1, n = W * H;
  const lab = new Float32Array(n * 3), rgb = new Uint8Array(n * 3), opaque = new Uint8Array(n);
  let big = 1;
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) big = Math.max(big, (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]));
  const keys = new Int32Array(big), Ls = new Float32Array(big), As = new Float32Array(big), Bs = new Float32Array(big);
  const one = new Float32Array(3), px = new Float32Array(3);
  for (let cy = 0; cy < H; cy++) {
    const y0 = ys[cy], y1 = ys[cy + 1], my = margin(y1 - y0);
    for (let cx = 0; cx < W; cx++) {
      const x0 = xs[cx], x1 = xs[cx + 1], mx = margin(x1 - x0), c = cy * W + cx;
      let total = 0, k = 0;
      for (let y = y0 + my; y < y1 - my; y++) for (let x = x0 + mx; x < x1 - mx; x++) {
        const i = (y * w + x) * 4;
        total++;
        if (rgba[i + 3] < 128) continue;
        keys[k++] = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
      }
      if (!k || k * 2 < total) continue;
      opaque[c] = 1;
      const sorted = keys.subarray(0, k).sort();
      let top = 0, topKey = -1, second = 0;
      for (let a = 0; a < k;) {
        let b = a + 1;
        while (b < k && sorted[b] === sorted[a]) b++;
        const len = b - a;
        if (len > top) { second = top; top = len; topKey = sorted[a]; } else if (len > second) second = len;
        a = b;
      }
      if (top > second * 1.05 && top * 5 >= k) {
        // The winning bin's mean, then the mean of every pixel near it: noise that straddles bins doesn't bias it.
        let r = 0, g = 0, bl = 0, m = 0;
        for (let y = y0 + my; y < y1 - my; y++) for (let x = x0 + mx; x < x1 - mx; x++) {
          const i = (y * w + x) * 4;
          if (rgba[i + 3] < 128 || (((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)) !== topKey) continue;
          r += LIN[rgba[i]]; g += LIN[rgba[i + 1]]; bl += LIN[rgba[i + 2]]; m++;
        }
        linToLab(r / m, g / m, bl / m, one);
        r = g = bl = m = 0;
        for (let y = y0 + my; y < y1 - my; y++) for (let x = x0 + mx; x < x1 - mx; x++) {
          const i = (y * w + x) * 4;
          if (rgba[i + 3] < 128) continue;
          rgbToLab(rgba[i], rgba[i + 1], rgba[i + 2], px);
          if (dist2(px, 0, one, 0) > NEAR * NEAR) continue;
          r += LIN[rgba[i]]; g += LIN[rgba[i + 1]]; bl += LIN[rgba[i + 2]]; m++;
        }
        linToLab(r / m, g / m, bl / m, lab, c * 3);
      } else {
        let j = 0;
        for (let y = y0 + my; y < y1 - my; y++) for (let x = x0 + mx; x < x1 - mx; x++) {
          const i = (y * w + x) * 4;
          if (rgba[i + 3] < 128) continue;
          rgbToLab(rgba[i], rgba[i + 1], rgba[i + 2], one);
          Ls[j] = one[0]; As[j] = one[1]; Bs[j] = one[2]; j++;
        }
        const mid = j >> 1;
        lab[c * 3] = Ls.subarray(0, j).sort()[mid]; lab[c * 3 + 1] = As.subarray(0, j).sort()[mid]; lab[c * 3 + 2] = Bs.subarray(0, j).sort()[mid];
      }
      labToRgb(lab[c * 3], lab[c * 3 + 1], lab[c * 3 + 2], rgb, c * 3);
    }
  }
  return { W, H, lab, rgb, opaque };
}

/** One cell per pixel (pixel art at its own size). */
export function pixelCells(w: number, h: number, rgba: ArrayLike<number>): Cells {
  const n = w * h, lab = new Float32Array(n * 3), rgb = new Uint8Array(n * 3), opaque = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (rgba[c * 4 + 3] < 128) continue;
    opaque[c] = 1;
    rgb[c * 3] = rgba[c * 4]; rgb[c * 3 + 1] = rgba[c * 4 + 1]; rgb[c * 3 + 2] = rgba[c * 4 + 2];
    rgbToLab(rgba[c * 4], rgba[c * 4 + 1], rgba[c * 4 + 2], lab, c * 3);
  }
  return { W: w, H: h, lab, rgb, opaque };
}

/** A working image: OKLab per pixel and coverage (0..1). */
export interface Work { readonly W: number; readonly H: number; readonly lab: Float32Array; readonly alpha: Float32Array }

/** Area-average the picture to W × H in premultiplied linear RGB (nearest pixel when enlarging), as OKLab. */
export function resample(w: number, h: number, rgba: ArrayLike<number>, W: number, H: number): Work {
  const n = W * H, lab = new Float32Array(n * 3), alpha = new Float32Array(n);
  const span = (i: number, from: number, to: number) => {
    const a = Math.floor(i * from / to), b = Math.max(a + 1, Math.floor((i + 1) * from / to));
    return [Math.min(a, from - 1), Math.min(b, from)] as const;
  };
  const cols = Array.from({ length: W }, (_, x) => span(x, w, W)), rows = Array.from({ length: H }, (_, y) => span(y, h, H));
  for (let y = 0; y < H; y++) {
    const [y0, y1] = rows[y];
    for (let x = 0; x < W; x++) {
      const [x0, x1] = cols[x];
      let r = 0, g = 0, b = 0, a = 0, m = 0;
      for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
        const i = (sy * w + sx) * 4, al = rgba[i + 3] / 255;
        r += LIN[rgba[i]] * al; g += LIN[rgba[i + 1]] * al; b += LIN[rgba[i + 2]] * al; a += al; m++;
      }
      const c = y * W + x;
      alpha[c] = a / m;
      if (a > 0) linToLab(r / a, g / a, b / a, lab, c * 3);
    }
  }
  return { W, H, lab, alpha };
}

/** Edge-preserving smoothing: `passes` bilateral passes (radius 2) in OKLab over opaque pixels. */
export function flatten(work: Work, passes = 2, sigmaR = 0.06): Work {
  const { W, H, alpha } = work, R = 2, ws = new Float64Array((2 * R + 1) ** 2), k = 1 / (2 * sigmaR * sigmaR);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) ws[(dy + R) * (2 * R + 1) + dx + R] = Math.exp(-(dx * dx + dy * dy) / 4.5);
  let src = work.lab;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(src.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = y * W + x, o = c * 3;
      if (alpha[c] < 0.5) { out[o] = src[o]; out[o + 1] = src[o + 1]; out[o + 2] = src[o + 2]; continue; }
      let L = 0, A = 0, B = 0, t = 0;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const d = yy * W + xx;
          if (alpha[d] < 0.5) continue;
          const q = d * 3, e0 = src[q] - src[o], e1 = src[q + 1] - src[o + 1], e2 = src[q + 2] - src[o + 2];
          const wt = ws[(dy + R) * (2 * R + 1) + dx + R] * Math.exp(-(e0 * e0 + e1 * e1 + e2 * e2) * k);
          L += wt * src[q]; A += wt * src[q + 1]; B += wt * src[q + 2]; t += wt;
        }
      }
      out[o] = L / t; out[o + 1] = A / t; out[o + 2] = B / t;
    }
    src = out;
  }
  return { W, H, lab: src, alpha };
}

/** Cells from f × f blocks of a working image: the mean color of the covered pixels; opaque when most are. */
export function blockCells(work: Work, f: number): Cells {
  const W = Math.floor(work.W / f), H = Math.floor(work.H / f), n = W * H;
  const lab = new Float32Array(n * 3), rgb = new Uint8Array(n * 3), opaque = new Uint8Array(n);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    let L = 0, A = 0, B = 0, m = 0;
    for (let y = cy * f; y < cy * f + f; y++) for (let x = cx * f; x < cx * f + f; x++) {
      const p = y * work.W + x;
      if (work.alpha[p] < 0.5) continue;
      L += work.lab[p * 3]; A += work.lab[p * 3 + 1]; B += work.lab[p * 3 + 2]; m++;
    }
    const c = cy * W + cx;
    if (m * 2 <= f * f) continue;
    opaque[c] = 1;
    lab[c * 3] = L / m; lab[c * 3 + 1] = A / m; lab[c * 3 + 2] = B / m;
    labToRgb(lab[c * 3], lab[c * 3 + 1], lab[c * 3 + 2], rgb, c * 3);
  }
  return { W, H, lab, rgb, opaque };
}
