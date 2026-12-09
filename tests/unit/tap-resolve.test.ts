import { describe, it, expect } from 'vitest';
import { Game } from '../../src/core/game.ts';
import { resolveTap, parseTapTuning, TAP_DEFAULTS } from '../../src/core/tap-resolve.ts';
import type { TapQuery, TapTuning } from '../../src/core/tap-resolve.ts';
import type { Selection } from '../../src/core/types.ts';
import { asCell } from '../../src/core/brand.ts';
import { makeLevel, makeState } from './helpers.ts';

/** A game from rows of target colors and rows of beads ('.' = empty hole, digits = colors). */
function board(targets: string[], beads: string[], opts?: { capacity?: number }) {
  const w = targets[0]!.length, h = targets.length;
  const t = targets.join('').split('').map(Number), b = beads.join('').split('').map((c) => (c === '.' ? 0 : Number(c)));
  return new Game(makeLevel(w, h, t, 3), makeState(b, 3, opts));
}

/** Ask what a tap at (u, v) in cells means, with 2 mm beads unless given. */
function tap(g: Game, u: number, v: number, sel: Selection | null, more: Partial<TapQuery> = {}, tune: Partial<TapTuning> = {}) {
  const cells = new Set(sel && sel.src === 'board' ? sel.cells : []);
  const q: TapQuery = { u, v, cellMm: 2, sel, inSel: (i) => cells.has(i), trayMm: null, ...more };
  return resolveTap(g, q, { ...TAP_DEFAULTS, ...tune });
}

