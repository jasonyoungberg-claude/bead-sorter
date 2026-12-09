import { describe, it, expect } from 'vitest';
import { tapPreview, PREVIEW_TABLES } from '../../src/core/tap-preview.ts';
import type { Border, PreviewType } from '../../src/core/tap-preview.ts';
import { TAP_DEFAULTS } from '../../src/core/tap-resolve.ts';

const beads = (b: Border | null) => (b?.kind === 'at' ? b.beads : NaN);
const cell = (rows: (Border | null)[][], table: readonly PreviewType[], a: PreviewType, b: PreviewType) =>
  rows[table.indexOf(a)]![table.indexOf(b)]!;

describe('tap correction preview', () => {
  it('mirrors every border across the diagonal', () => {
    for (const name of ['free', 'holding'] as const) {
      const rows = tapPreview(TAP_DEFAULTS, 2, name), n = PREVIEW_TABLES[name].length;
      for (let a = 0; a < n; a++) {
        expect(rows[a]![a]).toBeNull();
        for (let b = 0; b < n; b++) {
          const x = rows[a]![b], y = rows[b]![a];
          if (!x || !y) { expect(x).toBe(y); continue; }
          if (x.kind === 'at' && y.kind === 'at') expect(x.beads).toBe(y.beads === 0 ? 0 : -y.beads);
          else expect([x.kind, y.kind].sort()).toEqual(['before', 'beyond']);
        }
      }
    }
  });

  it('measures the lone bead against a big group, and shrinks stuck targets', () => {
    const T = PREVIEW_TABLES.free, rows = tapPreview(TAP_DEFAULTS, 2, 'free');
    // On 2 mm beads a lone bead's target reaches a little into the group next to it (its center is a better aim).
    expect(beads(cell(rows, T, 'lone', 'group'))).toBeCloseTo(0.13, 1);
    // A stuck lone bead gives ground to a group that can still go somewhere.
    expect(beads(cell(rows, T, 'stuckLone', 'group'))).toBeLessThan(0);
  });

  it('keeps borders on the board the same in beads below the zoom-out cap', () => {
    // (The tray is measured in real mm, so its borders keep moving.)
    const at = (mm: number) => tapPreview(TAP_DEFAULTS, mm, 'free');
    expect(at(0.5)).toEqual(at(TAP_DEFAULTS.minBeadMm));
  });

  it('gives the tray the strip above it when zoomed far out', () => {
    const T = PREVIEW_TABLES.holding, rows = tapPreview(TAP_DEFAULTS, 0.5, 'holding');
    // The lone hole lies wholly within the aim margin of the tray's edge: the tray takes all of it.
    expect(cell(rows, T, 'tray', 'hole').kind).toBe('beyond');
    expect(cell(rows, T, 'hole', 'holes')).toBeNull(); // touching holes are one target
  });
});
