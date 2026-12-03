import { describe, it, expect } from 'vitest';
import { toOklab, fromOklab, colorDistance, countColors, reduceColors, recolor } from '../../src/core/palette-reduce.js';
import { px } from './helpers.js';

const rgb = (r, g, b) => (b << 16) | (g << 8) | r;
const counts = (pairs) => new Map(pairs);

describe('OKLab', () => {
  it('round-trips sRGB colors', () => {
    for (const c of [rgb(0, 0, 0), rgb(255, 255, 255), rgb(220, 40, 40), rgb(12, 200, 99), rgb(1, 2, 250)]) {
      const [L, a, b] = toOklab(c);
      expect(fromOklab(L, a, b)).toBe(c);
    }
  });

  it('measures perceptual distance', () => {
    expect(colorDistance(rgb(0, 0, 0), rgb(255, 255, 255))).toBeCloseTo(100, 0);
    expect(colorDistance(rgb(100, 100, 100), rgb(102, 100, 100))).toBeLessThan(1);
  });
});

describe('reduceColors', () => {
  const red = rgb(220, 40, 40), red2 = rgb(226, 44, 38), blue = rgb(40, 60, 220), blue2 = rgb(44, 58, 214);
  const green = rgb(40, 200, 60);

  it('keeps every color by default', () => {
    const m = reduceColors(counts([[red, 5], [red2, 1]]));
    expect(m.get(red2)).toBe(red2);
  });

  it('merges near-duplicates into the most common member', () => {
    const m = reduceColors(counts([[red, 10], [red2, 3], [blue, 2], [blue2, 8], [green, 4]]), { merge: 4, pick: 'common' });
    expect(m.get(red2)).toBe(red);
    expect(m.get(blue)).toBe(blue2);
    expect(m.get(green)).toBe(green);
    expect(new Set(m.values()).size).toBe(3);
  });

  it('can use the average instead', () => {
    const m = reduceColors(counts([[rgb(100, 100, 100), 1], [rgb(104, 104, 104), 1]]), { merge: 5, pick: 'mean' });
    const v = m.get(rgb(100, 100, 100));
    expect(v & 255).toBeGreaterThan(100);
    expect(v & 255).toBeLessThan(104);
  });

  it('averages by default but keeps a color that merged with nothing exactly', () => {
    const m = reduceColors(counts([[red, 10], [red2, 3], [green, 4]]), { merge: 4 });
    expect(m.get(red2)).toBe(m.get(red));
    expect(m.get(red)).not.toBe(red);
    expect(m.get(green)).toBe(green);
  });

  it('caps the number of colors, folding rare close colors first', () => {
    const m = reduceColors(counts([[red, 50], [red2, 2], [blue, 50], [green, 50]]), { max: 3 });
    expect(m.get(red2)).toBe(red);
    expect(new Set(m.values()).size).toBe(3);
    const two = reduceColors(counts([[red, 50], [rgb(200, 60, 40), 40], [blue, 50], [green, 50]]), { max: 2 });
    expect(new Set(two.values()).size).toBe(2);
  });

  it('handles thousands of colors', () => {
    const c = new Map();
    for (let i = 0; i < 6000; i++) c.set(rgb(i & 255, (i >> 8) * 9, (i * 37) & 255), 1 + (i % 5));
    const m = reduceColors(c, { max: 16 });
    expect(m.size).toBe(6000);
    expect(new Set(m.values()).size).toBeLessThanOrEqual(16);
  });
});

describe('recolor', () => {
  it('maps opaque cells and keeps gaps', () => {
    const cells = Uint32Array.from([px(1, 2, 3), 0]);
    const out = recolor(cells, new Map([[rgb(1, 2, 3), rgb(9, 9, 9)]]));
    expect([...out]).toEqual([px(9, 9, 9), 0]);
    expect(countColors(out).size).toBe(1);
  });
});

describe('reduceColors rare cleanup', () => {
  it('folds colors used by few cells into their nearest color', () => {
    const red = rgb(220, 40, 40), blue = rgb(40, 60, 220), speck = rgb(200, 60, 70), dot = rgb(250, 250, 250);
    const m = reduceColors(counts([[red, 500], [blue, 480], [speck, 3], [dot, 30]]), { rare: 1 });
    expect(m.get(speck)).toBe(red);
    expect(m.get(dot)).toBe(dot); // 3% of cells: kept
  });
});
