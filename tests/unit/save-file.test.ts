import { describe, it, expect } from 'vitest';
import { encodeSave, decodeSave } from '../../src/core/save-file.ts';
import { pack } from '../../src/core/pack.ts';
import type { SaveData } from '../../src/core/save-file.ts';
import type { Meta } from '../../src/core/types.ts';

const data = (): SaveData => ({
  metas: [{ id: 'a', name: 'One', progress: 0.5 }, { id: 'b', name: 'Two', progress: 0 }, { id: 'gone', name: 'Lost' }] as Meta[],
  levels: { a: Uint8Array.of(1, 2, 3), b: Uint8Array.of(4, 5, 6, 7, 8) },
  states: { a: Uint8Array.of(9, 9) },
  settings: { sound: false },
});

describe('save file', () => {
  it('round-trips levels, states, metas and settings', () => {
    const back = decodeSave(encodeSave(data()));
    expect(back.metas.map((m) => m.id)).toEqual(['a', 'b']); // no level stored for 'gone'
    expect(back.metas[0]).toEqual({ id: 'a', name: 'One', progress: 0.5 });
    expect([...back.levels['a']]).toEqual([1, 2, 3]);
    expect([...back.levels['b']]).toEqual([4, 5, 6, 7, 8]);
    expect([...back.states['a']]).toEqual([9, 9]);
    expect(back.states['b']).toBeUndefined();
    expect(back.settings).toEqual({ sound: false });
  });

  it('keeps built-in boards without a level: their progress and game state', () => {
    const d = data();
    d.metas.push({ id: 'starter-cactus', builtin: true, progress: 0.25 } as Meta);
    d.states['starter-cactus'] = Uint8Array.of(7);
    const back = decodeSave(encodeSave(d));
    expect(back.metas.map((m) => m.id)).toEqual(['a', 'b', 'starter-cactus']);
    expect(back.levels['starter-cactus']).toBeUndefined();
    expect([...back.states['starter-cactus']]).toEqual([7]);
  });

  it('rejects other data with a readable message', () => {
    expect(() => decodeSave(Uint8Array.of(1, 2, 3))).toThrow("isn't a Bead Sorter save");
    expect(() => decodeSave(pack({ hello: 1 }))).toThrow("isn't a Bead Sorter save");
    expect(() => decodeSave(pack({ format: 'bead-sorter-save', version: 99, metas: [] }))).toThrow('newer version');
  });
});
