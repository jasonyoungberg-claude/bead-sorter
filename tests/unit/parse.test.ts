// core/parse.ts: stored levels, game states, history and library entries come back valid or as a LoadError.
import { describe, it, expect } from 'vitest';
import { parseLevel, parseGameState, parseHistory, parseMeta, parseMetas, loadErrorMessage } from '../../src/core/parse.ts';
import { pack } from '../../src/core/pack.ts';
import { Game } from '../../src/core/game.ts';
import { scramble, trayPlan } from '../../src/core/level.ts';
import { asCell } from '../../src/core/brand.ts';
import { makeLevel } from './helpers.ts';
import type { LoadError } from '../../src/core/parse.ts';
import type { Result } from '../../src/core/result.ts';

const level = makeLevel(3, 2, [1, 1, 2, 2, 0, 1]);
const levelBytes = (json: unknown = { w: 3, h: 2 }, arrays = { palette: level.palette, target: level.target }) => pack(json, arrays);
const kind = <T>(r: Result<T, LoadError>) => (r.ok ? 'ok' : r.error.kind);
const detail = <T>(r: Result<T, LoadError>) => (r.ok ? '' : loadErrorMessage(r.error));

/** A game state as play/session.ts stores it, with one move in its history. */
function stateBytes(over: Record<string, unknown> = {}) {
  const st = scramble(level, 7, 'groups');
  const g = new Game(level, st);
  const i = g.beads.findIndex((b, j) => !!b && !g.isLocked(asCell(j)));
  g.moveToTray(g.selectBoard(asCell(i), true), true);
  const h = g.serializeHistory();
  return pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap, moves: g.moves, seed: 7, layout: 'groups', ...over },
    { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo });
}

describe('parseLevel', () => {
  it('reads a stored level', () => {
    const r = parseLevel(levelBytes());
    expect(r.ok && r.value).toEqual(level);
  });

  it('refuses truncated or garbled bytes', () => {
    const bytes = levelBytes();
    expect(kind(parseLevel(bytes.subarray(0, 3)))).toBe('unreadable');
    expect(kind(parseLevel(bytes.subarray(0, 20)))).toBe('unreadable'); // header cut off
    expect(kind(parseLevel(bytes.subarray(0, bytes.length - 4)))).toBe('unreadable'); // arrays cut off
    expect(kind(parseLevel(new TextEncoder().encode('hello world')))).toBe('unreadable');
  });

  it('refuses wrong types and sizes', () => {
    expect(detail(parseLevel(levelBytes({ w: '3', h: 2 })))).toMatch('board size');
    expect(detail(parseLevel(levelBytes({ w: 0, h: 2 })))).toMatch('board size');
    expect(detail(parseLevel(levelBytes(undefined, { palette: level.palette, target: Uint16Array.of(1) })))).toMatch('holes');
    expect(detail(parseLevel(levelBytes(undefined, { palette: Uint8Array.of(1, 2), target: level.target })))).toMatch('palette');
    expect(detail(parseLevel(levelBytes(undefined, { palette: level.palette, target: Uint16Array.of(1, 1, 3, 2, 0, 1) }))))
      .toMatch('not in the palette');
    // a target stored as the wrong array type
    expect(kind(parseLevel(levelBytes(undefined, { palette: level.palette, target: Uint32Array.from(level.target) as never }))))
      .toBe('invalid');
  });
});

describe('parseGameState', () => {
  it('reads a stored game, history included', () => {
    const r = parseGameState(stateBytes(), level);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ moves: 1, seed: 7, layout: 'groups' });
    expect(r.value.undo).toHaveLength(1);
    const g = new Game(level, r.value);
    expect(g.undo()).not.toBeNull(); // the history plays back
  });

  it('puts saves from an older tray plan on the current one, history included', () => {
    // A 2-color board: finishing color 1 is one move from the tray. The save has the old sizes (start 9, step 3).
    const lv = makeLevel(4, 1, [1, 1, 2, 2]);
    const g = new Game(lv, { beads: Uint16Array.of(2, 2, 1, 1), tray: new Uint32Array(3), capacity: 9, step: 3, maxCap: 12 });
    g.moveToTray(g.selectBoard(asCell(2), false), false); // 1s to the tray
    g.moveToBoard(g.selectBoard(asCell(0), false), asCell(2), false); // 2s home: color 2 done, unlocks 3
    expect(g.capacity).toBe(12);
    const h = g.serializeHistory();
    const r = parseGameState(pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap }, { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo }), lv);
    if (!r.ok) throw new Error('not read');
    const plan = trayPlan(4, 2);
    expect(r.value).toMatchObject({ capacity: plan.base + plan.step, step: plan.step, maxCap: plan.maxCap });
    expect(r.value.undo?.map((m) => m.unlock)).toEqual([-1, plan.step]);
    const back = new Game(lv, r.value);
    back.undo(); // color 2 not done any more: one step comes off
    expect(back.capacity).toBe(plan.base);
    back.redo();
    expect(back.capacity).toBe(plan.base + plan.step);
  });

  it('keeps a balancing test game on its locked tray, not the current plan', () => {
    const lv = makeLevel(4, 1, [1, 1, 2, 2]);
    const g = new Game(lv, { beads: Uint16Array.of(2, 2, 1, 1), tray: new Uint32Array(3), capacity: 9, step: 3, maxCap: 12 });
    g.moveToTray(g.selectBoard(asCell(2), false), false);
    g.moveToBoard(g.selectBoard(asCell(0), false), asCell(2), false); // color 2 done
    const h = g.serializeHistory();
    const bytes = pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap }, { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo });
    const r = parseGameState(bytes, lv, { start: 5, step: 7, seed: 1 });
    if (!r.ok) throw new Error('not read');
    expect(r.value).toMatchObject({ capacity: 12, step: 7, maxCap: 5 + 2 * 7 });
    expect(r.value.undo?.map((m) => m.unlock)).toEqual([-1, 7]);
  });

  it('reads old saves without history, moves, seed or layout', () => {
    const st = scramble(level, 3, 'groups');
    const r = parseGameState(pack({ capacity: st.capacity, step: st.step, maxCap: st.maxCap }, { beads: st.beads, tray: st.tray }), level);
    expect(r.ok && r.value.undo).toEqual([]);
    expect(r.ok && 'moves' in r.value).toBe(false);
  });

  it("refuses a state that doesn't fit the level or has the wrong types", () => {
    expect(detail(parseGameState(stateBytes({ capacity: 'lots' }), level))).toMatch('tray size');
    expect(detail(parseGameState(stateBytes(), makeLevel(3, 2, [1, 2, 2, 2, 0, 1])))).toMatch("don't fit");
    expect(kind(parseGameState(levelBytes(), level))).toBe('invalid'); // a level where a state should be
    expect(kind(parseGameState(Uint8Array.of(0, 0), level))).toBe('unreadable');
  });

  it('drops wrong-typed optional fields rather than failing', () => {
    const r = parseGameState(stateBytes({ moves: -1, seed: 'x', layout: 4 }), level);
    expect(r.ok).toBe(true);
    if (r.ok) expect(['moves', 'seed', 'layout'].filter((k) => k in r.value)).toEqual([]);
  });
});

