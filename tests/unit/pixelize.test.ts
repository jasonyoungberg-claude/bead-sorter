// Pixelize pipeline (core/pixelize/): OKLab, grid recovery from damaged pixel art, blend removal, background,
// palette merging and separation by memory distance, checkerboard mixing, routes and play metrics.
import { describe, it, expect } from 'vitest';
import { rgbToLab, labToRgb } from '../../src/core/pixelize/oklab.ts';
import { detectGrid } from '../../src/core/pixelize/grid.ts';
import { pixelCells } from '../../src/core/pixelize/cells.ts';
import { removeBlends, backgroundMask } from '../../src/core/pixelize/cleanup.ts';
import { buildPalette, stepAt, maxValid } from '../../src/core/pixelize/palette.ts';
import { expandChecker } from '../../src/core/pixelize/assign.ts';
import { playMetrics } from '../../src/core/pixelize/metrics.ts';
import { analyze, createPixelizer, pixelize } from '../../src/core/pixelize/pixelize.ts';
import { DEFAULT_PIX_OPTIONS } from '../../src/core/pixelize/types.ts';
import { memoryDistanceRGB } from '../../src/core/memory-distance.ts';
import type { PixelizeOptions } from '../../src/core/pixelize/types.ts';

type RGB = readonly [number, number, number];
const BG: RGB = [240, 240, 240], INK: RGB = [20, 20, 30], RED: RGB = [200, 60, 50], PINK: RGB = [250, 180, 170], BLUE: RGB = [40, 40, 200];
const PAL = [BG, INK, RED, PINK, BLUE];

/** A 20 × 16 sprite: an outlined red blob with two blue eyes and a pink highlight on a light background. */
function sprite() {
  const w = 20, h = 16, s = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x - 9.5) / 7, dy = (y - 7.5) / 6, r = dx * dx + dy * dy;
    s[y * w + x] = r < 0.75 ? 2 : r < 1 ? 1 : 0;
  }
  s[5 * w + 7] = 4; s[5 * w + 12] = 4; s[4 * w + 10] = 3; s[4 * w + 11] = 3;
  return { w, h, s };
}

/** The sprite upscaled by `scale` (fractional allowed), with uniform noise of ± `noise` per channel and an optional
 * 3 × 3 blur: the kinds of damage pixel art picks up on the way to the player. */
function damaged(scale: number, noise = 0, blur = false, seed = 1) {
  const { w: sw, h: sh, s } = sprite(), w = Math.round(sw * scale), h = Math.round(sh * scale);
  const px = new Uint8ClampedArray(w * h * 4);
  let r = seed;
  const rnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = PAL[s[Math.min(sh - 1, Math.floor(y / scale)) * sw + Math.min(sw - 1, Math.floor(x / scale))]!]!;
    for (let k = 0; k < 3; k++) px[(y * w + x) * 4 + k] = c[k]! + (rnd() - 0.5) * 2 * noise;
    px[(y * w + x) * 4 + 3] = 255;
  }
  if (blur) {
    const src = px.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) {
      let t = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) t += src[((y + dy) * w + x + dx) * 4 + k]! * (dx || dy ? 1 : 4);
      px[(y * w + x) * 4 + k] = t / 12;
    }
  }
  return { w, h, px };
}

const run = (w: number, h: number, px: ArrayLike<number>, o: Partial<PixelizeOptions> = {}) => pixelize(w, h, px, { ...DEFAULT_PIX_OPTIONS, ...o });
const near = (a: ArrayLike<number>, i: number, b: RGB, tol = 6) => [0, 1, 2].every((k) => Math.abs(a[i * 3 + k]! - b[k]!) <= tol);

describe('OKLab', () => {
  it('round-trips sRGB bytes', () => {
    const lab = new Float64Array(3), out = new Uint8Array(3);
    for (const c of [[0, 0, 0], [255, 255, 255], [12, 200, 99], [250, 3, 77], [128, 128, 128]]) {
      rgbToLab(c[0]!, c[1]!, c[2]!, lab); labToRgb(lab[0]!, lab[1]!, lab[2]!, out);
      expect([...out]).toEqual(c);
    }
    rgbToLab(255, 255, 255, lab);
    expect(lab[0]).toBeCloseTo(1, 3);
  });
});

