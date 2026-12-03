import { describe, it, expect } from 'vitest';
import { autoSettings, processImage, trimGaps, PIXELS } from '../../src/core/import-pipeline.js';
import { pixelsFromAscii, upscale, addNoise, resizeSmooth } from './helpers.js';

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
  const base = { grid: PIXELS, bg: { mode: 'off', colors: [], tol: 6 }, colors: { merge: 0, max: 0, pick: 'common' } };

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
