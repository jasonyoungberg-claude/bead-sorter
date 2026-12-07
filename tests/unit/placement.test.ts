import { describe, it, expect } from 'vitest';
import { holeUnits, groupFill } from '../../src/core/placement.ts';
import { rng } from '../../src/core/level.ts';
import { sampleLevels } from '../../src/core/samples.ts';
import { makeLevel } from './helpers.ts';
import type { Level } from '../../src/core/types.ts';

const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;

/** Is the cell list one 8-connected piece? */
function connected(w: number, h: number, list: number[]) {
  const set = new Set(list), seen = new Set([list[0]]), q = [list[0]];
  while (q.length) {
    const i = q.pop()!, x = i % w, y = (i - x) / w;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy, j = ny * w + nx;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); }
    }
  }
  return seen.size === set.size;
}

/** Share of holes whose bead matches the most common bead in their group. */
function purity(level: Level, beads: Uint16Array) {
  const u = holeUnits(level, rng(1));
  let good = 0;
  for (let k = 0; k < u.count; k++) {
    const m = new Map();
    for (let p = u.start[k]!; p < u.start[k + 1]!; p++) m.set(beads[u.cells[p]!], (m.get(beads[u.cells[p]!]) || 0) + 1);
    good += Math.max(...m.values());
  }
  return good / u.start[u.count]!;
}

// Two-color stripes plus a separate blob: 1 = left column block, 2 = right block, 3 = a corner island.
const stripes = makeLevel(6, 4, [
  1, 1, 1, 2, 2, 2,
  1, 1, 1, 2, 2, 2,
  1, 1, 0, 0, 2, 2,
  0, 0, 0, 3, 3, 3,
]);

describe('holeUnits', () => {
  it('splits holes into connected same-color groups, each listed once from its seed outward', () => {
    const u = holeUnits(stripes, rng(3));
    expect(u.count).toBe(3);
    const all = [...u.cells].sort((a, b) => a - b);
    expect(all).toEqual([...stripes.target.keys()].filter((i) => stripes.target[i]));
    for (let k = 0; k < u.count; k++) {
      const list = [...u.cells.slice(u.start[k], u.start[k + 1])];
      expect(list.every((i) => stripes.target[i] === u.color[k])).toBe(true);
      // every prefix of the BFS order is connected, so a partly filled group is one blob
      for (let p = 1; p <= list.length; p++) expect(connected(6, 4, list.slice(0, p))).toBe(true);
    }
  });

  it('counts diagonal neighbours as touching', () => {
    const u = holeUnits(makeLevel(3, 3, [1, 2, 2, 2, 1, 2, 2, 2, 1]), rng(1));
    expect(u.count).toBe(2);
  });

  it('cuts big groups into connected patches of about the requested size', () => {
    const level = makeLevel(20, 20, new Array(400).fill(1));
    const u = holeUnits(level, rng(9), 25);
    expect(u.count).toBe(16);
    for (let k = 0; k < u.count; k++) {
      expect(connected(20, 20, [...u.cells.slice(u.start[k], u.start[k + 1])])).toBe(true);
    }
  });
});

describe('groupFill', () => {
  it('fills each group with a single other color when the counts allow it', () => {
    // Two equal halves: each half can only take the other's beads.
    const level = makeLevel(4, 2, [1, 1, 2, 2, 1, 1, 2, 2]);
    for (const mode of ['groups', 'patches', 'swap'] as const) {
      expect([...groupFill(level, rng(2), mode)]).toEqual([2, 2, 1, 1, 2, 2, 1, 1]);
    }
  });

  it('keeps the bead counts and never uses a hole of the same color when another is possible', () => {
    for (const { level } of sampleLevels()) {
      for (const mode of ['groups', 'patches', 'swap'] as const) {
        const n = level.palette.length / 3, beads = groupFill(level, rng(11), mode);
        const want = new Array(n + 1).fill(0), got = new Array(n + 1).fill(0);
        let placed = 0, N = 0;
        for (let i = 0; i < beads.length; i++) {
          want[level.target[i]!]++; got[beads[i]!]++;
          if (level.target[i]) { N++; if (beads[i] === level.target[i]) placed++; }
          else expect(beads[i]).toBe(0);
        }
        expect(got).toEqual(want);
        const f = Math.max(...want.slice(1)) / N;
        expect(placed / N).toBeLessThanOrEqual(Math.max(0, 2 * f - 1) + 1e-9);
      }
    }
  });

  it('gives each group mostly one color, much more than random placement', () => {
    // 12 color bands of uneven width; random placement would give each band a mix of everything.
    const w = 60, h = 40, t = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t.push(1 + Math.floor(((x + y) % 48) / 4));
    const level = makeLevel(w, h, t);
    for (let seed = 1; seed <= 5; seed++) {
      expect(purity(level, groupFill(level, rng(seed), 'groups'))).toBeGreaterThan(0.8);
      expect(purity(level, groupFill(level, rng(seed), 'swap'))).toBeGreaterThan(0.8);
    }
  });

  it('swap mode fills all groups of a color with the same other color', () => {
    // Checkerboard of 2x2 blocks in 4 colors with equal counts: a pure color swap is always possible.
    const w = 16, h = 16, t = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t.push(1 + ((x >> 1) % 2) + 2 * ((y >> 1) % 2));
    const level = makeLevel(w, h, t);
    const beads = groupFill(level, rng(4), 'swap');
    const map = new Map();
    for (let i = 0; i < t.length; i++) {
      if (!map.has(t[i])) map.set(t[i], beads[i]);
      expect(beads[i]).toBe(map.get(t[i]));
      expect(beads[i]).not.toBe(t[i]);
    }
  });
});