describe('parseHistory', () => {
  const h = (...xs: number[]) => Int32Array.from(xs);
  it('reads board-to-tray, tray-to-board and board-to-board moves', () => {
    const r = parseHistory(h(1, 1, -1, 1, 0, 2, /**/ 2, 1, -1, 0, 1, 4, /**/ 1, 2, 0, 1, 1, 0, 1, 5, 2), level);
    expect(r.ok && r.value.map((m) => [m.c, m.k, m.unlock, m.from && [...m.from], m.to && [...m.to]]))
      .toEqual([[1, 1, -1, [2], null], [2, 1, -1, null, [4]], [1, 2, 0, [0, 1], [5, 2]]]);
  });

  it('refuses moves that would write outside the board or use a color not in the palette', () => {
    expect(kind(parseHistory(h(1, 1, -1, 1, 0, 6), level))).toBe('invalid'); // cell 6 on a 6-cell board
    expect(kind(parseHistory(h(1, 1, -1, 1, 0, -1), level))).toBe('invalid');
    expect(kind(parseHistory(h(3, 1, -1, 1, 0, 0), level))).toBe('invalid'); // color 3 of 2
    expect(kind(parseHistory(h(1, 1, -1, 0, 0), level))).toBe('invalid'); // from the tray to the tray
    expect(kind(parseHistory(h(1, 2, -1, 1, 0, 0), level))).toBe('invalid'); // ends mid-move
    expect(kind(parseHistory(h(1, 1, -1), level))).toBe('invalid');
  });
});

describe('parseMeta', () => {
  it('needs only an id, and fills in the rest', () => {
    const r = parseMeta({ id: 'x' });
    expect(r.ok && r.value).toEqual({ id: 'x', name: 'Untitled', w: 0, h: 0, colors: 0, cells: 0, progress: 0, done: false,
      created: 0, thumb: '' });
  });

  it('keeps valid optional fields and drops wrong-typed ones', () => {
    const r = parseMeta({ id: 'x', name: 'Cat', folder: 'Pets', started: true, played: 5, builtin: true, test: 'pair',
      progress: 1.5, done: 'yes' });
    expect(r.ok && r.value).toMatchObject({ folder: 'Pets', started: true, played: 5, builtin: true, test: 'pair', progress: 1,
      done: false });
    const s = parseMeta({ id: 'x', folder: 3, started: 'no', builtin: 'yes' });
    expect(s.ok && ['folder', 'started', 'builtin'].filter((k) => k in s.value)).toEqual([]);
  });

  it('reads a balancing test game\'s locked tray, and drops a broken one', () => {
    expect(parseMeta({ id: 'x', balance: { start: 12, step: 5, seed: 99 } })).toMatchObject({ ok: true,
      value: { balance: { start: 12, step: 5, seed: 99 } } });
    for (const balance of [{ start: 0, step: 5, seed: 1 }, { start: 3, step: -1, seed: 1 }, { start: 3, step: 1 }, 'x', null]) {
      const r = parseMeta({ id: 'x', balance });
      expect(r.ok && 'balance' in r.value).toBe(false);
    }
  });

  it('drops entries without an id, and anything that is not a list', () => {
    expect(parseMetas([{ id: 'a' }, null, 'x', { id: '' }, { id: 3 }, { id: 'b' }]).metas.map((m) => m.id)).toEqual(['a', 'b']);
    expect(parseMetas({ id: 'a' })).toEqual({ metas: [], dropped: 0 });
  });
});
