// Synthetic boards for the developer menu: edge cases and stress sizes rather than artwork (ui/dev.js adds them).

/** HSL (h in turns, s and l 0..1) to [r, g, b] bytes. */
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

/** A level from 1-based color indices into `colors` ([r, g, b] each); colors no cell uses are dropped. */
function finish(w, h, target, colors) {
  const used = new Uint8Array(colors.length + 1);
  for (let i = 0; i < target.length; i++) used[target[i]] = 1;
  const remap = new Uint16Array(colors.length + 1), palette = [];
  for (let c = 1; c <= colors.length; c++) if (used[c]) { remap[c] = palette.length / 3 + 1; palette.push(...colors[c - 1]); }
  for (let i = 0; i < target.length; i++) target[i] = remap[target[i]];
  return { w, h, palette: Uint8Array.from(palette), target };
}

/** Every cell from fill(x, y): a 1-based color, or 0 for a gap. For the small boards. */
function grid(w, h, colors, fill) {
  const target = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) target[y * w + x] = fill(x, y);
  return finish(w, h, target, colors);
}

/** Bands of rainbow colors: n hues, full saturation. */
const rainbow = (n, l = 0.55) => Array.from({ length: n }, (_, k) => hsl(k / n, 0.75, l));

/** Smooth blobs of n colors over a w×h board, the same number of blobs at any size (stress boards). */
function plasma(w, h, n) {
  const target = new Uint16Array(w * h), k = 14 / Math.max(w, h);
  const sx = Float32Array.from({ length: w }, (_, x) => Math.sin(x * k * 1.3));
  const sy = Float32Array.from({ length: h }, (_, y) => Math.sin(y * k * 0.9 + 1));
  const sd = Float32Array.from({ length: w + h }, (_, d) => Math.sin(d * k * 0.7 + 2));
  const cx = w * 0.62, cy = h * 0.38;
  for (let y = 0, i = 0; y < h; y++) {
    const dy = (y - cy) * (y - cy);
    for (let x = 0; x < w; x++, i++) {
      const v = (sx[x] + sy[y] + sd[x + y] + Math.sin(Math.sqrt((x - cx) * (x - cx) + dy) * k * 1.7)) / 4; // -1..1
      target[i] = 1 + Math.min(n - 1, Math.floor((v + 1) / 2 * n));
    }
  }
  return finish(w, h, target, rainbow(n));
}

/** Concentric wall rings with one door each, so the corridor between them winds from the edge to the middle. */
function rings(S) {
  const mid = S >> 1;
  return grid(S, S, [[70, 62, 92], [240, 214, 140]], (x, y) => {
    const r = Math.min(x, y, S - 1 - x, S - 1 - y);
    if (r % 2) return 2; // corridor
    const doorY = (r / 2) % 2 ? r : S - 1 - r;
    return r > 0 && x === mid && y === doorY ? 2 : 1;
  });
}

/** Four hue families in rows, four shades in each that differ by a few RGB steps (look-alike colors). */
function shades() {
  const fam = [[60, 140, 80], [70, 110, 190], [150, 150, 150], [220, 170, 130]];
  const colors = [];
  for (const [r, g, b] of fam) for (let s = 0; s < 4; s++) colors.push([r + s * 5, g + s * 5, b + s * 5]);
  return grid(16, 12, colors, (x, y) => (y / 3 | 0) * 4 + (x / 4 | 0) + 1);
}

/** 256 colors in 2×2 blocks: hue across, lightness down. */
function many() {
  const colors = [];
  for (let by = 0; by < 16; by++) for (let bx = 0; bx < 16; bx++) colors.push(hsl(bx / 16, 0.7, 0.25 + by * 0.033));
  return grid(32, 32, colors, (x, y) => (y >> 1) * 16 + (x >> 1) + 1);
}

/** The boards, in library order. `make()` builds the level ({w, h, palette, target}); the big ones take a moment. */
export const TEST_BOARDS = [
  { key: 'pair', name: '2 beads', make: () => grid(2, 1, rainbow(2), (x) => x + 1) },
  { key: 'checker', name: 'Checkerboard', make: () => grid(12, 12, [[240, 240, 240], [40, 40, 52]], (x, y) => (x + y) % 2 + 1) },
  { key: 'shades', name: 'Close shades', make: shades },
  { key: 'many', name: '256 colors', make: many },
  { key: 'islands', name: 'Islands and gaps', make: () => grid(26, 26, rainbow(4),
    (x, y) => (x % 3 === 2 || y % 3 === 2 ? 0 : ((x / 3 | 0) + (y / 3 | 0)) % 4 + 1)) },
  { key: 'rings', name: 'Rings', make: () => rings(31) },
  { key: 'wide', name: 'Wide strip', make: () => grid(300, 3, rainbow(10), (x) => (x / 30 | 0) + 1) },
  { key: 'tall', name: 'Tall strip', make: () => grid(3, 200, rainbow(8), (x, y) => (y / 25 | 0) + 1) },
  { key: 'big', name: '512 × 512', make: () => plasma(512, 512, 24) },
  { key: 'huge', name: '2048 × 2048', make: () => plasma(2048, 2048, 32) },
];
