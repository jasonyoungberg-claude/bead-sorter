// Cell cleanup for the pixelize pipeline: anti-aliasing removal (a lone cell that is a blend of two neighbor colors
// takes the nearer one, after Yang et al. 2011's two-color model, fitted in sRGB where editors blend) and the background mask (border flood fill in
// OKLab, plus taps that cut or restore an area).
import { rgbToLab, dist2 } from './oklab.ts';
import type { Cells } from './types.ts';

const SAME = 0.03;      // OKLab distance under which two cells count as the same color
const FIT = 0.025;      // how well the blend model must explain the cell
const EDGE = 0.1;       // the two end colors must differ at least this much
const BG_TOL = 0.06;    // background flood fill: distance from the background color
const BG_SHARE = 0.6;   // the border must be mostly one color to count as background

/** Cells with anti-aliasing blends replaced by the nearer end color. Cells in an area of 3+ similar cells stay. */
export function removeBlends(cells: Cells): Cells {
  const { W, H, lab: src, rgb: srcRgb, opaque } = cells, lab = src.slice(), rgb = srcRgb.slice();
  const nb: number[] = [], ends: number[] = [], mix = new Float64Array(3);
  const S2 = SAME * SAME, F2 = FIT * FIT, E2 = EDGE * EDGE;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!opaque[i]) continue;
    nb.length = 0;
    let similar = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx;
      if (!opaque[j]) continue;
      if (dist2(src, i, src, j) < S2) similar++;
      else nb.push(j);
    }
    if (similar >= 2 || nb.length < 2) continue;
    ends.length = 0; // distinct neighbor colors
    for (const j of nb) if (!ends.some((e) => dist2(src, e, src, j) < S2)) ends.push(j);
    // Editors blend anti-aliasing in sRGB, so the blend is fitted there.
    const r = srcRgb[i * 3], g = srcRgb[i * 3 + 1], b = srcRgb[i * 3 + 2];
    let best = F2, pick = -1;
    for (let p = 0; p < ends.length; p++) for (let q = p + 1; q < ends.length; q++) {
      const a = ends[p], c = ends[q];
      if (dist2(src, a, src, c) < E2) continue;
      const cr = srcRgb[c * 3], cg = srcRgb[c * 3 + 1], cb = srcRgb[c * 3 + 2];
      const vr = srcRgb[a * 3] - cr, vg = srcRgb[a * 3 + 1] - cg, vb = srcRgb[a * 3 + 2] - cb, len = vr * vr + vg * vg + vb * vb;
      if (len <= 0) continue;
      const t = ((r - cr) * vr + (g - cg) * vg + (b - cb) * vb) / len;
      if (t < 0.15 || t > 0.85) continue;
      rgbToLab(Math.round(cr + t * vr), Math.round(cg + t * vg), Math.round(cb + t * vb), mix);
      const d = dist2(mix, 0, src, i);
      if (d < best) { best = d; pick = t >= 0.5 ? a : c; }
    }
    if (pick < 0) continue;
    for (let k = 0; k < 3; k++) { lab[i * 3 + k] = src[pick * 3 + k]; rgb[i * 3 + k] = srcRgb[pick * 3 + k]; }
  }
  return { W, H, lab, rgb, opaque };
}

/** Flood fill (4 neighbors) from `seeds` over cells where `ok` holds. */
function flood(W: number, H: number, seeds: number[], ok: (j: number) => boolean) {
  const seen = new Uint8Array(W * H), out: number[] = [], stack: number[] = [];
  for (const s of seeds) if (!seen[s] && ok(s)) { seen[s] = 1; stack.push(s); }
  while (stack.length) {
    const i = stack.pop()!, x = i % W;
    out.push(i);
    const next = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i + W < W * H ? i + W : -1];
    for (const j of next) if (j >= 0 && !seen[j] && ok(j)) { seen[j] = 1; stack.push(j); }
  }
  return out;
}

/**
 * Gap cells (1): transparent cells, the background touching the border when `auto` is on (the border's most common
 * color, if it covers most of the border), then each tapped cell's area toggled (cut, or brought back).
 */
export function backgroundMask(cells: Cells, auto: boolean, taps: readonly number[]) {
  const { W, H, lab, opaque } = cells, n = W * H, mask = new Uint8Array(n), T2 = BG_TOL * BG_TOL;
  let solid = 0;
  for (let i = 0; i < n; i++) if (!opaque[i]) mask[i] = 1; else solid++;
  if (auto && W > 2 && H > 2) {
    const border: number[] = [];
    for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
    for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
    const edge = border.filter((i) => opaque[i]), bins = new Map<string, number[]>();
    for (const i of edge) {
      const k = `${Math.round(lab[i * 3] / 0.04)},${Math.round(lab[i * 3 + 1] / 0.04)},${Math.round(lab[i * 3 + 2] / 0.04)}`;
      const list = bins.get(k);
      if (list) list.push(i); else bins.set(k, [i]);
    }
    let top: number[] = [];
    for (const list of bins.values()) if (list.length > top.length) top = list;
    if (edge.length >= 4 && top.length >= edge.length * BG_SHARE) {
      const ref = [0, 0, 0];
      for (const i of top) for (let k = 0; k < 3; k++) ref[k] += lab[i * 3 + k] / top.length;
      const near = (j: number) => opaque[j] === 1 && dist2(lab, j, ref, 0) < T2;
      const bg = flood(W, H, edge, near);
      if (bg.length < solid * 0.95) for (const i of bg) mask[i] = 1;
    }
  }
  for (const t of taps) {
    if (t < 0 || t >= n || !opaque[t]) continue;
    const state = mask[t];
    for (const i of flood(W, H, [t], (j) => opaque[j] === 1 && mask[j] === state && dist2(lab, j, lab, t) < T2)) mask[i] = 1 - state;
  }
  return mask;
}
