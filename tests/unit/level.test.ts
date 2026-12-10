import { describe, it, expect } from 'vitest';
import { scramble, trayPlan, rng, LAYOUTS, isLayout } from '../../src/core/level.ts';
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
  it('starts at 0.33 × N^0.6 rounded to a multiple of 4 and adds a quarter of that per color, at least 8 and 2', () => {
    expect(trayPlan(105, 4)).toEqual({ base: 8, step: 2, maxCap: 16 });
    expect(trayPlan(250, 11)).toEqual({ base: 8, step: 2, maxCap: 30 });
    expect(trayPlan(2500, 14)).toEqual({ base: 36, step: 9, maxCap: 162 });
    expect(trayPlan(44496, 16)).toEqual({ base: 204, step: 51, maxCap: 1020 });
  });
  it('follows a given tuning', () => {
    const t = { coef: 0.2, exp: 0.7, round: 1, minStart: 6, stepShare: 0.25, minStep: 2 };
    expect(trayPlan(250, 11, t)).toEqual({ base: 10, step: 3, maxCap: 43 });
    expect(trayPlan(100, 2, { ...t, round: 8 })).toEqual({ base: 8, step: 2, maxCap: 12 });
    expect(trayPlan(100, 2, { ...t, minStart: 1, coef: 0.01, stepShare: 0, minStep: 0 })).toEqual({ base: 1, step: 0, maxCap: 1 });
  });
  it('lets every color unlock the same step', () => {
    for (const [N, C] of [[2, 2], [105, 4], [279, 12], [2287, 15], [4096, 256], [1 << 22, 32]] as const) {
      const p = trayPlan(N, C);
      expect(p.step).toBeGreaterThanOrEqual(2);
      expect(p.maxCap).toBe(p.base + C * p.step);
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
