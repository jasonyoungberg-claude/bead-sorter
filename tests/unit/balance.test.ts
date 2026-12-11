// Tray balancing tests: the values a test gets, which board it plays, the stored record and the export.
import { describe, it, expect } from 'vitest';
import {
  boardStats, scaleX, formulaTray, designPoint, factorOf, pickTest, parseBalanceRecord, parseFeedback, activeMs,
  balanceExport, SPREAD,
} from '../../src/core/balance.ts';
import type { BalanceRecord, PastTest, TestBoard } from '../../src/core/balance.ts';
import { makeLevel } from './helpers.ts';

const board = (id: string, N: number, C = 10, L = Math.round(N / 4)): TestBoard => ({ id, name: id, N, C, L });

describe('tray values', () => {
  it('reads beads, colors and the largest color', () => {
    expect(boardStats(makeLevel(3, 2, [1, 1, 1, 0, 3, 3], 4))).toEqual({ N: 5, C: 2, L: 3 });
  });

  it('is the research formula at the centre, with floors of 4 and 1', () => {
    // Bulbasaur: 840 beads, 14 colors, largest 227 → start 26, step 17.
    const s = { N: 840, C: 14, L: 227 };
    expect(scaleX(s)).toBeCloseTo(227 + 3 * Math.sqrt(840));
    expect(formulaTray(s)).toEqual({ start: 26, step: 17 });
    expect(formulaTray({ N: 4, C: 4, L: 1 }, 0.4, 0.4)).toEqual({ start: 4, step: 1 });
    expect(formulaTray(s, 2, 0.5)).toEqual({ start: 52, step: 8 });
  });

  it('starts at the centre and spreads every prefix over the square', () => {
    expect(designPoint(0)).toEqual([0.5, 0.5]);
    expect(factorOf(0.5)).toBe(1);
    expect(factorOf(0)).toBeCloseTo(2 ** -SPREAD);
    const pts = Array.from({ length: 12 }, (_, k) => designPoint(k));
    for (const [u, v] of pts) { expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(1); expect(v).toBeLessThan(1); }
    // Every quadrant gets a point within the first 8 tests, and no two of 12 are closer than 0.15.
    const quad = new Set(pts.slice(0, 8).map(([u, v]) => (u < 0.5 ? 0 : 1) + (v < 0.5 ? 0 : 2)));
    expect(quad.size).toBe(4);
    let min = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) {
      min = Math.min(min, Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1]));
    }
    expect(min).toBeGreaterThan(0.15);
  });
});

describe('pickTest', () => {
  const boards = [board('small', 150), board('mid', 900), board('big', 6000)];

  it('needs boards', () => { expect(pickTest([], [], 0)).toBeNull(); });

  it('starts on the median-size board at the centre values', () => {
    const p = pickTest(boards, [], 0)!;
    expect(p.board.id).toBe('mid');
    expect([p.a, p.b]).toEqual([1, 1]);
    expect({ start: p.start, step: p.step }).toEqual(formulaTray(boards[1]!));
  });

  it('spreads tests over boards: each board is played before any is played twice', () => {
    const past: PastTest[] = [];
    const seen: string[] = [];
    for (let k = 0; k < 6; k++) {
      const p = pickTest(boards, past, k)!;
      seen.push(p.board.id);
      past.push({ source: p.board.id, N: p.board.N, u: p.u, v: p.v });
    }
    expect(new Set(seen.slice(0, 3)).size).toBe(3);
    expect(new Set(seen.slice(3)).size).toBe(3);
  });

  it('with one board, keeps going through the design points', () => {
    const one = [board('only', 500)];
    const past: PastTest[] = [];
    const vals = new Set<string>();
    for (let k = 0; k < 5; k++) {
      const p = pickTest(one, past, k)!;
      vals.add(`${p.start}/${p.step}`);
      past.push({ source: 'only', N: 500, u: p.u, v: p.v });
    }
    expect(vals.size).toBe(5);
  });
});

const record = (over: Partial<BalanceRecord> = {}): BalanceRecord => ({
  k: 2, source: { id: 's', name: 'Src' }, created: 1000, start: 20, step: 9, a: 0.8, b: 1.3, u: 0.4, v: 0.6,
  stats: { N: 6, C: 2, L: 4 }, seed: 42, layout: 'blobs', feedback: null, events: [], ...over,
});

describe('balancing records', () => {
  it('round-trips through JSON', () => {
    const rec = record({ feedback: { score: 7, tray: 'small', text: 'tight', at: 5 }, events: [
      { t: 1, e: 'open' }, { t: 2, e: 'move', c: 1, k: 2, from: [0, 1], to: null, cap: 20, tray: 2, done: 0, unlocked: 0 },
      { t: 3, e: 'full', want: 30, free: 1 }, { t: 4, e: 'leave' }] });
    expect(parseBalanceRecord(JSON.parse(JSON.stringify(rec)))).toEqual({ ok: true, value: rec });
  });

  it('drops broken events and feedback values, but refuses missing values', () => {
    const r = parseBalanceRecord({ ...record(), events: [{ t: 1, e: 'open' }, { t: 'x', e: 'open' }, { t: 2, e: 'jump' },
      { t: 3, e: 'move', c: 1, k: 1, from: [-1], to: null, cap: 1, tray: 1, done: 0, unlocked: 0 }],
    feedback: { score: 11, tray: 'huge', text: 3 } });
    expect(r.ok && r.value.events).toEqual([{ t: 1, e: 'open' }]);
    expect(r.ok && r.value.feedback).toEqual({ score: null, tray: null, text: '', at: 0 });
    expect(parseBalanceRecord({ ...record(), start: 'big' }).ok).toBe(false);
    expect(parseBalanceRecord({ ...record(), stats: null }).ok).toBe(false);
    expect(parseBalanceRecord(null).ok).toBe(false);
    expect(parseFeedback({ score: 3.4 })).toMatchObject({ score: 3 });
  });

  it('counts play time without breaks or time away', () => {
    expect(activeMs([{ t: 0, e: 'open' }, { t: 5000, e: 'win' }, { t: 500000, e: 'leave' }, { t: 900000, e: 'open' },
      { t: 901000, e: 'leave' }])).toBe(5000 + 60000 + 1000);
  });

  it('exports games with their board, values and log', () => {
    const level = makeLevel(3, 2, [1, 1, 2, 1, 1, 2]);
    level.palette.set([255, 0, 0, 0, 128, 255]);
    const out = balanceExport([{ id: 'g', name: 'Test 3: Src', rec: record(), level,
      outcome: { won: false, moves: 3, progress: 0.5, colorsDone: 1, capacity: 29 }, current: { start: 8, step: 2 } }], { version: 'x' }, 0);
    expect(out).toMatchObject({ format: 'bead-sorter-balancing', version: 1, exported: '1970-01-01T00:00:00.000Z' });
    expect(out.games[0]).toMatchObject({ k: 2, values: { start: 20, step: 9 }, seed: 42, current: { start: 8, step: 2 },
      board: { N: 6, C: 2, L: 4, w: 3, h: 2, palette: ['#ff0000', '#0080ff'], target: [1, 1, 2, 1, 1, 2] } });
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  });
});
