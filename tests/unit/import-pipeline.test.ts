import { describe, it, expect } from 'vitest';
import { autoSettings, processImage, trimGaps, applyBackground, tapBackground, cellAt, PIXELS } from '../../src/core/import-pipeline.ts';
import { sampleGrid } from '../../src/core/grid-fit.ts';
import { pixelsFromAscii, upscale, addNoise, resizeSmooth } from './helpers.ts';
import type { BgResult, ImportBg, ImportSettings } from '../../src/core/import-pipeline.ts';

const PAL = { w: [250, 250, 250], r: [220, 40, 40], k: [10, 10, 10], y: [240, 220, 40], b: [40, 60, 220] };
const ART = pixelsFromAscii([
  'wwwwwwwwww',
  'wwkkkkkkww',
  'wkrrrrrrkw',
  'wkryyyyrkw',
  'wkrybbyrkw',
  'wkryyyyrkw',
  'wkrrrrrrkw',
  'wwkkkkkkww',
  'wwwwwwwwww',
], PAL);

describe('autoSettings', () => {
  it('keeps clean art exact', () => {
    const img = upscale(ART, 4);
    const a = autoSettings(img.w, img.h, img.px);
    expect(a.detect.how).toBe('exact');
    expect(a.settings.grid).toEqual({ px: 4, ox: 0, py: 4, oy: 0 });
    expect(a.settings.colors.merge).toBe(0);
    expect(a.settings.bg.mode).toBe('off');
    expect(a.bgGuess).toEqual([(250 << 16) | (250 << 8) | 250]);
  });

  it('fits a grid and merges noise on a resized, noisy picture', () => {
    const img = addNoise(resizeSmooth(ART, 6.4, 2), 8);
    const a = autoSettings(img.w, img.h, img.px);
    expect(a.detect.how).toBe('fit');
    const r = processImage(img.w, img.h, img.px, a.settings);
    expect([r.level.w, r.level.h]).toEqual([ART.w, ART.h]);
    expect(r.level.palette.length / 3).toBe(5);
  });

  it('leaves 1:1 art alone', () => {
    expect(autoSettings(ART.w, ART.h, ART.px).settings.grid).toEqual(PIXELS);
  });
});

describe('processImage', () => {
  const base: ImportSettings = { grid: PIXELS, bg: { mode: 'off', colors: [], tol: 6 }, colors: { merge: 0, max: 0, pick: 'common' } };

  it('removes the background and trims the empty margin', () => {
    const r = processImage(ART.w, ART.h, ART.px, { ...base, bg: { mode: 'edges', colors: [(250 << 16) | (250 << 8) | 250], tol: 6 } });
    expect([r.level.w, r.level.h]).toEqual([8, 7]);
    expect(r.level.palette.length / 3).toBe(4);
    expect(r.level.target[0]).toBe(0); // the corner outside the rounded outline is a gap
  });

  it('caps the number of colors', () => {
    const r = processImage(ART.w, ART.h, ART.px, { ...base, colors: { merge: 0, max: 3, pick: 'common' } });
    expect(r.level.palette.length / 3).toBe(3);
    expect(r.sourceColors).toBe(5);
  });

  it('refuses to make an empty board', () => {
    expect(() => processImage(ART.w, ART.h, ART.px, { ...base, bg: { mode: 'all', colors: [0xfafafa, 0x0a0a0a, 0x2828dc, 0x28dcf0, 0xdc3c28], tol: 6 } })).toThrow();
  });
});

describe('trimGaps', () => {
  it('crops transparent rows and columns', () => {
    const img = pixelsFromAscii(['....', '.r..', '..r.', '....'], PAL);
    const t = trimGaps(img.w, img.h, img.px);
    expect([t.W, t.H, t.x0, t.y0]).toEqual([2, 2, 1, 1]);
  });
});

describe('margins and carried-over settings', () => {
  it('crops transparent margins even with background removal off', () => {
    const img = pixelsFromAscii(['.....', '..r..', '.rkr.', '.....'], PAL);
    const r = processImage(img.w, img.h, img.px, { grid: PIXELS, bg: { mode: 'off', colors: [], tol: 6 },
      colors: { merge: 0, max: 0, pick: 'common' } });
    expect([r.level.w, r.level.h]).toEqual([3, 2]);
  });

  it('applies another picture\'s choices but detects grid and background per picture', () => {
    const img = upscale(ART, 3);
    const a = autoSettings(img.w, img.h, img.px, { bg: { mode: 'edges', tol: 6, colors: [0x123456] },
      colors: { merge: 3, rare: 0, max: 4, pick: 'mean' } });
    expect(a.settings.grid.px).toBe(3);
    expect(a.settings.bg).toEqual({ mode: 'edges', tol: 6, colors: [(250 << 16) | (250 << 8) | 250] });
    expect(a.settings.colors).toEqual({ merge: 3, rare: 0, max: 4, pick: 'mean' });
  });
});

