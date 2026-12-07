// Test helpers for building tiny levels and pixel images by hand.
import type { GameState, Level } from '../../src/core/types.ts';

/** RGB triple. */
export type RGB = [number, number, number];
/** A picture as ABGR pixels. */
export interface Img { w: number; h: number; px: Uint32Array }

/** Pack r,g,b,a into the ABGR Uint32 layout the importer uses. */
export const px = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** A level straight from 1-based target colors (palette contents don't matter to the rules). */
export function makeLevel(w: number, h: number, target: number[], nColors = Math.max(...target)): Level {
  return { w, h, palette: new Uint8Array(nColors * 3), target: Uint16Array.from(target) };
}

/** A game state for Game(level, state). */
export function makeState(beads: number[], nColors: number, { capacity = 4, step = 2, maxCap = 8 } = {}): GameState {
  return { beads: Uint16Array.from(beads), tray: new Uint32Array(nColors + 1), capacity, step, maxCap };
}

/** Grid of ABGR pixels from ASCII rows; `pal` maps chars to [r,g,b]; '.' is transparent. */
export function pixelsFromAscii(rows: string[], pal: Record<string, number[]>): Img {
  const h = rows.length, w = rows[0]!.length, out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y]![x]!;
    out[y * w + x] = ch === '.' ? 0 : px(...(pal[ch] as RGB));
  }
  return { w, h, px: out };
}

/** Nearest-neighbour upscale by integer factors, optionally cropping `crop` pixels off the top-left. */
export function upscale({ w, h, px: src }: Img, s: number, crop = 0): Img {
  const W = w * s - crop, H = h * s - crop, out = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    out[y * W + x] = src[Math.floor((y + crop) / s) * w + Math.floor((x + crop) / s)]!;
  }
  return { w: W, h: H, px: out };
}

/** RGBA bytes (as canvas getImageData returns) for a pixel grid. */
export const rgba = (img: Img) => new Uint8Array(img.px.buffer.slice(0));

/** Deterministic random generator (Park–Miller) for noisy test images. */
export function rng(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** Random pixel art: every pixel picks one of `pal` (an array of [r,g,b]). */
export function randomArt(w: number, h: number, pal: number[][], seed = 7): Img {
  const r = rng(seed), out = new Uint32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px(...(pal[Math.floor(r() * pal.length)] as RGB));
  return { w, h, px: out };
}

/** Add ±amp noise to every channel (a stand-in for JPEG artifacts). */
export function addNoise(img: Img, amp: number, seed = 3): Img {
  const r = rng(seed), c = (v: number) => Math.max(0, Math.min(255, v + Math.round((r() * 2 - 1) * amp)));
  const out = img.px.map((p) => px(c(p & 255), c((p >>> 8) & 255), c((p >>> 16) & 255), p >>> 24));
  return { ...img, px: out };
}

/**
 * Enlarge by a possibly fractional factor f > 1 the way a good image resizer does (area averaging): cells end up
 * f pixels wide on average, and pixels straddling a cell edge blend both colors. `shift` crops output pixels off
 * the top-left.
 */
export function resizeSmooth({ w, h, px: src }: Img, f: number, shift = 0): Img {
  const W = Math.floor(w * f - shift), H = Math.floor(h * f - shift), out = new Uint32Array(W * H);
  const cover = (o: number): [number, number][] => { // source pixels and weights under output pixel o
    const a = (o + shift) / f, b = (o + shift + 1) / f, i = Math.floor(a), j = Math.min(Math.floor(b - 1e-9), i + 1);
    return j > i ? [[i, (j - a) * f], [j, (b - j) * f]] : [[i, 1]];
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (const s of [0, 8, 16, 24]) {
      let acc = 0;
      for (const [sy, wy] of cover(y)) for (const [sx, wx] of cover(x)) {
        acc += ((src[Math.min(h - 1, sy) * w + Math.min(w - 1, sx)]! >>> s) & 255) * wx * wy;
      }
      v |= Math.round(acc) << s;
    }
    out[y * W + x] = v >>> 0;
  }
  return { w: W, h: H, px: out };
}
