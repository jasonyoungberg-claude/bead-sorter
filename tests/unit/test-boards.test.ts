import { describe, it, expect } from 'vitest';
import { TEST_BOARDS } from '../../src/core/test-boards.ts';
import { scramble } from '../../src/core/level.ts';
import { Game } from '../../src/core/game.ts';
import { assignSymbols, SIMILARITY, NO_SYMBOL } from '../../src/core/symbols.ts';
import type { Level } from '../../src/core/types.ts';
import { memoryDistanceRGB } from '../../src/core/memory-distance.ts';
import type { Vision } from '../../src/core/memory-distance.ts';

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
    expect(by['many']!.make().palette.length / 3).toBe(256);
    expect(by['shades']!.make().palette.length / 3).toBe(16);
    const big = by['big']!.make();
    expect([big.w, big.h]).toEqual([512, 512]);
    const islands = by['islands']!.make();
    expect(islands.target.filter((t) => t === 0).length).toBeGreaterThan(0);
  });

  it('look-alike boards exercise the symbols', () => {
    const by = Object.fromEntries(TEST_BOARDS.map((b) => [b.key, b]));
    const syms = (level: Level, vision?: Vision, rule = SIMILARITY.close) => [...assignSymbols(level.palette, rule, vision).slice(1)];
    const marked = (...a: Parameters<typeof syms>) => syms(...a).map((s) => s !== NO_SYMBOL);
    const rgbOf = (level: Level, c: number) => [...level.palette.subarray(c * 3 - 3, c * 3)];
    // Each color vision's band (4 colors per band, in order) holds two pairs that only look alike with that vision.
    const vision = by['vision']!.make();
    (['protan', 'deutan', 'tritan'] as const).forEach((v, band) => {
      const s = syms(vision, v);
      for (const c of [band * 4 + 1, band * 4 + 3]) {
        expect(s[c - 1]).not.toBe(s[c]);
        if (c !== 11) expect(memoryDistanceRGB(rgbOf(vision, c), rgbOf(vision, c + 1))).toBeGreaterThan(SIMILARITY.close.share);
      }
    });
    expect(marked(by['scene']!.make(), 'typical').filter(Boolean).length).toBeGreaterThan(10);
    const grays = by['grays']!.make();
    expect(grays.palette.length / 3).toBeGreaterThan(16); // more look-alikes than symbols
    expect(marked(grays, 'typical', SIMILARITY.similar).filter((m) => !m)).toHaveLength(1); // all but one
    // Shade ramps: close colors (within the share distance) never show the same symbol.
    const ramps = by['ramps']!.make(), s = syms(ramps, 'typical'), n = s.length;
    expect(s.filter((x) => x !== NO_SYMBOL).length).toBeGreaterThan(5);
    for (let i = 1; i <= n; i++) for (let j = i + 1; j <= n; j++) {
      if (s[i - 1] === NO_SYMBOL || s[i - 1] !== s[j - 1]) continue;
      expect(memoryDistanceRGB(rgbOf(ramps, i), rgbOf(ramps, j))).toBeGreaterThanOrEqual(SIMILARITY.close.share);
    }
  });
});