describe('tap correction', () => {
  // A lone loose bead (1) at x = 1 next to a big loose group (2) from x = 2; every hole wants color 3.
  const lonely = () => board(['3333333', '3333333', '3333333', '3333333', '3333333'],
    ['..22222', '..22222', '.122222', '..22222', '..22222']);

  it('takes a touch near the middle of a lone bead as that bead', () => {
    const d = tap(lonely(), 1.6, 2.4, null);
    expect(d.how).toBe('scored');
    expect(d.target).toEqual({ kind: 'pick', cell: 2 * 7 + 1 });
  });

  it('gives a touch on the line between a lone bead and a big group to the lone bead', () => {
    const d = tap(lonely(), 2.0, 2.5, null);
    expect(d.how).toBe('scored');
    expect(d.target).toEqual({ kind: 'pick', cell: 2 * 7 + 1 });
  });

  it('gives a touch well inside the big group to the group', () => {
    const d = tap(lonely(), 3.0, 2.5, null);
    expect(d.target.kind).toBe('pick');
    expect(d.target.kind === 'pick' && d.target.cell % 7).toBeGreaterThanOrEqual(2);
  });

  // Row: a color-2 bead to pick up (x = 0), a loose color-3 bead (x = 1), two holes for color 2 (x = 2, 3), a locked
  // bead (x = 4) and a hole for color 1 (x = 5).
  it('drops into the hole when a touch on a bead\'s edge is nearer to a hole the selection fits', () => {
    const g = board(['112221'], ['23..2.']);
    const sel = g.selectBoard(asCell(0), false)!;
    const d = tap(g, 1.85, 0.5, sel);
    expect(d.target).toEqual({ kind: 'drop', cell: 2 });
    // With no preference for drops, the middle of the bead picks it (the default priors favour the drop instead).
    expect(tap(g, 1.6, 0.5, sel, {}, { priorDrop: 0.2, loseRatio: 1 }).target).toEqual({ kind: 'pick', cell: 1 });
  });

  it('drops into a nearby hole when the touch lands on a locked bead or a wrong-color hole', () => {
    const g = board(['211122'], ['1...2.']);
    const sel = g.selectBoard(asCell(0), false)!; // a color-1 bead sitting in a color-2 hole
    expect(tap(g, 4.5, 0.5, sel).target).toEqual({ kind: 'drop', cell: 3 }); // locked bead at x = 4
    expect(tap(g, 5.2, 0.5, sel, { cellMm: 1 }).target).toEqual({ kind: 'drop', cell: 3 }); // wrong hole at x = 5
  });

  it('does nothing new when nothing useful is in reach', () => {
    const g = board(['211122'], ['1...2.']);
    const sel = g.selectBoard(asCell(0), false)!;
    expect(tap(g, 4.5, 0.5, sel, { cellMm: 10 }).target).toEqual({ kind: 'none' });
    expect(tap(g, 4.5, 0.5, sel, {}, { enabled: false }).how).toBe('off');
  });

  it('puts the selection down on a tap on its own beads', () => {
    const g = board(['1122'], ['2...']); // holes for color 2 two beads away
    const sel = g.selectBoard(asCell(0), false)!;
    expect(tap(g, 0.5, 0.5, sel).target).toEqual({ kind: 'own', cell: 0 });
  });

  it('weighs the tray against holes near its edge', () => {
    const g = board(['111', '122'], ['2..', '1..']);
    const sel = g.selectBoard(asCell(0), false)!;
    // On a hole the selection fits, 1.4 mm above the tray: the hole.
    expect(tap(g, 1.5, 1.3, sel, { trayMm: 1.4 }).target).toEqual({ kind: 'drop', cell: 4 });
    // Just inside the tray, below that hole: the tray (it competes like a drop, with the same prior).
    expect(tap(g, 1.5, 2.2, sel, { trayMm: -0.4 }).target).toEqual({ kind: 'tray' });
    expect(tap(g, 1.5, 4, sel, { trayMm: -4 }).target).toEqual({ kind: 'tray' });
  });

  it('gives the tray every cell that lies wholly within the aim margin of its edge', () => {
    const g = board(['111', '122'], ['2..', '1..']);
    const sel = g.selectBoard(asCell(0), false)!;
    // 0.5 mm beads: both rows are within 1.5 mm of the tray, so even the middle of a hole goes to the tray.
    const d = tap(g, 1.5, 1.5, sel, { cellMm: 0.5, trayMm: 0.25 });
    expect(d.target).toEqual({ kind: 'tray' });
    expect(d.options.map((o) => o.target.kind)).toEqual(['tray']);
    // With no aim margin the strip is empty and the hole under the finger wins.
    expect(tap(g, 1.5, 1.5, sel, { cellMm: 0.5, trayMm: 0.25 }, { aimMarginMm: 0 }).target)
      .toEqual({ kind: 'drop', cell: 4 });
  });

  it('weights down a group whose color has nowhere to go', () => {
    // Color 3's only hole is taken and the tray is full: picking it up can't lead anywhere.
    const g = board(['1123'], ['3.21'], { capacity: 0 });
    const d = tap(g, 1, 0.5, null, { cellMm: 1 });
    const prior = (cell: number) => d.options.find((o) => o.target.kind === 'pick' && o.target.cell === cell)!.prior;
    expect(prior(0) / prior(3)).toBeCloseTo(TAP_DEFAULTS.nowhere);
  });

  it('on a long press, weighs a bead the selection would add like a drop', () => {
    // Holes for color 2 (x = 0..2) next to a loose color-2 bead at (3, 1); the selection is a color-2 bead far right.
    const g = board(['222111111', '222111111', '222111111'], ['........2', '...2.....', '.........']);
    const sel = g.selectBoard(asCell(8), false)!;
    // A tap on the bead's middle: switching would lose the selection, so the hole next to it wins.
    expect(tap(g, 3.5, 1.5, sel).target.kind).toBe('drop');
    // A long press there adds the bead to the selection instead.
    expect(tap(g, 3.5, 1.5, sel, { long: true }).target).toEqual({ kind: 'pick', cell: 9 + 3 });
    // A bead of another color is still a switch, even on a long press.
    const other = board(['222111111', '222111111', '222111111'], ['........2', '...3.....', '.........']);
    expect(tap(other, 3.5, 1.5, other.selectBoard(asCell(8), false)!, { long: true }).target.kind).toBe('drop');
  });

  it('on a long press, weighs one of the selection\'s own beads (putting it down) like a drop', () => {
    // Holes for color 2 (x = 0..2) next to the selection, a block of color-2 beads (x = 3..5).
    const g = board(['222111', '222111', '222111'], ['...222', '...222', '...222']);
    const sel = g.selectBoard(asCell(4), false)!;
    // A tap on the selection's edge bead next to the holes: the drop wins over putting everything down.
    expect(tap(g, 3.5, 1.5, sel).target.kind).toBe('drop');
    // A long press there puts that bead down.
    expect(tap(g, 3.5, 1.5, sel, { long: true }).target).toEqual({ kind: 'own', cell: 6 + 3 });
  });

  it('keeps the parsed tuning valid', () => {
    expect(parseTapTuning(null)).toEqual(TAP_DEFAULTS);
    const t = parseTapTuning({ enabled: false, reachMm: 99, spreadMm: 'x', loseRatio: 3 });
    expect(t.enabled).toBe(false);
    expect(t.reachMm).toBe(10);
    expect(t.spreadMm).toBe(TAP_DEFAULTS.spreadMm);
    expect(t.loseRatio).toBe(3);
  });
});

describe('free hole counts', () => {
  it('follow moves and undo', () => {
    const g = board(['1122'], ['22..']);
    expect([g.free[1], g.free[2], g.freeTotal]).toEqual([0, 2, 2]);
    const sel = g.selectBoard(asCell(0), false)!;
    g.moveToBoard(sel, asCell(2), false);
    expect([g.free[1], g.free[2], g.freeTotal]).toEqual([2, 0, 2]);
    g.undo();
    expect([g.free[1], g.free[2], g.freeTotal]).toEqual([0, 2, 2]);
  });
});

