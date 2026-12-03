// Bead style names: settings store a name, the shader gets its index.
import { describe, it, expect } from 'vitest';
import { styleIndex, BEAD_STYLES, assignSymbols, NO_SYMBOL } from '../../src/render/bead-styles.js';

describe('styleIndex', () => {
  it('maps names to shader indices, unknown or old names to classic', () => {
    expect(BEAD_STYLES[0]).toBe('classic');
    expect(styleIndex('classic')).toBe(0);
    expect(styleIndex('octagon')).toBe(BEAD_STYLES.indexOf('octagon'));
    expect(styleIndex('pegboard')).toBe(0);
  });
});

describe('assignSymbols', () => {
  const hexes = (...h) => new Uint8Array(h.flatMap((x) => [1, 3, 5].map((k) => parseInt(x.slice(k, k + 2), 16))));
  it('gives look-alike colors different symbols and leaves distinct colors without one', () => {
    const s = assignSymbols(hexes('#6f9fd8', '#74a4db', '#79a9de', '#d9473f', '#f4f1e8', '#000000', '#0b0b0b'));
    expect(s[4]).toBe(NO_SYMBOL); // red has no look-alike
    expect(s[5]).toBe(NO_SYMBOL); // nor does off-white
    expect(new Set([s[1], s[2], s[3]]).size).toBe(3);
    for (const c of [1, 2, 3, 6, 7]) expect(s[c]).toBeLessThan(16);
    expect(s[6]).not.toBe(s[7]);
  });
  it('gives no symbols when every color is distinct', () => {
    expect([...assignSymbols(hexes('#ff0000', '#00ff00', '#0000ff')).subarray(1)]).toEqual([NO_SYMBOL, NO_SYMBOL, NO_SYMBOL]);
  });
});
