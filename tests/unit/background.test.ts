import { describe, it, expect } from 'vitest';
import { guessBackground, removeBackground, backgroundMask, areaAt, isBackgroundColor, KEEP, CUT, ENCLOSED } from '../../src/core/background.ts';
import { pixelsFromAscii } from './helpers.ts';

const PAL = { w: [250, 250, 250], v: [246, 248, 247], r: [220, 40, 40], k: [10, 10, 10],
  a: [200, 200, 200], b: [255, 255, 255] };
const rgbOf = (c: number[]) => (c[2]! << 16) | (c[1]! << 8) | c[0]!;
const gaps = (cells: Uint32Array) => [...cells].map((p) => ((p >>> 24) < 128 ? '.' : '#')).join('');

const RING = pixelsFromAscii([
  'wwwwwww',
  'wkkkkkw',
  'wkwwwkw',
  'wkwrwkw',
  'wkwwwkw',
  'wkkkkkv',
], PAL);

describe('guessBackground', () => {
  it('picks the main border color', () => {
    expect(guessBackground(RING.w, RING.h, RING.px)).toEqual([rgbOf(PAL.w)]);
  });

  it('finds a baked-in transparency checker', () => {
    const img = pixelsFromAscii(['ababab', 'barrba', 'arrrrb', 'bababa'], PAL);
    expect(new Set(guessBackground(img.w, img.h, img.px))).toEqual(new Set([rgbOf(PAL.a), rgbOf(PAL.b)]));
  });

  it('finds nothing on a busy or transparent border', () => {
    const busy = pixelsFromAscii(['rkwa', 'kwwr', 'awwk', 'krab'], PAL);
    expect(guessBackground(busy.w, busy.h, busy.px)).toEqual([]);
    const clear = pixelsFromAscii(['....', '.rr.', '....'], PAL);
    expect(guessBackground(clear.w, clear.h, clear.px)).toEqual([]);
  });
});

describe('removeBackground', () => {
  const bg = { colors: [rgbOf(PAL.w)], tol: 6 };

  it('removes only what connects to the edge', () => {
    const out = removeBackground(RING.w, RING.h, RING.px, { ...bg, mode: 'edges' });
    expect(gaps(out)).toBe(
      '.......' +
      '.#####.' +
      '.#####.' +
      '.#####.' +
      '.#####.' +
      '.#####.'); // the near-white corner pixel matches within tolerance; the inside white is enclosed
  });

  it('removes every match in "all" mode', () => {
    const out = removeBackground(RING.w, RING.h, RING.px, { ...bg, mode: 'all' });
    expect(gaps(out).slice(14, 21)).toBe('.#...#.');
  });

  it('leaves the picture alone when off', () => {
    expect([...removeBackground(RING.w, RING.h, RING.px, { ...bg, mode: 'off' })]).toEqual([...RING.px]);
  });
});

// A white background, a black ring with a white hole inside (enclosed background), a white eye inside the art
// (enclosed too, but art) and a red bead in the hole.
const DONUT = pixelsFromAscii([
  'wwwwwwwww',
  'wkkkkkkkw',
  'wkwwwkwkw',
  'wkwrwkkkw',
  'wkwwwkkkw',
  'wkkkkkkkw',
  'wwwwwwwww',
], PAL);
const at = (x: number, y: number) => y * DONUT.w + x;

describe('backgroundMask', () => {
  const bg = { colors: [rgbOf(PAL.w)], tol: 6, mode: 'edges' as const };

  it('marks enclosed background-colored beads', () => {
    const { mask, enclosed } = backgroundMask(DONUT.w, DONUT.h, DONUT.px, bg);
    expect(mask[at(0, 0)]).toBe(CUT);
    expect(mask[at(2, 2)]).toBe(ENCLOSED);
    expect(mask[at(6, 2)]).toBe(ENCLOSED);
    expect(mask[at(3, 3)]).toBe(KEEP);
    expect(enclosed).toBe(9);
  });

  it('removes an area picked by hand, and only that area', () => {
    const { mask, enclosed } = backgroundMask(DONUT.w, DONUT.h, DONUT.px, bg, { cut: [at(2, 2)] });
    expect(mask[at(4, 4)]).toBe(CUT);
    expect(mask[at(3, 3)]).toBe(KEEP); // a different color inside the hole stays
    expect(mask[at(6, 2)]).toBe(ENCLOSED);
    expect(enclosed).toBe(1);
  });

  it('keeps an area picked by hand in "all" mode', () => {
    const all = { ...bg, mode: 'all' as const };
    expect(backgroundMask(DONUT.w, DONUT.h, DONUT.px, all).mask[at(6, 2)]).toBe(CUT);
    const { mask, enclosed } = backgroundMask(DONUT.w, DONUT.h, DONUT.px, all, { keep: [at(6, 2)] });
    expect(mask[at(6, 2)]).toBe(KEEP);
    expect(mask[at(2, 2)]).toBe(CUT);
    expect(enclosed).toBe(0); // kept by hand is not offered again
  });

  it('cuts an area of an art color by its own color', () => {
    const out = removeBackground(DONUT.w, DONUT.h, DONUT.px, bg, { cut: [at(3, 3)] });
    expect(out[at(3, 3)]).toBe(0);
    expect(out[at(2, 2)]).not.toBe(0);
  });

  it('does nothing when off', () => {
    const { mask } = backgroundMask(DONUT.w, DONUT.h, DONUT.px, { ...bg, mode: 'off' }, { cut: [at(2, 2)] });
    expect(mask.every((v) => v === KEEP)).toBe(true);
  });
});

describe('areaAt', () => {
  it('floods background colors together, other colors by themselves', () => {
    const bg = { colors: [rgbOf(PAL.w)], tol: 6 };
    const sum = (a: Uint8Array) => a.reduce((n, v) => n + v, 0);
    expect(sum(areaAt(DONUT.w, DONUT.h, DONUT.px, bg, at(2, 2)))).toBe(8);
    expect(sum(areaAt(DONUT.w, DONUT.h, DONUT.px, bg, at(3, 3)))).toBe(1);
    expect(isBackgroundColor(bg, rgbOf(PAL.v))).toBe(true);
    expect(isBackgroundColor(bg, rgbOf(PAL.r))).toBe(false);
  });
});
