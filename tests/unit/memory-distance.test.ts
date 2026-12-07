// Memory distance (core/memory-distance.ts) and color names (core/color-names.ts).
import { describe, it, expect } from 'vitest';
import { memoryDistanceRGB as M, memoryDistance, seen, closePairs, confusion, noticeable } from '../../src/core/memory-distance.ts';
import { nameDistribution, nameOverlap, topName } from '../../src/core/color-names.ts';
import type { ClosePair, Seen, Vision } from '../../src/core/memory-distance.ts';

const hex = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number];
const m = (a: string, b: string, v?: Vision) => M(hex(a), hex(b), v);

describe('memoryDistance', () => {
  it('is zero for one color and symmetric', () => {
    expect(m('#336699', '#336699')).toBe(0);
    expect(m('#d9473f', '#4f8f41')).toBeCloseTo(m('#4f8f41', '#d9473f'), 10);
  });
  it('treats near-blacks as look-alikes, unlike OKLab', () => {
    expect(m('#000000', '#0b0b0b')).toBeLessThan(0.5);
    expect(m('#000000', '#161616')).toBeLessThan(1);
  });
  it('rates clearly different colors as safe and close shades as look-alikes', () => {
    expect(m('#d9473f', '#4f8f41')).toBeGreaterThan(3);
    expect(m('#74a4db', '#79a9de')).toBeLessThan(0.5);
  });
  it('counts a lightness difference more than the same saturation difference', () => {
    const light = m('#6080c0', '#7090d0'), sat = m('#6080c0', '#5578c8');
    expect(light).toBeGreaterThan(sat);
  });
  it('does not shrink the difference between a color and gray', () => {
    expect(m('#9370db', '#a0a0a0')).toBeGreaterThan(3);
  });
  it('follows color vision: red and green collapse for deuteranopes', () => {
    expect(m('#d9473f', '#4f8f41', 'deutan')).toBeLessThan(1);
    expect(m('#d9473f', '#4f8f41', 'mono')).toBeLessThan(1);
  });
  it('uses bigger thresholds for smaller beads, blue-yellow most', () => {
    const big = noticeable(1), small = noticeable(0.25);
    expect(small.L / big.L).toBeLessThan(small.b / big.b);
    expect(confusion(0)).toBe(1);
    expect(confusion(3)).toBeLessThan(0.02);
  });
});

describe('closePairs', () => {
  it('finds every close pair and counts the middle of a shade ramp closer', () => {
    const cols = ['#4a8a3c', '#56964a', '#62a258', '#d9473f'].map((h) => seen(...hex(h)));
    const pairs = closePairs(cols, 3);
    const at = (i: number, j: number) => pairs.find((p) => p.i === i && p.j === j)!;
    expect(at(0, 1).M).toBeLessThan(at(0, 2).M);
    expect(pairs.some((p) => p.j === 3)).toBe(false);
    const direct = M(hex('#4a8a3c'), hex('#56964a'));
    expect(at(0, 1).M).toBeCloseTo(direct * 0.8, 5); // #56964a sits between its two neighbors
  });
  it('finds every pair a brute-force search finds on a larger palette', () => {
    const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(5);
    const cols = Array.from({ length: 150 }, () => seen(rnd() * 255, rnd() * 255, rnd() * 255));
    const found = new Set(closePairs(cols, 1.2).map((p) => p.i + ',' + p.j));
    let n = 0;
    for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
      if (memoryDistance(cols[i]!, cols[j]!) < 1.2) { n++; expect(found.has(i + ',' + j)).toBe(true); }
    }
    expect(n).toBeGreaterThan(0);
  });
  it('keeps each color\'s nearest neighbors in a crowded palette, including colors far from the crowd', () => {
    const cols: Seen[] = [];
    for (let r = 0; r < 12; r++) for (let g = 0; g < 12; g++) for (let b = 0; b < 6; b++) cols.push(seen(100 + r, 100 + g * 2, 100 + b * 3));
    cols.push(seen(...hex('#2e7d32')), seen(...hex('#34843a'))); // two greens far from the gray crowd
    const per = 6, pairs = closePairs(cols, 3, per), n = cols.length;
    const mine = Array.from({ length: n }, (): ClosePair[] => []);
    for (const p of pairs) { mine[p.i]!.push(p); mine[p.j]!.push(p); }
    for (const i of [0, 77, 500, 863]) {
      const best = [...Array(n).keys()].filter((j) => j !== i).map((j) => memoryDistance(cols[i]!, cols[j]!)).sort((a, b) => a - b);
      expect(mine[i]!.length).toBeGreaterThanOrEqual(per);
      expect(Math.min(...mine[i]!.map((p) => p.M))).toBeLessThanOrEqual(best[0]! + 1e-9);
    }
    expect(pairs.some((p) => p.i === n - 2 && p.j === n - 1)).toBe(true);
    expect(pairs.length).toBeLessThan(n * per * 2);
  });
});

describe('color names', () => {
  it('names common colors', () => {
    expect(topName(seen(116, 164, 219).lab)).toMatch(/blue/);
    expect(topName(seen(0, 0, 0).lab)).toBe('black');
    expect(topName(seen(217, 71, 63).lab)).toMatch(/red/);
  });
  it('gives similar colors overlapping names and different colors none', () => {
    const d = (h: string) => nameDistribution(seen(...hex(h)).lab);
    expect(nameOverlap(d('#74a4db'), d('#79a9de'))).toBeGreaterThan(0.9);
    expect(nameOverlap(d('#d9473f'), d('#4f8f41'))).toBeLessThan(0.1);
    const p = d('#336699');
    expect(p.p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
  });
});
