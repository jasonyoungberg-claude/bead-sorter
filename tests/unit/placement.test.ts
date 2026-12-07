import { describe, it, expect } from 'vitest';
import { holeUnits, groupFill } from '../../src/core/placement.ts';
import { rng } from '../../src/core/level.ts';
import { sampleLevels } from '../../src/core/samples.ts';
import { TEST_BOARDS } from '../../src/core/test-boards.ts';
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
    for (const mode of ['blobs', 'groups', 'patches', 'swap'] as const) {
      expect([...groupFill(level, rng(2), mode)]).toEqual([2, 2, 1, 1, 2, 2, 1, 1]);
    }
  });

  it('keeps the bead counts and never uses a hole of the same color when another is possible', () => {
    for (const { level } of sampleLevels()) {
      for (const mode of ['blobs', 'groups', 'patches', 'swap'] as const) {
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
      expect(purity(level, groupFill(level, rng(seed), 'blobs'))).toBeGreaterThan(0.8);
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

  it('blobs: a group that takes several colors gets each as a compact blob, not a ring around one point', () => {
    // Left half: one 20x20 group of color 1. Right half: four bands of 100 holes in colors 2-5, which all have
    // to go into the left half.
    const level = board('one-group'), { w, h } = level;
    expect([w, h]).toEqual([40, 20]);
    // Share of each piece's bounding box it fills, weighted by piece size, averaged over 10 seeds (a ring or a
    // thin band fills little of its box).
    const compact = (mode: 'blobs' | 'groups') => {
      let sum = 0;
      for (let seed = 1; seed <= 10; seed++) {
        for (const piece of pieces(w, h, groupFill(level, rng(seed), mode), (i) => i % w < 20)) sum += piece.length * fill(w, piece);
      }
      return sum / 4000;
    };
    expect(compact('blobs')).toBeGreaterThan(0.7);
    // The plain groups layout lays the colors down in rings around one point here (what blobs fixes).
    expect(compact('groups')).toBeLessThan(0.6);
  });

  it('blobs: small groups spill their color into neighbouring groups', () => {
    // 2x2 blocks in 4 colors: 64 groups of 4 holes, no two touching groups the same color.
    const level = board('blocks'), { w, h } = level;
    expect(holeUnits(level, rng(1)).count).toBe(64);
    // Pieces of one bead color are what a tap selects: fewer pieces, fewer one-group taps.
    let blobs = 0, groups = 0;
    for (let seed = 1; seed <= 10; seed++) {
      blobs += pieces(w, h, groupFill(level, rng(seed), 'blobs')).length;
      groups += pieces(w, h, groupFill(level, rng(seed), 'groups')).length;
    }
    expect(blobs).toBeLessThan(groups * 0.8);
  });
});

/** A Debug folder board by key (core/test-boards.ts). */
const board = (key: string) => TEST_BOARDS.find((b) => b.key === key)!.make();

/** 8-connected pieces of same-color beads (optionally only cells where `keep` is true), as cell lists. */
function pieces(w: number, h: number, beads: Uint16Array, keep: (i: number) => boolean = () => true) {
  const seen = new Uint8Array(w * h), out: number[][] = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !beads[s] || !keep(s)) continue;
    const list = [s];
    seen[s] = 1;
    for (let q = 0; q < list.length; q++) {
      const i = list[q]!, x = i % w, y = (i - x) / w;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j] || beads[j] !== beads[s] || !keep(j)) continue;
        seen[j] = 1; list.push(j);
      }
    }
    out.push(list);
  }
  return out;
}

/** How much of its bounding box a piece fills (a ring or a thin band fills little of it). */
function fill(w: number, piece: number[]) {
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (const i of piece) {
    const x = i % w, y = (i - x) / w;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return piece.length / ((x1 - x0 + 1) * (y1 - y0 + 1));
}
