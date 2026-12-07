// Animated GIF / APNG decoding: frame counts, compositing (disposal, transparency, blending) and PNG unfiltering.
import { describe, it, expect } from 'vitest';
import { openAnimation, decodePngPixels, lzwDecode } from '../../src/core/animation.ts';
import { px } from './helpers.ts';
import type { RGB } from './helpers.ts';
import { gif, apng, lzwEncode, subBlocks } from './anim-encode.ts';

const RED: RGB = [255, 0, 0], GREEN: RGB = [0, 255, 0], BLUE: RGB = [0, 0, 255], WHITE: RGB = [255, 255, 255];
const C = (rgb: RGB) => px(...rgb);

describe('openAnimation', () => {
  it('returns null for stills, single frames and other formats', () => {
    expect(openAnimation(gif(2, 2, [RED, GREEN], [{ idx: [0, 1, 1, 0] }]))).toBe(null);
    expect(openAnimation(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe(null);
    expect(openAnimation(new Uint8Array(0))).toBe(null);
    const one = new Uint32Array(4).fill(C(RED));
    expect(openAnimation(apng(2, 2, [{ px: one }]))).toBe(null);
  });

  it('reads GIF frames, with transparency and every disposal method', () => {
    const pal = [RED, GREEN, BLUE, WHITE];
    const a = openAnimation(gif(3, 2, pal, [
      { idx: [0, 0, 0, 0, 0, 0] },
      { x: 1, y: 0, w: 2, h: 1, idx: [1, 3], trans: 3, dispose: 'prev' }, // green at (1,0); white is transparent
      { x: 0, y: 1, w: 1, h: 1, idx: [2], dispose: 'bg' }, // after 'prev': (1,0) is red again
      { x: 2, y: 1, w: 1, h: 1, idx: [1] }, // (0,1) was cleared by 'bg'
    ]))!;
    expect(a.type).toBe('gif');
    expect([a.w, a.h, a.count]).toEqual([3, 2, 4]);
    const r = C(RED), g = C(GREEN), b = C(BLUE);
    expect([...a.frame(0)]).toEqual([r, r, r, r, r, r]);
    expect([...a.frame(1)]).toEqual([r, g, r, r, r, r]);
    expect([...a.frame(2)]).toEqual([r, r, r, b, r, r]);
    expect([...a.frame(3)]).toEqual([r, r, r, 0, r, g]);
    // Going back replays from the start
    expect([...a.frame(1)]).toEqual([r, g, r, r, r, r]);
    expect([...a.frame(99)]).toEqual([...a.frame(3)]);
    // A copy plays on its own canvas
    const a2 = a.copy();
    expect([...a2.frame(1)]).toEqual([r, g, r, r, r, r]);
    expect([...a.frame(3)]).toEqual([r, r, r, 0, r, g]);
  });

  it('decodes interlaced GIFs, local palettes and long LZW streams', () => {
    const w = 37, h = 23, idx: number[] = [], idx2: number[] = [];
    for (let i = 0; i < w * h; i++) { idx.push((i * 7 + (i >> 5)) % 16); idx2.push(i % 3 === 0 ? 1 : 0); }
    const pal = Array.from({ length: 16 }, (_, k): RGB => [k * 16, 255 - k * 16, (k * 37) & 255]);
    const a = openAnimation(gif(w, h, pal, [{ idx, interlace: true }, { idx: idx2, pal: [BLUE, WHITE] }]))!;
    const f0 = a.frame(0), f1 = a.frame(1);
    for (let i = 0; i < w * h; i++) {
      expect(f0[i]).toBe(C(pal[idx[i]!]!));
      expect(f1[i]).toBe(C(idx2[i] ? WHITE : BLUE));
    }
    // Many repeats fill the 4096-entry code table and force clear codes
    const big = [];
    for (let i = 0; i < 200 * 200; i++) big.push((i * i) % 7 === 0 ? 1 : (i >> 3) & 1);
    const mc = 2, enc = lzwEncode(big, mc), blocks = new Uint8Array(subBlocks(enc));
    expect([...lzwDecode(blocks, 0, blocks.length, mc, big.length)]).toEqual(big);
  });

  it('reads APNG frames with dispose and blend ops', () => {
    const r = C(RED), g = C(GREEN), b = C(BLUE), half = px(0, 0, 255, 128);
    const a = openAnimation(apng(2, 2, [
      { px: new Uint32Array([r, r, r, r]) },
      { x: 1, y: 0, w: 1, h: 2, px: new Uint32Array([g, 0]), blend: 'over', dispose: 'prev' },
      { x: 0, y: 0, w: 1, h: 1, px: new Uint32Array([0]), blend: 'source', dispose: 'bg' },
      { x: 0, y: 1, w: 2, h: 1, px: new Uint32Array([b, half]), blend: 'over' },
    ]))!;
    expect(a.type).toBe('apng');
    expect(a.count).toBe(4);
    expect([...a.frame(0)]).toEqual([r, r, r, r]);
    expect([...a.frame(1)]).toEqual([r, g, r, r]); // transparent pixel blended over: red stays
    expect([...a.frame(2)]).toEqual([0, r, r, r]); // 'prev' undid frame 1; source blend wrote transparency
    // 'bg' clears (0,0) to transparent; half-transparent blue blends over red
    expect([...a.frame(3)]).toEqual([0, r, b, px(127, 0, 128)]);
  });

  it('skips a default image that is not part of the animation', () => {
    const r = C(RED), g = C(GREEN), b = C(BLUE);
    const a = openAnimation(apng(1, 1, [{ px: new Uint32Array([g]) }, { px: new Uint32Array([b]) }],
      { hidden: new Uint32Array([r]) }))!;
    expect(a.count).toBe(2);
    expect([...a.frame(0)]).toEqual([g]);
    expect([...a.frame(1)]).toEqual([b]);
  });
});

describe('decodePngPixels', () => {
  it('handles palette, gray and 16-bit pixels with transparency keys', () => {
    // 2-bit palette, 3 pixels wide: indices 0,1,2 packed into one byte (00 01 10 xx)
    const pal = new Uint8Array([...RED, ...GREEN, ...BLUE]);
    const p = decodePngPixels(new Uint8Array([0, 0b00011000]), 3, 1, { depth: 2, color: 3, interlace: 0 }, pal,
      new Uint8Array([255, 0]));
    expect([...p]).toEqual([C(RED), px(0, 255, 0, 0), C(BLUE)]);
    // 4-bit gray: 0, 15 → 0, 255; gray 15 is the transparent key
    const g = decodePngPixels(new Uint8Array([0, 0x0f]), 2, 1, { depth: 4, color: 0, interlace: 0 }, null, new Uint8Array([0, 15]));
    expect([...g]).toEqual([px(0, 0, 0), px(255, 255, 255, 0)]);
    // 16-bit RGB keeps the high byte
    const c = decodePngPixels(new Uint8Array([0, 0x12, 0x34, 0xab, 0xcd, 0xff, 0x00]), 1, 1, { depth: 16, color: 2, interlace: 0 });
    expect([...c]).toEqual([px(0x12, 0xab, 0xff)]);
  });

  it('reads Adam7 interlaced data', () => {
    // 3×3 gray 8-bit: passes 1 (0,0), 4 (2,0), 5 (0,2)(2,2), 6 (1,0)(1,2), 7 (0,1)(1,1)(2,1)
    const raw = new Uint8Array([0, 1, 0, 3, 0, 7, 9, 0, 2, 0, 8, 0, 4, 5, 6]);
    const p = decodePngPixels(raw, 3, 3, { depth: 8, color: 0, interlace: 1 });
    expect([...p].map((v) => v & 255)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
