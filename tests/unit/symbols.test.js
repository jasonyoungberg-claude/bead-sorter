// Look-alike colors and their symbols (core/symbols.js), and bead shape names (render/bead-styles.js).
import { describe, it, expect } from 'vitest';
import { assignSymbols, simulate, redmean, SIMILARITY, NO_SYMBOL } from '../../src/core/symbols.js';
import { shapeIndex, BEAD_SHAPES } from '../../src/render/bead-styles.js';

const hexes = (...h) => new Uint8Array(h.flatMap((x) => [1, 3, 5].map((k) => parseInt(x.slice(k, k + 2), 16))));

describe('assignSymbols', () => {
  it('gives look-alike colors different symbols and leaves distinct colors without one', () => {
    const s = assignSymbols(hexes('#6f9fd8', '#74a4db', '#79a9de', '#d9473f', '#f4f1e8', '#000000', '#0b0b0b'), SIMILARITY.close);
    expect(s[4]).toBe(NO_SYMBOL); // red has no look-alike
    expect(s[5]).toBe(NO_SYMBOL); // nor does off-white
    expect(new Set([s[1], s[2], s[3]]).size).toBe(3);
    for (const c of [1, 2, 3, 6, 7]) expect(s[c]).toBeLessThan(16);
    expect(s[6]).not.toBe(s[7]);
  });
  it('gives no symbols when off or when every color is distinct', () => {
    const pal = hexes('#6f9fd8', '#74a4db');
    expect([...assignSymbols(pal, SIMILARITY.off).subarray(1)]).toEqual([NO_SYMBOL, NO_SYMBOL]);
    expect([...assignSymbols(hexes('#ff0000', '#00ff00', '#0000ff')).subarray(1)]).toEqual([NO_SYMBOL, NO_SYMBOL, NO_SYMBOL]);
  });
  it('the wider setting finds more look-alikes', () => {
    const pal = hexes('#4a8a3c', '#5f9f50', '#d9473f');
    expect(assignSymbols(pal, SIMILARITY.close)[1]).toBe(NO_SYMBOL);
    const wide = assignSymbols(pal, SIMILARITY.similar);
    expect(wide[1]).not.toBe(NO_SYMBOL);
    expect(wide[1]).not.toBe(wide[2]);
    expect(wide[3]).toBe(NO_SYMBOL);
  });
  it('color vision changes what counts as a look-alike: red and green merge for protanopia', () => {
    const pal = hexes('#b8860b', '#6b8e23'); // dark goldenrod vs olive drab
    expect(assignSymbols(pal, SIMILARITY.close, 'typical')[1]).toBe(NO_SYMBOL);
    const p = assignSymbols(pal, SIMILARITY.close, 'protan');
    expect(p[1]).not.toBe(NO_SYMBOL);
    expect(p[1]).not.toBe(p[2]);
  });
});

describe('simulate', () => {
  it('leaves typical vision and grays unchanged', () => {
    expect(simulate(10, 200, 30, 'typical')).toEqual([10, 200, 30]);
    for (const v of ['protan', 'deutan', 'tritan', 'mono']) {
      const [r, g, b] = simulate(128, 128, 128, v);
      expect(redmean([r, g, b], [128, 128, 128])).toBeLessThan(3);
    }
  });
  it('monochromacy keeps only lightness', () => {
    const [r, g, b] = simulate(255, 0, 0, 'mono');
    expect(r).toBeCloseTo(g); expect(g).toBeCloseTo(b);
  });
});

describe('shapeIndex', () => {
  it('maps shape names to shader indices, unknown names to the first shape', () => {
    expect(shapeIndex('circle')).toBe(0);
    expect(shapeIndex('octagon')).toBe(2);
    expect(shapeIndex('gem')).toBe(3);
    expect(BEAD_SHAPES).toHaveLength(4);
    expect(shapeIndex('pegboard')).toBe(0);
  });
});