describe('tapBackground', () => {
  // 3x upscale: a white background, a black ring around a white hole, a white eye in the black part.
  const DONUT = upscale(pixelsFromAscii([
    'wwwwwwwww',
    'wkkkkkkkw',
    'wkwwwkwkw',
    'wkwrwkkkw',
    'wkwwwkkkw',
    'wkkkkkkkw',
    'wwwwwwwww',
  ], PAL), 3);
  const sm = sampleGrid(DONUT.w, DONUT.h, DONUT.px, { px: 3, ox: 0, py: 3, oy: 0 });
  const W = (250 << 16) | (250 << 8) | 250;
  const beads = (bg: ImportBg) => { const c = applyBackground(sm, bg); return c.cells.filter((p) => p >>> 24).length; };
  const tap = (bg: ImportBg, x: number, y: number, cur: BgResult | null = null) => tapBackground(sm, bg, x * 3 + 1.5, y * 3 + 1.5, cur)!;

  it('finds the cell under a point', () => {
    expect(cellAt(sm, 7.5, 4)).toBe(1 * 9 + 2);
    expect(cellAt(sm, -1, 4)).toBe(-1);
    expect(cellAt(sm, 27, 4)).toBe(-1);
  });

  it('removes an enclosed area, then brings it back', () => {
    const bg = { mode: 'edges' as const, colors: [W], tol: 6 };
    expect(beads(bg)).toBe(35);
    const cut = tap(bg, 2, 2);
    expect(cut.cut).toHaveLength(1);
    expect(cut.colors).toEqual([W]);
    expect(beads(cut)).toBe(27);
    expect(applyBackground(sm, cut).enclosed).toBe(1);
    const back = tap(cut, 4, 4); // anywhere in the same area
    expect(back.cut).toEqual([]);
    expect(beads(back)).toBe(35);
  });

  it('keeps a removed area that is part of the art', () => {
    const bg = { mode: 'all' as const, colors: [W], tol: 6 };
    expect(beads(bg)).toBe(26);
    const kept = tap(bg, 6, 2);
    expect(kept.keep).toHaveLength(1);
    expect(beads(kept)).toBe(27);
    expect(tap(kept, 6, 2).keep).toEqual([]);
  });

  it('picks a new color and turns removal on', () => {
    const bg = { mode: 'off' as const, colors: [], tol: 6 };
    const on = tap(bg, 0, 0);
    expect(on).toMatchObject({ mode: 'edges', colors: [W] });
    expect(on.cut || []).toEqual([]); // the edge already removes it
    expect(beads(on)).toBe(35);
    // An enclosed color that isn't background: Outside can't reach it, so only its area goes; the colors stay
    const red = tap(on, 3, 3);
    expect(red.colors).toEqual([W]);
    expect(red.cut).toHaveLength(1);
    expect(beads(red)).toBe(34);
  });

  it('flips the tapped cell every time, even when a picked area no longer matters', () => {
    const K = (10 << 16) | (10 << 8) | 10;
    // Cut the hole, then pick black too: everything but red goes, and the hand-picked cut no longer changes anything
    const both = { ...tap({ mode: 'edges', colors: [W], tol: 6 }, 2, 2), colors: [W, K] };
    expect(beads(both)).toBe(1);
    const back = tap(both, 4, 4); // dropping the cut alone would change nothing: the area is kept instead
    expect(back.cut).toEqual([]);
    expect(back.keep).toHaveLength(1);
    expect(beads(back)).toBeGreaterThan(1);
  });

  it('reuses the cache only to the same result', () => {
    const bg = { mode: 'edges' as const, colors: [W], tol: 6 };
    const first = applyBackground(sm, bg), next = tap(bg, 2, 2, first);
    const warm = applyBackground(sm, next, first.cache), cold = applyBackground(sm, next);
    expect(warm.enclosed).toBe(cold.enclosed);
    expect([...warm.mask!]).toEqual([...cold.mask!]);
    expect([...warm.cells]).toEqual([...cold.cells]);
  });

  it('turns removal back on with the picked colors', () => {
    expect(tap({ mode: 'off', colors: [W], tol: 6 }, 0, 0)).toEqual({ mode: 'edges', colors: [W], tol: 6 });
  });

  it('ignores taps outside the picture', () => {
    expect(tapBackground(sm, { mode: 'edges', colors: [W], tol: 6 }, -5, 3)).toBe(null);
  });
});
