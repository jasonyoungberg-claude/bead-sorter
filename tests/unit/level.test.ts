import { describe, it, expect } from 'vitest';
import { scramble, trayPlan, rng, LAYOUTS } from '../../src/core/level.ts';
import { sampleLevels } from '../../src/core/samples.ts';
import { Game } from '../../src/core/game.ts';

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
  it('scales with board size within limits', () => {
    expect(trayPlan(100)).toEqual({ base: 6, step: 2, maxCap: 24 });
    expect(trayPlan(10000)).toEqual({ base: 40, step: 12, maxCap: 160 });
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

        const plan = trayPlan(N, n);
        expect(st).toMatchObject({ capacity: plan.base, step: plan.step, maxCap: plan.maxCap });
        expect([...st.tray].every((v) => v === 0)).toBe(true);

        const g = new Game(level, st);
        expect(g.won).toBe(false);
      });
    }
  }
});

describe('scramble layouts', () => {
  it('falls back to the default layout for an unknown name (old settings)', () => {
    const { level } = sampleLevels()[0];
    expect([...scramble(level, 5, 'nonsense').beads]).toEqual([...scramble(level, 5, LAYOUTS[0]).beads]);
    expect([...scramble(level, 5).beads]).toEqual([...scramble(level, 5, LAYOUTS[0]).beads]);
  });
});
