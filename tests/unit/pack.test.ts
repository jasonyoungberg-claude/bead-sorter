import { describe, it, expect } from 'vitest';
import { pack, unpack } from '../../src/core/pack.ts';

describe('pack / unpack', () => {
  it('round-trips JSON and every typed-array kind, including odd lengths', () => {
    const arrays = {
      a: Uint8Array.of(1, 2, 3),
      b: Uint16Array.of(65535, 7, 9),
      c: Uint32Array.of(4000000000),
      d: Int32Array.of(-1, 2),
      e: Float32Array.of(0.5, -2.25),
    };
    const json = { w: 3, name: 'héllo', nested: { x: [1, 2] } };
    const out = unpack(pack(json, arrays));
    expect(out.json).toEqual(json);
    for (const [k, a] of Object.entries(arrays)) {
      expect(out.arrays[k]).toBeInstanceOf(a.constructor);
      expect([...out.arrays[k]!]).toEqual([...a]);
    }
  });

  it('skips missing arrays and handles subarray views', () => {
    const big = Uint16Array.of(9, 8, 7, 6);
    const out = unpack(pack({}, { part: big.subarray(1, 3), none: null }));
    expect([...out.arrays['part']!]).toEqual([8, 7]);
    expect('none' in out.arrays).toBe(false);
  });

  it('reads from a view into a larger buffer', () => {
    const bytes = pack({ ok: true }, { v: Uint8Array.of(5) });
    const padded = new Uint8Array(bytes.length + 8);
    padded.set(bytes, 3);
    expect(unpack(padded.subarray(3, 3 + bytes.length)).json).toEqual({ ok: true });
  });
});