describe('tap correction: thin arms', () => {
  it('aims at the middle of a thin arm: a tap on the arm picks its group, not a lone bead nearby', () => {
    // A 6x6 block of loose color-2 beads with a 2-wide arm along the bottom; a lone color-1 bead sits in the arm.
    const g = board([
      '333333333333',
      '333333333333',
      '333333333333',
      '333333333333',
      '333333333333',
      '333333333333',
      '333333333333',
      '333333333333',
    ], [
      '222222......',
      '222222......',
      '222222......',
      '222222......',
      '222222......',
      '222222......',
      '22222222122.',
      '22222222222.',
    ]);
    // On the arm bead at x = 10, y = 7, 0.3 of a bead off its center (outside the direct-hit zone).
    const d = tap(g, 10.8, 7.5, null);
    expect(d.target).toEqual({ kind: 'pick', cell: 7 * 12 + 10 });
  });
});

describe('tap correction: soft aim', () => {
  it('gives a touch on a group bead to the group, not to a lone bead in a notch of its edge', () => {
    // A corner of "Ringed planet" from a real mistap: a big group (1) at the board's bottom left edge, a dark loose
    // bead (3) in a notch of its bottom row, another group (2) above and locked beads (L) to the right.
    const rows = [
      'IIIIIIIIIIIILL', 'IIIIIIIIIIIILL', 'IIIIIIIIIIIILL', 'IIIIIIIIIIIILL', 'IIIIIIIIIIIILL',
      'IIIIIIIIIIIILL', 'IIIIIIIIIIIILL', 'PPPIIIIIIIIILL', 'PPPPPPHIIIHILL', 'HPPPPPIHIIIHLL',
      'PPPPPPIIIIIILL', 'PPPPPHIIIIIILL', 'PPPPPPIIIIIILL', 'PPPPPPLLLLLLLL', 'PPPPPPLLLLLLLL', 'PPPDPPLLLLLLLL',
    ];
    const t = rows.map((r) => r.replace(/D/g, '1').replace(/[PIHL]/g, '3'));
    const b = rows.map((r) => r.replace(/P/g, '1').replace(/I/g, '2').replace(/[DL]/g, '3').replace(/H/g, '.'));
    const g = board(t, b), w = 14;
    // A third of a bead off the center of the group bead two to the right of the lone bead.
    expect(tap(g, 5.18, 15.6, null, { cellMm: 1.99 }).target).toEqual({ kind: 'pick', cell: 15 * w + 5 });
    // On the line between the lone bead and the group, the lone bead still wins.
    expect(tap(g, 4.0, 15.6, null, { cellMm: 1.99 }).target).toEqual({ kind: 'pick', cell: 15 * w + 3 });
  });

  it('changes its answer once along a line from a lone bead into a big group', () => {
    const g = board(['3333333', '3333333', '3333333', '3333333', '3333333'],
      ['..22222', '..22222', '.122222', '..22222', '..22222']);
    let flips = 0, prev = '';
    for (let u = 1.5; u <= 4.5; u += 0.05) {
      const d = tap(g, u, 2.5, null), k = JSON.stringify(d.target);
      if (prev && k !== prev && !(d.target.kind === 'pick' && d.target.cell % 7 >= 2 && prev.includes('"pick"') &&
        Number(JSON.parse(prev).cell) % 7 >= 2)) flips++;
      prev = k;
    }
    expect(flips).toBe(1);
  });

  it('keeps a stuck lone bead\'s target the same size in beads when zoomed out past the cap', () => {
    // The lone bead's color (1) has nowhere to go (no hole, tray full); the big group's (2) has a hole at the corner.
    const g = board(['2333333', '3333333', '3333333', '3333333', '3333333'],
      ['..22222', '..22222', '.122222', '..22222', '..22222'], { capacity: 0 });
    // Where, going right from the lone bead's middle, a tap stops picking it (in beads).
    const edge = (cellMm: number, tune: Partial<TapTuning> = {}) => {
      for (let u = 1.5; u <= 4.5; u += 0.01) {
        const d = tap(g, u, 2.5, null, { cellMm }, tune);
        if (!(d.target.kind === 'pick' && d.target.cell === 2 * 7 + 1)) return u;
      }
      return 4.5;
    };
    const atCap = edge(TAP_DEFAULTS.minBeadMm);
    expect(atCap).toBeGreaterThan(1.8);
    expect(edge(0.5)).toBeCloseTo(atCap, 5);
    expect(edge(0.2)).toBeCloseTo(atCap, 5);
    // Without the cap the big group swallows it: even a tap on its middle picks the group.
    expect(edge(0.5, { minBeadMm: 0 })).toBe(1.5);
  });
});