describe('detectGrid', () => {
  it('recovers the 20 × 16 grid from clean, fractional, noisy and blurred upscales', () => {
    for (const [scale, noise, blur] of [[4, 0, false], [3.5, 0, false], [5, 8, false], [6.5, 10, true], [8, 12, true]] as const) {
      const { w, h, px } = damaged(scale, noise, blur), g = detectGrid(w, h, px);
      expect(g, `scale ${scale}`).not.toBeNull();
      expect([g!.xs.length - 1, g!.ys.length - 1], `scale ${scale}`).toEqual([20, 16]);
    }
  });
  it('finds no grid in pixel art at its own size or in a noisy gradient', () => {
    const { w, h, px } = damaged(1);
    expect(detectGrid(w, h, px)).toBeNull();
    const W = 200, H = 150, photo = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { photo[i * 4] = (i % W) + Math.random() * 20; photo[i * 4 + 1] = 100; photo[i * 4 + 2] = i / W; photo[i * 4 + 3] = 255; }
    expect(detectGrid(W, H, photo)).toBeNull();
  });
});

describe('pixel art route', () => {
  it('rebuilds the sprite cell for cell from a noisy upscale, background cut', () => {
    const { w: sw, s } = sprite(), { w, h, px } = damaged(5, 8);
    const res = run(w, h, px);
    expect(res.route).toBe('pixel');
    expect(res.colors).toBe(4);
    for (let i = 0; i < res.labels.length; i++) {
      const want = s[Math.floor(i / sw) * sw + (i % sw)]!, got = res.labels[i]!;
      if (want === 0) expect(got).toBe(0);
      else expect(near(res.palette, got - 1, PAL[want]!)).toBe(true);
    }
  });
  it('keeps the background when asked, and a tap cuts an area or brings it back', () => {
    const { w, h, px } = damaged(4);
    const P = createPixelizer(w, h, px), base = { ...DEFAULT_PIX_OPTIONS };
    expect(P.run({ ...base, background: false }).colors).toBe(5);
    const cut = P.run(base), corner = cut.tapAt(0, 0);
    expect(cut.labels[0]).toBe(0);
    expect(P.run({ ...base, taps: [corner] }).labels[0]).not.toBe(0);
    const eye = cut.tapAt(7, 5);
    expect(P.run({ ...base, background: false, taps: [eye] }).labels[5 * 20 + 7]).toBe(0);
  });
});

describe('removeBlends', () => {
  it('gives an anti-aliased fringe cell the nearer end color, and keeps real shading areas', () => {
    const W = 6, H = 3, px = new Uint8ClampedArray(W * H * 4);
    const put = (x: number, y: number, c: RGB) => { const i = (y * W + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, x < 3 ? INK : BG);
    put(3, 1, [60, 60, 70]); // a blend, mostly ink: the edge's anti-aliasing
    const out = removeBlends(pixelCells(W, H, px));
    expect([...out.rgb.subarray(27, 30)]).toEqual([...INK]);
    for (let y = 0; y < H; y++) put(3, y, [60, 60, 70]); // a whole column: a real color
    const kept = removeBlends(pixelCells(W, H, px));
    expect([...kept.rgb.subarray(27, 30)]).toEqual([60, 60, 70]);
  });
});

describe('backgroundMask', () => {
  it('cuts the border color only when it covers most of the border', () => {
    const { w, h, px } = damaged(1), cells = pixelCells(w, h, px);
    const mask = backgroundMask(cells, true, []);
    expect(mask[0]).toBe(1);
    expect(mask[7 * w + 9]).toBe(0);
    expect(backgroundMask(cells, false, []).every((v) => v === 0)).toBe(true);
  });
});

describe('buildPalette', () => {
  /** Cells of two colors, `a` on `na` cells and `b` on the rest. */
  const two = (a: RGB, b: RGB, na: number, n = 100) => {
    const px = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) { const c = i < na ? a : b; px.set([...c, 255], i * 4); }
    return pixelCells(n, 1, px);
  };
  const opts = { distinct: 1, vision: 'typical' as const, mean: false, start: 64 };
  it('merges a small look-alike into its neighbor color', () => {
    const cells = two([116, 164, 219], [121, 169, 222], 2), use = new Uint8Array(100).fill(1);
    const tree = buildPalette(cells.lab, cells.rgb, new Float32Array(100).fill(1), use, opts);
    expect(maxValid(tree)).toBe(1);
    const loose = buildPalette(cells.lab, cells.rgb, new Float32Array(100).fill(1), use, { ...opts, distinct: 0 });
    expect(maxValid(loose)).toBe(2);
  });
  it('pushes two big look-alikes apart in lightness instead of merging them', () => {
    const a: RGB = [200, 120, 60], b: RGB = [185, 100, 55];
    expect(memoryDistanceRGB(a, b)).toBeLessThan(1);
    const cells = two(a, b, 50), tree = buildPalette(cells.lab, cells.rgb, new Float32Array(100).fill(1), new Uint8Array(100).fill(1), opts);
    const st = stepAt(tree, 2)!;
    expect(st.k).toBe(2);
    expect(memoryDistanceRGB(st.rgb.subarray(0, 3), st.rgb.subarray(3, 6))).toBeGreaterThanOrEqual(1);
  });
  it('merges two big variants of one color (noise) rather than separating them', () => {
    const cells = two([110, 130, 190], [100, 125, 200], 50);
    const tree = buildPalette(cells.lab, cells.rgb, new Float32Array(100).fill(1), new Uint8Array(100).fill(1), opts);
    expect(maxValid(tree)).toBe(1);
  });
});

