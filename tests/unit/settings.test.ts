// parseSettings: any stored JSON becomes valid settings.
import { describe, it, expect } from 'vitest';
import { parseSettings, DEFAULT_SETTINGS } from '../../src/core/settings.ts';

describe('parseSettings', () => {
  it('gives the defaults for nothing, junk or the wrong shape', () => {
    for (const raw of [undefined, null, 42, 'x', [], {}]) expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid fields and replaces invalid ones with their defaults', () => {
    const s = parseSettings({ sound: false, haptics: 'yes', boardSort: 'colors', boardSortReverse: true,
      beadShape: 'pegboard', symbols: 'similar', colorVision: 'martian', importAdvanced: 1, layout: 'clumpy' });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sound: false, boardSort: 'colors', boardSortReverse: true, symbols: 'similar' });
  });

  it('drops the bead layout older builds kept in the settings (it is a developer menu choice now)', () => {
    expect(parseSettings({ layout: 'clumpy' })).toEqual(DEFAULT_SETTINGS);
  });

  it('never reverses the default order', () => {
    expect(parseSettings({ boardSort: 'default', boardSortReverse: true }).boardSortReverse).toBe(false);
    expect(parseSettings({ boardSort: 'toString', boardSortReverse: true }).boardSort).toBe('default');
  });

  it('keeps graphics as stored for resolveGraphics, if they have the right types, and drops unknown fields', () => {
    expect(parseSettings({ gfx: 'low', fps: 30, res: 0.5, dev: true })).toEqual({ ...DEFAULT_SETTINGS, gfx: 'low', fps: 30, res: 0.5 });
    expect(parseSettings({ gfx: 3, fps: '30', res: NaN })).toEqual(DEFAULT_SETTINGS);
  });

  it("doesn't take prototype keys for choices", () => {
    expect(parseSettings({ symbols: 'toString', colorVision: 'constructor', beadShape: '__proto__', layout: 'toString' }))
      .toEqual(DEFAULT_SETTINGS);
  });
});
