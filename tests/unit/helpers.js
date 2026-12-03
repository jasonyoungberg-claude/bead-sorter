// Test helpers for building tiny levels and pixel images by hand.

/** Pack r,g,b,a into the ABGR Uint32 layout the importer uses. */
export const px = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** A level straight from 1-based target colors (palette contents don't matter to the rules). */
export function makeLevel(w, h, target, nColors = Math.max(...target)) {
  return { w, h, palette: new Uint8Array(nColors * 3), target: Uint16Array.from(target) };
}

/** A game state for Game(level, state). */
export function makeState(beads, nColors, { capacity = 4, step = 2, maxCap = 8 } = {}) {
  return { beads: Uint16Array.from(beads), tray: new Uint32Array(nColors + 1), capacity, step, maxCap };
}

/** Grid of ABGR pixels from ASCII rows; `pal` maps chars to [r,g,b]; '.' is transparent. */
export function pixelsFromAscii(rows, pal) {
  const h = rows.length, w = rows[0].length, out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x];
    out[y * w + x] = ch === '.' ? 0 : px(...pal[ch]);
  }
  return { w, h, px: out };
}

/** Nearest-neighbour upscale by integer factors, optionally cropping `crop` pixels off the top-left. */
export function upscale({ w, h, px: src }, s, crop = 0) {
  const W = w * s - crop, H = h * s - crop, out = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    out[y * W + x] = src[Math.floor((y + crop) / s) * w + Math.floor((x + crop) / s)];
  }
  return { w: W, h: H, px: out };
}

/** RGBA bytes (as canvas getImageData returns) for a pixel grid. */
export const rgba = (img) => new Uint8Array(img.px.buffer.slice(0));
