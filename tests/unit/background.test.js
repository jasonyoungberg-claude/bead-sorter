import { describe, it, expect } from 'vitest';
import { guessBackground, removeBackground } from '../../src/core/background.js';
import { pixelsFromAscii } from './helpers.js';

const PAL = { w: [250, 250, 250], v: [246, 248, 247], r: [220, 40, 40], k: [10, 10, 10],
  a: [200, 200, 200], b: [255, 255, 255] };
const rgbOf = (c) => (c[2] << 16) | (c[1] << 8) | c[0];
const gaps = (cells) => [...cells].map((p) => ((p >>> 24) < 128 ? '.' : '#')).join('');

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
