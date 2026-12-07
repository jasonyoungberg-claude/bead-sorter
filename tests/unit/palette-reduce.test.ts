import { describe, it, expect } from 'vitest';
import { toOklab, fromOklab, colorDistance, countColors, countEdges, reduceColors, recolor } from '../../src/core/palette-reduce.ts';
import { px } from './helpers.ts';

const rgb = (r: number, g: number, b: number) => (b << 16) | (g << 8) | r;
const counts = (pairs: [number, number][]) => new Map(pairs);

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
    const v = m.get(rgb(100, 100, 100))!;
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

describe('reduceColors with memory distance', () => {
  const hx = (h: string) => rgb(...([1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number]));

  it('merges look-alikes that OKLab calls far apart', () => {
    const black = hx('#000000'), near = hx('#0b0b0b'), red = hx('#d9473f');
    const c = counts([[black, 10], [near, 5], [red, 5]]);
    expect(reduceColors(c, { merge: 8, pick: 'common' }).get(near)).toBe(near); // OKLab: 15 apart
    const m = reduceColors(c, { alike: 0.5, pick: 'common' });
    expect(m.get(near)).toBe(black);
    expect(m.get(red)).toBe(red);
  });

  it('merges look-alikes first when capping the number of colors', () => {
    const blacks = [hx('#000000'), hx('#161616')], greens = [hx('#3a7a3a'), hx('#3a6a6a')];
    const c = counts([...blacks, ...greens].map((x): [number, number] => [x, 10]));
    expect(reduceColors(c, { max: 3, pick: 'common' }).get(greens[1]!)).toBe(greens[0]); // closer in OKLab
    const m = reduceColors(c, { max: 3, pick: 'common', alikeFirst: true });
    expect(m.get(blacks[1]!)).toBe(blacks[0]); // closer in memory
    expect(m.get(greens[1]!)).toBe(greens[1]);
  });

  it('keeps a thin outline between two big areas', () => {
    const W = 11, H = 10, A = hx('#4060c0'), B = hx('#4c6ccc'), line = hx('#3050b0');
    const cells = new Uint32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cells[y * W + x] = (0xff000000 | (x < 5 ? A : x === 5 ? line : B)) >>> 0;
    const c = countColors(cells), edges = countEdges(cells, W);
    expect(edges.get(line)!.get(A)).toBe(H);
    expect(reduceColors(c, { max: 2, pick: 'common' }, edges).get(line)).not.toBe(line);
    const m = reduceColors(c, { max: 2, pick: 'common', outlines: true }, edges);
    expect(m.get(line)).toBe(line);
    expect(m.get(B)).toBe(A);
  });

  it('keeps saturation when averaging different hues', () => {
    const a = hx('#d04040'), b = hx('#d09040'), c = counts([[a, 10], [b, 10]]);
    const chroma = (x: number) => Math.hypot(toOklab(x)[1], toOklab(x)[2]);
    const flat = reduceColors(c, { max: 1 }).get(a), kept = reduceColors(c, { max: 1, pick: 'vivid' }).get(a);
    expect(chroma(kept!)).toBeGreaterThan(chroma(flat!));
    expect(Math.abs(toOklab(kept!)[0] - toOklab(flat!)[0])).toBeLessThan(0.01);
  });
});
