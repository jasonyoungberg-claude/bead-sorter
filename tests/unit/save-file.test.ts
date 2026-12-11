// Save files: encodeSave / decodeSave round trip, and what decodeSave refuses.
import { describe, it, expect } from 'vitest';
import { encodeSave, decodeSave } from '../../src/core/save-file.ts';
import { pack } from '../../src/core/pack.ts';
import { parseSettings, DEFAULT_SETTINGS } from '../../src/core/settings.ts';
import type { SaveData } from '../../src/core/save-file.ts';
import type { Meta } from '../../src/core/types.ts';

const data = (): SaveData => ({
  metas: [{ id: 'a', name: 'One', progress: 0.5 }, { id: 'b', name: 'Two', progress: 0 }, { id: 'gone', name: 'Lost' }] as Meta[],
  levels: { a: Uint8Array.of(1, 2, 3), b: Uint8Array.of(4, 5, 6, 7, 8) },
  states: { a: Uint8Array.of(9, 9) },
  settings: parseSettings({ sound: false }),
});
const decode = (bytes: Uint8Array) => {
  const r = decodeSave(bytes);
  if (!r.ok) throw new Error(r.error.kind);
  return r.value;
};

describe('save file', () => {
  it('round-trips levels, states, metas and settings', () => {
    const back = decode(encodeSave(data()));
    expect(back.metas.map((m) => m.id)).toEqual(['a', 'b']); // no level stored for 'gone'
    expect(back.metas[0]).toMatchObject({ id: 'a', name: 'One', progress: 0.5 });
    expect([...back.levels['a']!]).toEqual([1, 2, 3]);
    expect([...back.levels['b']!]).toEqual([4, 5, 6, 7, 8]);
    expect([...back.states['a']!]).toEqual([9, 9]);
    expect(back.states['b']).toBeUndefined();
    expect(back.settings).toEqual({ ...DEFAULT_SETTINGS, sound: false });
  });

  it('keeps balancing test records of the boards it keeps; older saves have none', () => {
    const d = { ...data(), balance: { a: { k: 0, events: [{ t: 1, e: 'open' }] }, gone: { k: 1 } } };
    const back = decode(encodeSave(d));
    expect(back.balance).toEqual({ a: { k: 0, events: [{ t: 1, e: 'open' }] } });
    expect(decode(encodeSave(data())).balance).toEqual({});
  });

  it('keeps built-in boards without a level: their progress and game state', () => {
    const d = data();
    d.metas.push({ id: 'starter-cactus', builtin: true, progress: 0.25 } as Meta);
    d.states['starter-cactus'] = Uint8Array.of(7);
    const back = decode(encodeSave(d));
    expect(back.metas.map((m) => m.id)).toEqual(['a', 'b', 'starter-cactus']);
    expect(back.levels['starter-cactus']).toBeUndefined();
    expect([...back.states['starter-cactus']!]).toEqual([7]);
  });

  it('drops broken library entries and parses the settings', () => {
    const bytes = pack({ format: 'bead-sorter-save', version: 1, metas: [null, { id: 7 }, { id: 'a', name: 5 }],
      settings: { beadShape: 'blob', sound: false } }, { L_a: Uint8Array.of(1) });
    const back = decode(bytes);
    expect(back.metas).toHaveLength(1);
    expect(back.metas[0]).toMatchObject({ id: 'a', name: 'Untitled', progress: 0, done: false });
    expect(back.settings).toEqual({ ...DEFAULT_SETTINGS, sound: false });
  });

  it('refuses other data, and saves from a newer version', () => {
    const kind = (bytes: Uint8Array) => { const r = decodeSave(bytes); return r.ok ? 'ok' : r.error.kind; };
    expect(kind(Uint8Array.of(1, 2, 3))).toBe('not-a-save');
    expect(kind(Uint8Array.of(200, 0, 0, 0, 1))).toBe('not-a-save'); // header longer than the data
    expect(kind(pack({ hello: 1 }))).toBe('not-a-save');
    expect(kind(pack({ format: 'bead-sorter-save', metas: [] }))).toBe('not-a-save'); // no version
    expect(decodeSave(pack({ format: 'bead-sorter-save', version: 99, metas: [] }))).toEqual({ ok: false, error: { kind: 'newer', version: 99 } });
  });
});
