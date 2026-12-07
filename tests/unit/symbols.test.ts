// Look-alike colors and their symbols (core/symbols.ts), and bead shape names (render/bead-styles.ts).
import { describe, it, expect } from 'vitest';
import { assignSymbols, simulate, SIMILARITY, SYMBOL_IDS, NO_SYMBOL } from '../../src/core/symbols.ts';
import type { SymbolRule } from '../../src/core/symbols.ts';
import { memoryDistanceRGB } from '../../src/core/memory-distance.ts';
import { shapeIndex } from '../../src/render/bead-styles.ts';
import { BEAD_SHAPES } from '../../src/core/settings.ts';
import type { Vision } from '../../src/core/memory-distance.ts';

const hexes = (...h: string[]) => new Uint8Array(h.flatMap((x) => [1, 3, 5].map((k) => parseInt(x.slice(k, k + 2), 16))));

describe('assignSymbols', () => {
  const symbolsOf = (pal: Uint8Array, ...a: [rule?: SymbolRule | 0, vision?: Vision, counts?: number[]]) => [...assignSymbols(pal, ...a).subarray(1)];

  it('marks look-alikes so they all look different, leaving one plain, and leaves distinct colors alone', () => {
    const s = symbolsOf(hexes('#6f9fd8', '#74a4db', '#79a9de', '#d9473f', '#f4f1e8', '#000000', '#0b0b0b'), SIMILARITY.close);
    expect(s[3]).toBe(NO_SYMBOL); // red has no look-alike
    expect(s[4]).toBe(NO_SYMBOL); // nor does off-white
    expect(new Set(s.slice(0, 3)).size).toBe(3); // three sky blues: all different, one of them plain
    expect(s.slice(0, 3).filter((x) => x === NO_SYMBOL)).toHaveLength(1);
    expect(s[5]).not.toBe(s[6]); // black and near-black: one plain, one marked
    expect([s[5], s[6]]).toContain(NO_SYMBOL);
  });
  it('keeps the color with the most beads plain', () => {
    const pal = hexes('#6f9fd8', '#74a4db', '#79a9de');
    const s = symbolsOf(pal, SIMILARITY.close, 'typical', [0, 5, 90, 7]);
    expect(s[1]).toBe(NO_SYMBOL);
    expect(s[0]).not.toBe(NO_SYMBOL); expect(s[2]).not.toBe(NO_SYMBOL);
  });
  it('gives no symbols when off or when every color is distinct', () => {
    expect(symbolsOf(hexes('#6f9fd8', '#74a4db'), SIMILARITY.off)).toEqual([NO_SYMBOL, NO_SYMBOL]);
    expect(symbolsOf(hexes('#ff0000', '#00ff00', '#0000ff'))).toEqual([NO_SYMBOL, NO_SYMBOL, NO_SYMBOL]);
  });
  it('the wider setting finds more look-alikes', () => {
    const pal = hexes('#4a8a3c', '#8aca7c', '#d9473f'); // two greens about 2 apart in memory distance
    expect(symbolsOf(pal, SIMILARITY.close)).toEqual([NO_SYMBOL, NO_SYMBOL, NO_SYMBOL]);
    const wide = symbolsOf(pal, SIMILARITY.similar);
    expect(wide[0]).not.toBe(wide[1]);
    expect(wide[2]).toBe(NO_SYMBOL);
  });
  it('color vision changes what counts as a look-alike: red and green merge for protanopia', () => {
    const pal = hexes('#b8860b', '#6b8e23'); // dark goldenrod vs olive drab
    expect(symbolsOf(pal, SIMILARITY.close, 'typical')).toEqual([NO_SYMBOL, NO_SYMBOL]);
    const p = symbolsOf(pal, SIMILARITY.close, 'protan');
    expect(p[0]).not.toBe(p[1]);
  });
  it('never gives the same symbol to fairly close colors, and skips the symbols that draw alike', () => {
    const steps = Array.from({ length: 12 }, (_, k) => '#' + [0x30 + k * 10, 0x70 + k * 10, 0x30 + k * 8].map((v) => v.toString(16).padStart(2, '0')).join(''));
    const pal = hexes(...steps), rule = SIMILARITY.similar, s = symbolsOf(pal, rule);
    expect(s.filter((x) => x !== NO_SYMBOL).length).toBeGreaterThan(4);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const M = memoryDistanceRGB([...pal.subarray(i * 3, i * 3 + 3)], [...pal.subarray(j * 3, j * 3 + 3)]);
      if (s[i] !== NO_SYMBOL && M < rule.share) expect(s[i]).not.toBe(s[j]);
      if (M < rule.mark) expect(s[i]).not.toBe(s[j]);
    }
    expect(SYMBOL_IDS).toHaveLength(17);
  });
});

describe('simulate', () => {
  it('leaves typical vision unchanged and grays about the same', () => {
    expect(simulate(10, 200, 30, 'typical')).toEqual([10, 200, 30]);
    for (const v of ['protan', 'deutan', 'tritan', 'mono'] as const) {
      for (const x of simulate(128, 128, 128, v)) expect(Math.abs(x - 128)).toBeLessThan(2);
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
  });
});
