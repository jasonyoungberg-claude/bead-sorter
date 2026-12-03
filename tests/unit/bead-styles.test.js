// Bead style names: settings store a name, the shader gets its index.
import { describe, it, expect } from 'vitest';
import { styleIndex, BEAD_STYLES } from '../../src/render/bead-styles.js';

describe('styleIndex', () => {
  it('maps names to shader indices, unknown or old names to classic', () => {
    expect(BEAD_STYLES[0]).toBe('classic');
    expect(styleIndex('classic')).toBe(0);
    expect(styleIndex('octagon')).toBe(BEAD_STYLES.indexOf('octagon'));
    expect(styleIndex('pegboard')).toBe(0);
  });
});
