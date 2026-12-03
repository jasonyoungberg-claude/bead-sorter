import { describe, it, expect } from 'vitest';
import { TEST_BOARDS } from '../../src/core/test-boards.js';
import { scramble } from '../../src/core/level.js';
import { Game } from '../../src/core/game.js';

describe('test boards', () => {
  it('have unique keys and names', () => {
    expect(new Set(TEST_BOARDS.map((b) => b.key)).size).toBe(TEST_BOARDS.length);
    expect(new Set(TEST_BOARDS.map((b) => b.name)).size).toBe(TEST_BOARDS.length);
  });

  for (const b of TEST_BOARDS.filter((b) => b.key !== 'huge')) {
    it(`${b.name}: valid level, every color used, playable`, () => {
      const level = b.make();
      const n = level.palette.length / 3;
      expect(level.target.length).toBe(level.w * level.h);
      expect(n).toBeGreaterThanOrEqual(2);
      const used = new Set(level.target);
      used.delete(0);
      expect(used.size).toBe(n);
      expect(Math.max(...used)).toBe(n);
      const g = new Game(level, scramble(level, 1));
      expect(g.colorCount).toBe(n);
      expect(g.won).toBe(false);
    });
  }

  it('sizes and colors are what the names say', () => {
    const by = Object.fromEntries(TEST_BOARDS.map((b) => [b.key, b]));
    expect(by.many.make().palette.length / 3).toBe(256);
    expect(by.shades.make().palette.length / 3).toBe(16);
    const big = by.big.make();
    expect([big.w, big.h]).toEqual([512, 512]);
    const islands = by.islands.make();
    expect(islands.target.filter((t) => t === 0).length).toBeGreaterThan(0);
  });
});
