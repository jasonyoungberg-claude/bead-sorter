// Symbol assignment for the "symbols" bead style: look-alike colors must get different symbols.
import { describe, it, expect } from 'vitest';
import { assignGlyphs, styleIndex, BEAD_STYLES } from '../../src/render/bead-styles.js';

describe('assignGlyphs', () => {
  it('gives close colors different symbols', () => {
    const pal = new Uint8Array([60, 140, 80, 64, 146, 84, 200, 40, 40, 204, 44, 46, 20, 20, 20]);
    const g = assignGlyphs(pal);
    expect(g.length).toBe(6);
    expect(g[1]).not.toBe(g[2]);
    expect(g[3]).not.toBe(g[4]);
    for (let c = 1; c <= 5; c++) expect(g[c]).toBeLessThan(16);
  });
  it('uses all 16 symbols before repeating', () => {
    const pal = new Uint8Array(16 * 3).map((_, i) => (i * 37) & 255);
    expect(new Set(assignGlyphs(pal).subarray(1)).size).toBe(16);
  });
});

describe('styleIndex', () => {
  it('maps names to shader indices, unknown to classic', () => {
    expect(styleIndex('classic')).toBe(0);
    expect(styleIndex(BEAD_STYLES[3])).toBe(3);
    expect(styleIndex('nope')).toBe(0);
  });
});