describe('checkerboard mixing', () => {
  it('turns a big mixed area into a checker whose colors each form one group, and drops a small one', () => {
    const W = 8, H = 8, k = 2, labels = new Int32Array(W * H).fill(2); // label 2 = the mix of colors 0 and 1
    labels[0] = 0;
    const lab = new Float32Array(W * H * 3), pal = new Float32Array([0.4, 0, 0, 0.6, 0, 0]);
    expandChecker(labels, W, H, k, [[0, 1]], lab, pal);
    for (let y = 0; y < H; y++) for (let x = 1; x < W; x++) if (y * W + x) expect(labels[y * W + x]).toBe((x + y) % 2 ? 1 : 0);
    const full = Uint16Array.from(labels, (l) => l + 1), rgb = new Uint8Array([90, 90, 90, 150, 150, 150]);
    const m = playMetrics(full, W, H, rgb, pal, lab, 'typical');
    expect(m.groupsPerColor).toBe(1);
    expect(m.singles).toBe(0);
    const small = new Int32Array(9).fill(2);
    expandChecker(small, 3, 3, k, [[0, 1]], new Float32Array(27).fill(0.45), pal);
    expect([...small].every((l) => l === 0)).toBe(true);
  });
});

describe('playMetrics', () => {
  it('counts beads, groups of one and colors', () => {
    const labels = Uint16Array.from([1, 1, 0, 2, 0, 0, 0, 0, 1]), lab = new Float32Array(27);
    const m = playMetrics(labels, 3, 3, new Uint8Array([0, 0, 0, 255, 255, 255]), new Float32Array(6), lab, 'typical');
    expect(m.beads).toBe(4);
    expect(m.colors).toBe(2);
    expect(m.singles).toBeCloseTo(2 / 4);
    expect(m.minM).toBeGreaterThan(3);
  });
});

describe('routes', () => {
  it('sends pixel art, flat drawings and photos down their own routes', () => {
    const art = damaged(6);
    expect(analyze(art.w, art.h, art.px).autoRoute).toBe('pixel');
    const W = 400, H = 300, flat = new Uint8ClampedArray(W * H * 4), photo = new Uint8ClampedArray(W * H * 4);
    let r = 3;
    const rnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, inside = Math.hypot(x - 200, y - 150) < 100;
      const f = inside ? RED : BG;
      for (let k = 0; k < 3; k++) { flat[i + k] = f[k]! + (rnd() - 0.5) * 6; photo[i + k] = (k ? y : x) * 0.6 + (rnd() - 0.5) * 40; }
      flat[i + 3] = photo[i + 3] = 255;
    }
    expect(analyze(W, H, flat).autoRoute).toBe('flat');
    expect(analyze(W, H, photo).autoRoute).toBe('photo');
    const res = run(W, H, photo);
    expect(res.route).toBe('photo');
    expect(res.metrics.minM).toBeGreaterThanOrEqual(1);
    expect(res.level.palette.length / 3).toBe(res.colors);
  });
});
