import { describe, it, expect } from 'vitest';
import { fitGrid, gridSpans, sampleGrid } from '../../src/core/grid-fit.ts';
import { px, upscale, randomArt, addNoise, resizeSmooth } from './helpers.ts';
import type { Img } from './helpers.ts';
import type { Sampled } from '../../src/core/grid-fit.ts';

const PAL = [[230, 40, 50], [40, 190, 70], [40, 70, 220], [245, 215, 40], [20, 20, 25], [240, 240, 240]];
const ART = randomArt(24, 18, PAL);

/** Fraction of cells whose sampled color is within `tol` per channel of the art's pixel. */
function matchRate(s: Sampled, art: Img, tol = 40) {
  if (s.W !== art.w || s.H !== art.h) return 0;
  let ok = 0;
  for (let i = 0; i < s.cells.length; i++) {
    const a = s.cells[i]!, b = art.px[i]!;
    if ([0, 8, 16].every((sh) => Math.abs(((a >>> sh) & 255) - ((b >>> sh) & 255)) <= tol)) ok++;
  }
  return ok / s.cells.length;
}

describe('fitGrid', () => {
  it('finds a whole-number upscale through noise', () => {
    const img = addNoise(upscale(ART, 6), 10);
    const g = fitGrid(img.w, img.h, img.px)!;
    expect(g).toMatchObject({ px: 6, ox: 0, py: 6, oy: 0 });
    expect(matchRate(sampleGrid(img.w, img.h, img.px, g), ART)).toBe(1);
  });

  it('finds a fractional, smoothed, shifted resize', () => {
    for (const [f, shift] of [[5.5, 0], [7.3, 3], [3.25, 1]] as const) {
      const img = addNoise(resizeSmooth(ART, f, shift), 6);
      const g = fitGrid(img.w, img.h, img.px)!;
      expect(g).not.toBeNull();
      expect(Math.abs(g.px - f)).toBeLessThan(0.03);
      expect(Math.abs(g.py - f)).toBeLessThan(0.03);
      expect(matchRate(sampleGrid(img.w, img.h, img.px, g), ART)).toBeGreaterThan(0.97);
    }
  });

  it('finds no grid in noisy 1:1 art', () => {
    const img = addNoise(randomArt(80, 60, PAL, 11), 10);
    expect(fitGrid(img.w, img.h, img.px)).toBeNull();
  });

  it('finds no grid in a flat image', () => {
    const img = { w: 40, h: 40, px: new Uint32Array(1600).fill(px(9, 9, 9)) };
    expect(fitGrid(img.w, img.h, img.px)).toBeNull();
  });
});

describe('gridSpans', () => {
  it('splits an axis into cells, keeping edge cells that are at least a quarter visible', () => {
    expect([...gridSpans(8, 4, 0)]).toEqual([0, 4, 4, 8]);
    expect([...gridSpans(10, 4, 3)]).toEqual([0, 3, 3, 7, 7, 10]);
    expect([...gridSpans(9, 8, 1)]).toEqual([1, 9]); // a 1 px sliver of an 8 px cell is dropped
    expect([...gridSpans(5, 1, 0)].length).toBe(10);
  });
});

describe('sampleGrid', () => {
  it('copies pixels for a 1:1 grid', () => {
    const s = sampleGrid(ART.w, ART.h, ART.px, { px: 1, ox: 0, py: 1, oy: 0 });
    expect(s.W).toBe(ART.w);
    expect([...s.cells]).toEqual([...ART.px]);
  });

  it('ignores a stray pixel inside a cell', () => {
    const img = upscale(ART, 5);
    img.px[2 * img.w + 2] = px(1, 2, 3); // middle of the first cell
    const s = sampleGrid(img.w, img.h, img.px, { px: 5, ox: 0, py: 5, oy: 0 });
    expect(s.cells[0]).toBe(ART.px[0]);
  });
});
