import { describe, it, expect } from 'vitest';
import { scramble, trayPlan, rng, LAYOUTS, isLayout, TRAY_MAX } from '../../src/core/level.ts';
import { sampleLevels } from '../../src/core/samples.ts';
import { Game } from '../../src/core/game.ts';
import { makeLevel } from './helpers.ts';

const counts = (arr: ArrayLike<number> & Iterable<number>, n: number) => {
  const c = new Array(n + 1).fill(0);
  for (const v of arr) c[v]++;
  return c;
};

describe('rng', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = rng(42), b = rng(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('trayPlan', () => {
  it('scales with the average color within limits', () => {
    expect(trayPlan(105, 4)).toEqual({ base: 8, step: 3, maxCap: 20 });
    expect(trayPlan(250, 11)).toEqual({ base: 7, step: 2, maxCap: 29 });
    expect(trayPlan(1000, 14)).toEqual({ base: 21, step: 7, maxCap: 119 });
    expect(trayPlan(30, 10)).toEqual({ base: 6, step: 1, maxCap: 16 });
  });
  it('lowers the step for the whole board, not for late colors, on big boards', () => {
    expect(trayPlan(2500, 14)).toEqual({ base: 54, step: 7, maxCap: 152 });
    expect(trayPlan(10000, 20)).toEqual({ base: 64, step: 4, maxCap: 144 });
    expect(trayPlan(1 << 22, 300)).toEqual({ base: 64, step: 1, maxCap: 364 });
  });
  it('lets every color unlock the same step', () => {
    for (const [N, C] of [[105, 4], [279, 12], [2287, 15], [44496, 16], [4096, 256]] as const) {
      const p = trayPlan(N, C);
      expect(p.step).toBeGreaterThan(0);
      expect(p.maxCap).toBe(p.base + C * p.step);
      expect(p.maxCap <= TRAY_MAX || p.step === 1).toBe(true);
    }
  });
});

describe('scramble', () => {
  for (const { name, level } of sampleLevels()) {
    for (const layout of LAYOUTS) {
      it(`${name} (${layout}): same beads, mostly out of place, deterministic`, () => {
        const n = level.palette.length / 3;
        const st = scramble(level, 1234, layout);
        expect(counts(st.beads, n)).toEqual(counts(level.target, n));
        const again = scramble(level, 1234, layout);
        expect([...again.beads]).toEqual([...st.beads]);

        let placed = 0, N = 0;
        for (let i = 0; i < level.target.length; i++) {
          if (!level.target[i]) { expect(st.beads[i]).toBe(0); continue; }
          N++;
          if (st.beads[i] === level.target[i]) placed++;
        }
        // A color covering more than half the board must leave (2f - 1) of the board in place; beyond that,
        // almost every bead should start in a hole of another color.
        const f = Math.max(...counts(level.target, n).slice(1)) / N;
        expect(placed / N).toBeLessThan(Math.max(0, 2 * f - 1) + 0.05);

        const plan = trayPlan(N, counts(level.target, n).slice(1).filter(Boolean).length);
        expect(st).toMatchObject({ capacity: plan.base, step: plan.step, maxCap: plan.maxCap });
        expect([...st.tray].every((v) => v === 0)).toBe(true);

        const g = new Game(level, st);
        expect(g.won).toBe(false);
      });
    }
  }
});

describe('scramble own-color repair', () => {
  it('leaves the fewest beads possible in their own color, in every layout', () => {
    // Checkerboards (where the random search alone could miss a partner), the samples, and a dominant color.
    const checker = makeLevel(12, 12, Array.from({ length: 144 }, (_, i) => ((i % 12) + ((i / 12) | 0)) % 2 + 1));
    const dominant = makeLevel(10, 10, Array.from({ length: 100 }, (_, i) => (i % 10 < 7 ? 1 : 2 + (i % 3))));
    for (const level of [checker, dominant, ...sampleLevels().map((s) => s.level)]) {
      const n = level.palette.length / 3, c = counts(level.target, n);
      const N = level.target.length - c[0];
      const least = Math.max(0, 2 * Math.max(...c.slice(1)) - N);
      for (const layout of LAYOUTS) {
        for (let seed = 1; seed <= 6; seed++) {
          const { beads } = scramble(level, seed, layout);
          let own = 0;
          for (let i = 0; i < beads.length; i++) if (level.target[i] && beads[i] === level.target[i]) own++;
          expect(own, `${layout} seed ${seed}`).toBe(least);
        }
      }
    }
  });
});

describe('scramble layouts', () => {
  it('uses the default layout when none is given, and knows its layout names', () => {
    const { level } = sampleLevels()[0]!;
    expect([...scramble(level, 5).beads]).toEqual([...scramble(level, 5, LAYOUTS[0]).beads]);
    expect(isLayout('clumpy')).toBe(true);
    expect(isLayout('nonsense')).toBe(false);
  });
});
