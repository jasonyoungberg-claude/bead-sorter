import { describe, it, expect } from 'vitest';
import { Game, stateFitsLevel } from '../../src/core/game.ts';
import { parseHistory } from '../../src/core/parse.ts';
import { makeLevel, makeState } from './helpers.ts';
import type { MoveRecord, MoveResult } from '../../src/core/types.ts';
import { asCell, asColor } from '../../src/core/brand.ts';

// 4x1 board: holes want [1,1,2,2]; beads start swapped as [2,2,1,1].
function swapped(opts?: { capacity?: number; step?: number; maxCap?: number }) {
  const level = makeLevel(4, 1, [1, 1, 2, 2]);
  return new Game(level, makeState([2, 2, 1, 1], 2, opts));
}

describe('Game setup', () => {
  it('counts beads, correct beads and colors', () => {
    const level = makeLevel(3, 2, [1, 1, 2, 2, 0, 1]);
    const g = new Game(level, makeState([1, 2, 1, 2, 0, 1], 2));
    expect(g.N).toBe(5);
    expect(g.correctTotal).toBe(3);
    expect(g.colorCount).toBe(2);
    expect(g.doneColors).toBe(0);
    expect(g.won).toBe(false);
  });

  it('treats a bead in its own color as locked', () => {
    const g = new Game(makeLevel(2, 1, [1, 2]), makeState([1, 1], 2));
    expect(g.isLocked(asCell(0))).toBe(true);
    expect(g.isLocked(asCell(1))).toBe(false);
    expect(g.selectBoard(asCell(0), false)).toBeNull();
  });
});

describe('selection', () => {
  it('selects the touching same-color beads that are not locked', () => {
    // 4x2: color-2 beads at 0,1,4 touch by edges; 7 is separate.
    const level = makeLevel(4, 2, [1, 1, 1, 1, 1, 1, 1, 1]);
    const g = new Game(level, makeState([2, 2, 1, 1, 2, 1, 1, 2], 2));
    const sel = g.selectBoard(asCell(0), false)!;
    expect(sel.color).toBe(2);
    expect([...sel.cells].sort()).toEqual([0, 1, 4]);
    expect(g.selCount(sel)).toBe(3);
  });

  it('beads touching only at a corner are connected', () => {
    // 3x3: a diagonal of color-2 beads from the top-left to the bottom-right corner.
    const level = makeLevel(3, 3, [1, 1, 1, 1, 1, 1, 1, 1, 1]);
    const g = new Game(level, makeState([2, 1, 1, 1, 2, 1, 1, 1, 2], 2));
    expect([...g.selectBoard(asCell(8), false)!.cells].sort()).toEqual([0, 4, 8]);
    // The anti-diagonal wraps neither around rows nor past the edges.
    const g2 = new Game(makeLevel(3, 2, [1, 1, 1, 1, 1, 1]), makeState([1, 1, 2, 2, 1, 1], 2));
    expect([...g2.selectBoard(asCell(2), false)!.cells]).toEqual([2]);
  });

  it('a long press adds one loose bead of the selection\'s color', () => {
    // 4x2, every hole wants color 1: color-2 beads at 0 and 1 (one group), 3 and 7 (another), a color-3 bead at 5.
    const g = new Game(makeLevel(4, 2, [1, 1, 1, 1, 1, 1, 1, 1]), makeState([2, 2, 0, 2, 0, 3, 0, 2], 3));
    const sel = g.selectBoard(asCell(0), false)!;
    const more = g.addToBoard(sel, asCell(3))!;
    expect([...more.cells]).toEqual([...sel.cells, 3]); // just the bead, not its group; it flies last
    expect(more.color).toBe(2);
    expect(g.addToBoard(more, asCell(3))).toBeNull(); // already selected
    expect(g.addToBoard(sel, asCell(5))).toBeNull(); // another color
    expect(g.addToBoard(sel, asCell(2))).toBeNull(); // an empty hole
    const locked = new Game(makeLevel(2, 1, [1, 2]), makeState([2, 2], 2));
    expect(locked.addToBoard(locked.selectBoard(asCell(0), false)!, asCell(1))).toBeNull(); // fused in place
  });

  it('a long press on a selected bead puts just that one down', () => {
    const g = new Game(makeLevel(4, 1, [1, 1, 1, 1]), makeState([2, 2, 2, 0], 2));
    const sel = g.selectBoard(asCell(0), false)!;
    const rest = g.removeFromBoard(sel, asCell(1))!;
    expect([...rest.cells]).toEqual([...sel.cells].filter((c) => c !== 1));
    expect(rest.depth?.length).toBe(2);
    expect(g.removeFromBoard(sel, asCell(3))).toBe(sel); // not selected: nothing changes
    const one = g.selectBoard(asCell(0), true)!;
    expect(g.removeFromBoard(one, asCell(0))).toBeNull(); // the last bead: nothing left selected
  });

  it('long-press selects a single bead', () => {
    const g = swapped();
    const sel = g.selectBoard(asCell(0), true)!;
    expect([...sel.cells]).toEqual([0]);
    expect(sel.single).toBe(true);
  });

  it('cannot select an empty hole or an empty tray color', () => {
    const g = new Game(makeLevel(2, 1, [1, 2]), makeState([0, 1], 2));
    expect(g.selectBoard(asCell(0), false)).toBeNull();
    expect(g.selectTray(asColor(1), false)).toBeNull();
  });
});

