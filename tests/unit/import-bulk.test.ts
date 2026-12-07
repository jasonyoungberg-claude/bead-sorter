import { describe, it, expect } from 'vitest';
import { sharedDefaults, applyShared, bulkWarnings } from '../../src/core/import-bulk.ts';
import type { Auto, Shared } from '../../src/core/import-bulk.ts';

const auto = (how: 'exact' | 'fit' | 'pixels', bg = [0xffffff], merge = how === 'fit' ? 8 : 0) => ({
  detect: { how, grid: how === 'pixels' ? { px: 1, ox: 0, py: 1, oy: 0 } : { px: 4, ox: 1, py: 4, oy: 2 } },
  bgGuess: bg, settings: { colors: { merge, rare: 0, max: 0, pick: 'common' } },
}) as unknown as Auto;

describe('bulk settings', () => {
  it('takes color cleanup from the most common kind of picture', () => {
    expect(sharedDefaults([auto('fit'), auto('fit'), auto('exact')]).colors.merge).toBe(8);
    expect(sharedDefaults([auto('exact'), auto('exact'), auto('fit')]).colors.merge).toBe(0);
  });

  it('applies shared choices with each picture\'s own grid and background', () => {
    const shared: Shared = { grid: 'auto', bg: { mode: 'edges', tol: 9 }, colors: { merge: 3, rare: 0, max: 5, pick: 'mean' } };
    const s = applyShared(auto('exact', [0x123456]), shared);
    expect(s.grid).toEqual({ px: 4, ox: 1, py: 4, oy: 2 });
    expect(s.bg).toEqual({ mode: 'edges', tol: 9, colors: [0x123456] });
    expect(s.colors.max).toBe(5);
    expect(applyShared(auto('exact'), { ...shared, grid: 'pixels' }).grid.px).toBe(1);
  });

  it('warns about pictures unlike the rest', () => {
    const autos = [auto('exact'), auto('exact'), auto('fit'), auto('exact', []), auto('exact', [0x000000])];
    const off: Shared = { grid: 'auto', bg: { mode: 'off', tol: 6 }, colors: {} };
    expect(bulkWarnings(autos, off)).toEqual(['', '', 'Blurry or compressed, unlike most', '', '']);
    const on: Shared = { ...off, bg: { mode: 'edges', tol: 6 } };
    const w = bulkWarnings(autos, on);
    expect(w[3]).toBe('No plain background found');
    expect(w[4]).toBe('Different background color');
    expect(w[0]).toBe('');
  });
});
