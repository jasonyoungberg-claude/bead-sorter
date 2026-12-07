import { describe, it, expect } from 'vitest';
import { detectScale, buildLevel } from '../../src/core/pixel-art.ts';
import { imageToLevel } from '../../src/core/import-pipeline.ts';
import { px, pixelsFromAscii, upscale, rgba } from './helpers.ts';

const PAL = { r: [220, 40, 40], g: [40, 200, 60], b: [40, 60, 220], y: [240, 220, 40], k: [10, 10, 10] };
const ART = pixelsFromAscii([
  'kkrrrkk',
  'krrgrrk',
  'rrgggrr',
  'rbbybbr',
  'rrbbbrr',
], PAL);
const NONE = { sx: 1, ox: 0, sy: 1, oy: 0 };

describe('detectScale', () => {
  it('leaves true 1:1 pixel art alone', () => {
    expect(detectScale(ART.w, ART.h, ART.px)).toEqual(NONE);
  });

  it('finds an integer upscale', () => {
    for (const s of [2, 3, 5]) {
      const img = upscale(ART, s);
      expect(detectScale(img.w, img.h, img.px)).toEqual({ sx: s, ox: 0, sy: s, oy: 0 });
    }
  });

  it('finds an upscale whose top-left was cropped', () => {
    const img = upscale(ART, 4, 1); // first block is 3 pixels wide
    expect(detectScale(img.w, img.h, img.px)).toEqual({ sx: 4, ox: 3, sy: 4, oy: 3 });
  });

  it('needs more than one edge before shrinking', () => {
    // A single vertical edge at x=4 fits a 2x and 4x grid, but that is not evidence of upscaling.
    const img = pixelsFromAscii(['rrrrbbbb', 'rrrrbbbb', 'rrrrbbbb', 'rrrrbbbb'], PAL);
    expect(detectScale(img.w, img.h, img.px)).toEqual(NONE);
  });

  it('refuses very lopsided scales', () => {
    const src = pixelsFromAscii(['rbr', 'brb', 'rbr'], PAL);
    // stretch 10x horizontally, 2x vertically: both axes have clear edges, but 10:2 is too lopsided
    const W = 30, H = 6, out = new Uint32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = src.px[Math.floor(y / 2) * 3 + Math.floor(x / 10)]!;
    expect(detectScale(W, H, out)).toEqual(NONE);
  });

  it('treats all transparent pixels as the same color', () => {
    const img = upscale(pixelsFromAscii(['.r.', 'r.r', '.r.'], PAL), 3);
    img.px[0] = px(5, 5, 5, 0); // transparent, but a different RGB
    expect(detectScale(img.w, img.h, img.px).sx).toBe(3);
  });
});

describe('buildLevel', () => {
  it('maps pixels to 1-based colors and transparency to 0', () => {
    const img = pixelsFromAscii(['r.', 'rb'], PAL);
    const L = buildLevel(img.w, img.h, img.px);
    expect(L.w).toBe(2);
    expect(L.palette.length).toBe(6);
    expect(L.target[1]).toBe(0);
    expect(L.target[0]).toBe(L.target[2]);
    expect(L.target[0]).not.toBe(L.target[3]);
    const c = L.target[3]! - 1;
    expect([...L.palette.slice(c * 3, c * 3 + 3)]).toEqual(PAL.b);
  });

  it('orders the palette with grays first, then by hue', () => {
    const img = pixelsFromAscii(['bgrk'], PAL);
    const L = buildLevel(img.w, img.h, img.px);
    const colors = [];
    for (let i = 0; i < L.palette.length; i += 3) colors.push([...L.palette.slice(i, i + 3)]);
    expect(colors).toEqual([PAL.k, PAL.r, PAL.g, PAL.b]);
  });

  it('rejects a fully transparent image', () => {
    expect(() => buildLevel(2, 1, new Uint32Array(2))).toThrow(/transparent/);
  });
});

describe('imageToLevel', () => {
  it('shrinks an upscaled image back to its pixels', () => {
    const img = upscale(ART, 3);
    const res = imageToLevel(img.w, img.h, rgba(img));
    expect(res.scale).toEqual({ sx: 3, ox: 0, sy: 3, oy: 0 });
    expect(res.tolerant).toBe(false);
    const direct = buildLevel(ART.w, ART.h, ART.px);
    expect(res.level.w).toBe(ART.w);
    expect(res.level.h).toBe(ART.h);
    expect([...res.level.target]).toEqual([...direct.target]);
    expect([...res.level.palette]).toEqual([...direct.palette]);
  });

  it('keeps 1:1 art at full size', () => {
    const res = imageToLevel(ART.w, ART.h, rgba(ART));
    expect(res.level.w).toBe(ART.w);
    expect(res.level.h).toBe(ART.h);
  });

  it('recovers a noisy (JPEG-like) upscale with color tolerance', () => {
    const img = upscale(ART, 4);
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const jitter = (v: number) => Math.max(0, Math.min(255, v + Math.round((rand() * 2 - 1) * 4)));
    for (let i = 0; i < img.px.length; i++) {
      const p = img.px[i]!;
      img.px[i] = px(jitter(p & 255), jitter((p >>> 8) & 255), jitter((p >>> 16) & 255));
    }
    const res = imageToLevel(img.w, img.h, rgba(img));
    expect(res.tolerant).toBe(true);
    expect(res.scale.sx).toBe(4);
    expect(res.level.w).toBe(ART.w);
    expect(res.level.palette.length / 3).toBe(5);
  });
});