describe('moves', () => {
  it('moves a selection to the tray up to its free space', () => {
    const g = swapped({ capacity: 1, step: 1, maxCap: 4 });
    const sel = g.selectBoard(asCell(0), false)!;
    const res = g.moveToTray(sel, false)!;
    expect((res as MoveResult).rec.k).toBe(1);
    expect(g.trayCount).toBe(1);
    expect(g.tray[2]).toBe(1);
    expect(g.moveToTray(g.selectBoard(asCell(1), false), false)).toEqual({ full: true });
  });

  it('only drops into empty holes of the selected color, filling touching holes', () => {
    const g = swapped();
    g.moveToTray(g.selectBoard(asCell(0), false), false); // holes 0,1 now empty
    const sel = g.selectBoard(asCell(2), false)!; // color 1 beads at 2,3
    expect(g.moveToBoard(sel, asCell(3), false)).toBeNull(); // occupied
    const res = g.moveToBoard(sel, asCell(0), false)!;
    expect(res.rec.k).toBe(2);
    expect([...g.beads]).toEqual([1, 1, 0, 0]);
    expect(g.isLocked(asCell(0)) && g.isLocked(asCell(1))).toBe(true);
  });

  it('fills empty holes that touch only at a corner', () => {
    // 3x3 diagonal of color-1 holes, emptied; color-1 beads wait in the tray.
    const level = makeLevel(3, 3, [1, 2, 2, 2, 1, 2, 2, 2, 1]);
    const g = new Game(level, makeState([0, 2, 2, 2, 0, 2, 2, 2, 0], 2));
    g.tray[1] = 3; g.trayCount = 3;
    const res = g.moveToBoard(g.selectTray(asColor(1), false), asCell(0), false)!;
    expect(res.rec.k).toBe(3);
    expect([...res.rec.to!].sort()).toEqual([0, 4, 8]);
    expect(g.won).toBe(true); // the color-2 beads were already in place
    expect(g.isDone(asColor(1))).toBe(true);
  });

  it('completing a color unlocks tray slots, and finishing everything wins', () => {
    const g = swapped({ capacity: 2, step: 1, maxCap: 4 });
    g.moveToTray(g.selectBoard(asCell(0), false), false);
    const res = g.moveToBoard(g.selectBoard(asCell(2), false), asCell(0), false)!;
    expect(res.completed).toBe(true);
    expect(res.unlocked).toBe(1);
    expect(g.capacity).toBe(3);
    expect(g.doneColors).toBe(1);
    const fin = g.moveToBoard(g.selectTray(asColor(2), false), asCell(2), false)!;
    expect(fin.completed).toBe(true);
    expect(g.won).toBe(true);
    expect(g.moves).toBe(3);
  });

  it('never unlocks past maxCap', () => {
    const g = swapped({ capacity: 2, step: 5, maxCap: 3 });
    g.moveToTray(g.selectBoard(asCell(0), false), false);
    const res = g.moveToBoard(g.selectBoard(asCell(2), false), asCell(0), false)!;
    expect(res.unlocked).toBe(1);
    expect(g.capacity).toBe(3);
  });
});

describe('undo / redo', () => {
  it('restores beads, tray and capacity exactly, and redo re-applies', () => {
    const g = swapped({ capacity: 2, step: 1, maxCap: 4 });
    const start = [...g.beads];
    g.moveToTray(g.selectBoard(asCell(0), false), false);
    g.moveToBoard(g.selectBoard(asCell(2), false), asCell(0), false);
    const mid = { beads: [...g.beads], tray: [...g.tray], capacity: g.capacity };

    g.undo();
    expect(g.capacity).toBe(2);
    expect(g.doneColors).toBe(0);
    g.undo();
    expect([...g.beads]).toEqual(start);
    expect(g.trayCount).toBe(0);
    expect(g.undo()).toBeNull();

    g.redo(); g.redo();
    expect({ beads: [...g.beads], tray: [...g.tray], capacity: g.capacity }).toEqual(mid);
    expect(g.redo()).toBeNull();
  });

  it('a new move clears the redo stack', () => {
    const g = swapped();
    g.moveToTray(g.selectBoard(asCell(0), true), true);
    g.undo();
    expect(g.redoStack.length).toBe(1);
    g.moveToTray(g.selectBoard(asCell(1), true), true);
    expect(g.redoStack.length).toBe(0);
  });

  it('history survives serialize → parse', () => {
    const g = swapped({ capacity: 2, step: 1, maxCap: 4 });
    const level = makeLevel(g.w, g.h, [...g.target]);
    g.moveToTray(g.selectBoard(asCell(0), false), false);
    g.moveToBoard(g.selectBoard(asCell(2), false), asCell(0), false);
    g.undo();
    const h = g.serializeHistory();
    const norm = (stack: MoveRecord[]) => stack.map((r) => ({ ...r, from: r.from && [...r.from], to: r.to && [...r.to] }));
    const parse = (a: Int32Array | null) => { const r = parseHistory(a, level); if (!r.ok) throw new Error(r.error.kind); return r.value; };
    expect(norm(parse(h.undo))).toEqual(norm(g.undoStack));
    expect(norm(parse(h.redo))).toEqual(norm(g.redoStack));
    expect(parse(null)).toEqual([]);
  });
});

describe('findEmpty', () => {
  it('finds the next empty hole of a color, wrapping around', () => {
    const g = new Game(makeLevel(4, 1, [1, 2, 1, 1]), makeState([0, 1, 2, 0], 2));
    expect(g.findEmpty(asColor(1), asCell(0))).toBe(0);
    expect(g.findEmpty(asColor(1), asCell(1))).toBe(3);
    expect(g.findEmpty(asColor(1), asCell(4))).toBe(0);
    expect(g.findEmpty(asColor(2), asCell(0))).toBeNull();
  });
});

describe('flight order (costOrder) and selection depth', () => {
  // All holes want color 2 and hold color 1, so every bead is selectable as one group.
  const grid = (w: number, h: number, beads: number[]) => new Game(makeLevel(w, h, new Array(w * h).fill(2)), makeState(beads, 2));

  it('orders by path cost, then clockwise from straight up', () => {
    const g = grid(3, 3, new Array(9).fill(1));
    // centre; up, right, down, left (cost 1); then the diagonals up-right, down-right, down-left, up-left (√2)
    expect([...g.selectBoard(asCell(4), false)!.cells]).toEqual([4, 1, 5, 7, 3, 2, 8, 6, 0]);
    // from a corner: right and down cost 1, the diagonal √2, then 2 before 1+√2 before 2√2
    expect([...g.selectBoard(asCell(0), false)!.cells]).toEqual([0, 1, 3, 4, 2, 6, 5, 7, 8]);
  });

  it('routes around obstacles and reports chessboard depth', () => {
    // 3x3 with a wall in the middle column except the bottom: cells 1 and 4 hold another color.
    const g = grid(3, 3, [1, 2, 1, 1, 2, 1, 1, 1, 1]);
    const sel = g.selectBoard(asCell(0), false)!;
    expect([...sel.cells]).toEqual([0, 3, 6, 7, 8, 5, 2]);
    expect([...sel.depth!]).toEqual([0, 1, 2, 2, 3, 3, 4]);
  });

  it('stops after limit cells and is deterministic', () => {
    const g = grid(5, 5, new Array(25).fill(1));
    const a = [...g.costOrder(12, () => true, 6)], b = [...g.costOrder(12, () => true, 6)];
    expect(a).toEqual([12, 7, 13, 17, 11, 8]);
    expect(b).toEqual(a);
  });
});

describe('saved state check', () => {
  const level = makeLevel(3, 1, [1, 2, 0], 2);
  it('accepts a state that matches the picture', () => {
    expect(stateFitsLevel(level, makeState([2, 1, 0], 2))).toBe(true);
    const st = makeState([2, 0, 0], 2);
    st.tray[1] = 1;
    expect(stateFitsLevel(level, st)).toBe(true);
  });
  it('rejects states from another picture or a broken save', () => {
    expect(stateFitsLevel(level, makeState([2, 1], 2))).toBe(false); // wrong size
    expect(stateFitsLevel(level, makeState([2, 1, 0], 3))).toBe(false); // tray for another palette
    expect(stateFitsLevel(level, makeState([2, 2, 0], 2))).toBe(false); // bead counts don't match the holes
    expect(stateFitsLevel(level, makeState([2, 0, 1], 2))).toBe(false); // bead outside a hole
    expect(stateFitsLevel(level, makeState([3, 1, 0], 2))).toBe(false); // unknown color
    expect(stateFitsLevel(level, null)).toBe(false);
  });
});

describe('developer rules', () => {
  it('infinite tray takes beads past capacity; off again, the tray reports full', () => {
    // 6x1: six color-1 beads sit in color-2 holes; capacity 2.
    const g = new Game(makeLevel(6, 1, [2, 2, 2, 2, 2, 2]), makeState([1, 1, 1, 1, 1, 1], 2, { capacity: 2 }));
    g.rules.infiniteTray = true;
    expect(g.trayCap).toBe(Infinity);
    const res = g.moveToTray(g.selectBoard(asCell(0), false), false)!;
    expect((res as MoveResult).rec.k).toBe(6);
    expect(g.trayCount).toBe(6);
    g.rules.infiniteTray = false;
    expect(g.trayFree()).toBe(-4);
    g.undo();
    expect(g.trayCount).toBe(0);
    expect((g.moveToTray(g.selectBoard(asCell(0), false), false) as MoveResult).rec.k).toBe(2);
  });

  it('any-hole rule drops into an empty hole of another color, filling its same-color neighbours', () => {
    // 5x1 wants [1,1,2,2,2]; beads [2,2,0,0,1].
    const g = new Game(makeLevel(5, 1, [1, 1, 2, 2, 2]), makeState([2, 2, 0, 0, 1], 2));
    const sel1 = g.selectBoard(asCell(4), false)!; // the lone color-1 bead
    expect(g.canDrop(sel1, asCell(2))).toBe(false);
    g.rules.anyHole = true;
    expect(g.canDrop(sel1, asCell(2))).toBe(true);
    const res = g.moveToBoard(sel1, asCell(3), false)!;
    expect([...res.to!]).toEqual([3]);
    expect([...g.beads]).toEqual([2, 2, 0, 1, 0]);
    expect(g.isLocked(asCell(3))).toBe(false); // a bead in the wrong hole can be picked up again
    // The color-2 pair dropped on hole 2 fills only that hole: the other empty color-2 hole (4) is cut off by hole 3.
    const pair = g.selectBoard(asCell(0), false)!;
    const r2 = g.moveToBoard(pair, asCell(2), false)!;
    expect(r2.rec.k).toBe(1);
    expect(g.beads[2]).toBe(2);
    expect(g.correctTotal).toBe(1);
    g.undo(); g.undo();
    expect([...g.beads]).toEqual([2, 2, 0, 0, 1]);
  });

  it('never drops into a gap', () => {
    const g = new Game(makeLevel(3, 1, [1, 0, 2]), makeState([2, 0, 1], 2));
    g.rules.anyHole = true;
    expect(g.canDrop(g.selectBoard(asCell(0), false), asCell(1))).toBe(false);
  });
});

describe('newtypes', () => {
  it('keep cells and colors apart (the @ts-expect-error lines are checked by npm run typecheck)', () => {
    const g = new Game(makeLevel(2, 1, [1, 2]), makeState([2, 1], 2));
    // @ts-expect-error a plain number is not a cell
    expect(g.selectBoard(0, false)).not.toBeNull();
    // @ts-expect-error a color is not a cell
    expect(g.isLocked(asColor(1))).toBe(false);
    // @ts-expect-error a cell is not a color
    expect(g.selectTray(asCell(1), false)).toBeNull();
    expect(g.selectBoard(asCell(0), false)?.color).toBe(2);
  });
});
