// Synthetic boards for the developer menu's Debug folder: edge cases, look-alike colors and stress sizes (ui/dev.ts).
import type { Level } from './types.ts';

type Rgb = [r: number, g: number, b: number];
/** A Debug folder board: `key` (its id is 'debug-<key>'), its name, and `make()` building the level. */
export interface TestBoard { key: string; name: string; make: () => Level }

/** HSL (h in turns, s and l 0..1) to [r, g, b] bytes. */
function hsl(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

/** A level from 1-based color indices into `colors` ([r, g, b] each); colors no cell uses are dropped. */
function finish(w: number, h: number, target: Uint16Array, colors: Rgb[]): Level {
  const used = new Uint8Array(colors.length + 1);
  for (let i = 0; i < target.length; i++) used[target[i]!] = 1;
  const remap = new Uint16Array(colors.length + 1), palette: number[] = [];
  for (let c = 1; c <= colors.length; c++) if (used[c]) { remap[c] = palette.length / 3 + 1; palette.push(...colors[c - 1]!); }
  for (let i = 0; i < target.length; i++) target[i] = remap[target[i]!]!;
  return { w, h, palette: Uint8Array.from(palette), target };
}

/** Every cell from fill(x, y): a 1-based color, or 0 for a gap. For the small boards. */
function grid(w: number, h: number, colors: Rgb[], fill: (x: number, y: number) => number) {
  const target = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) target[y * w + x] = fill(x, y);
  return finish(w, h, target, colors);
}

/** Bands of rainbow colors: n hues, full saturation. */
const rainbow = (n: number, l = 0.55) => Array.from({ length: n }, (_, k) => hsl(k / n, 0.75, l));

/** Smooth blobs of n colors over a w×h board, the same number of blobs at any size (stress boards). */
function plasma(w: number, h: number, n: number) {
  const target = new Uint16Array(w * h), k = 14 / Math.max(w, h);
  const sx = Float32Array.from({ length: w }, (_, x) => Math.sin(x * k * 1.3));
  const sy = Float32Array.from({ length: h }, (_, y) => Math.sin(y * k * 0.9 + 1));
  const sd = Float32Array.from({ length: w + h }, (_, d) => Math.sin(d * k * 0.7 + 2));
  const cx = w * 0.62, cy = h * 0.38;
  for (let y = 0, i = 0; y < h; y++) {
    const dy = (y - cy) * (y - cy);
    for (let x = 0; x < w; x++, i++) {
      const v = (sx[x]! + sy[y]! + sd[x + y]! + Math.sin(Math.sqrt((x - cx) * (x - cx) + dy) * k * 1.7)) / 4; // -1..1
      target[i] = 1 + Math.min(n - 1, Math.floor((v + 1) / 2 * n));
    }
  }
  return finish(w, h, target, rainbow(n));
}

/** Concentric wall rings with one door each, so the corridor between them winds from the edge to the middle. */
function rings(S: number) {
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
  const fam: Rgb[] = [[60, 140, 80], [70, 110, 190], [150, 150, 150], [220, 170, 130]];
  const colors: Rgb[] = [];
  for (const [r, g, b] of fam) for (let s = 0; s < 4; s++) colors.push([r + s * 5, g + s * 5, b + s * 5]);
  return grid(16, 12, colors, (x, y) => (y / 3 | 0) * 4 + (x / 4 | 0) + 1);
}

/** 256 colors in 2×2 blocks: hue across, lightness down. */
function many() {
  const colors: Rgb[] = [];
  for (let by = 0; by < 16; by++) for (let bx = 0; bx < 16; bx++) colors.push(hsl(bx / 16, 0.7, 0.25 + by * 0.033));
  return grid(32, 32, colors, (x, y) => (y >> 1) * 16 + (x >> 1) + 1);
}

/** '#rrggbb' to [r, g, b]. */
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/**
 * A small landscape of look-alike groups mixed cell by cell: five sky blues, four grasses, three sands and five
 * near-blacks (pure black included), with one red and one cream that have no look-alike. Used for the bead and
 * symbol design (symbols, dark edges, telling close colors apart at play zoom).
 */
function scene() {
  const G = [['#6f9fd8', '#74a4db', '#79a9de', '#7eaee1', '#83b3e4'], ['#4a8a3c', '#4f8f41', '#549446', '#5a9a4b'],
    ['#d9b48a', '#dcb78e', '#e0bb93'], ['#000000', '#0b0b0b', '#161616', '#1c1f2a', '#2a2a2a'], ['#d9473f', '#f4f1e8']];
  const colors = G.flat().map(hex), at = (g: number, k: number) =>
 G.slice(0, g).flat().length + k + 1;
  return grid(14, 12, colors, (x, y) => {
    if (y < 4) return at(0, Math.min(4, (x + 2 * y) >> 2));
    if (y < 7) return at(1, ((x * 3 + y * 5) >> 2) % 4);
    if (y < 9) return y === 8 && x >= 5 && x <= 8 ? at(4, x < 7 ? 0 : 1) : at(2, (x + y * 2) % 3);
    return at(3, (x * 2 + y) % 5);
  });
}

/** Look-alike pairs, one per row, each half a row wide: two blues, two sands, red and green, black and near-black. */
function pairs() {
  const P = [['#74a4db', '#79a9de'], ['#dcb78e', '#e0bb93'], ['#d9473f', '#4f8f41'], ['#000000', '#0b0b0b']];
  return grid(8, 4, P.flat().map(hex), (x, y) => y * 2 + (x >> 2) + 1);
}

/**
 * Colors that are far apart with typical vision but look alike with a color vision deficiency: a band each for
 * red-blind, green-blind and blue-blind, with two pairs in each. With typical vision only the two bright greens of the
 * blue-blind band get symbols (they are close for everyone); picking a color vision in Settings marks the pairs in its band.
 */
function colorVision() {
  const P = [['#ff5500', '#008800', '#ee00ff', '#0066ff'], ['#ff4455', '#00bb44', '#ee33ee', '#00aaee'],
    ['#ff0077', '#ff4422', '#44dd55', '#00dd00']];
  return grid(12, 9, P.flat().map(hex), (x, y) => (y / 3 | 0) * 4 + (x / 3 | 0) + 1);
}

/** 20 grays one step apart: more mutual look-alikes than there are symbols (16) at the wider symbol setting. */
function grays() {
  const colors = Array.from({ length: 20 }, (_, k): Rgb => [110 + k, 110 + k, 110 + k]);
  return grid(20, 10, colors, (x, y) => (x + y * 3) % 20 + 1);
}

/**
 * Three shade ramps of six steps each (greens, skin tones, grays), in bands of three columns: each step is a
 * look-alike of the next and fairly close to the one after, so close colors must never share a symbol.
 */
function ramps() {
  const R: Rgb[] = [[74, 138, 60], [226, 176, 140], [96, 96, 104]], step = [12, 9, 14];
  const colors = R.flatMap((c, r) => Array.from({ length: 6 }, (_, k) => c.map((v) => Math.min(255, v + k * step[r]!)) as Rgb));
  return grid(18, 9, colors, (x, y) => (y / 3 | 0) * 6 + (x / 3 | 0) + 1);
}

/** The boards, in library order. `make()` builds the level ({w, h, palette, target}); the big ones take a moment. */
export const TEST_BOARDS: TestBoard[] = [
  { key: 'pair', name: '2 beads', make: () => grid(2, 1, rainbow(2), (x) => x + 1) },
  { key: 'checker', name: 'Checkerboard', make: () => grid(12, 12, [[240, 240, 240], [40, 40, 52]], (x, y) => (x + y) % 2 + 1) },
  { key: 'shades', name: 'Close shades', make: shades },
  { key: 'many', name: '256 colors', make: many },
  { key: 'scene', name: 'Look-alike landscape', make: scene },
  { key: 'pairs', name: 'Look-alike pairs', make: pairs },
  { key: 'vision', name: 'Color-blind look-alikes', make: colorVision },
  { key: 'grays', name: '20 grays', make: grays },
  { key: 'ramps', name: 'Shade ramps', make: ramps },
  { key: 'islands', name: 'Islands and gaps', make: () => grid(26, 26, rainbow(4),
    (x, y) => (x % 3 === 2 || y % 3 === 2 ? 0 : ((x / 3 | 0) + (y / 3 | 0)) % 4 + 1)) },
  { key: 'rings', name: 'Rings', make: () => rings(31) },
  // Starting layouts: a 20x20 group that must take four colors (the Color groups layout lays them in rings around
  // one point; Color blobs gives each a compact blob), and 64 small groups (Color blobs merges them into blobs).
  { key: 'one-group', name: 'One group, four colors', make: () => grid(40, 20, rainbow(5),
    (x, y) => (x < 20 ? 1 : 2 + (y / 5 | 0))) },
  { key: 'blocks', name: 'Small groups', make: () => grid(16, 16, rainbow(4),
    (x, y) => 1 + ((x >> 1) % 2) + 2 * ((y >> 1) % 2)) },
  // Tap correction (core/tap-resolve.ts): lone beads and one-bead lines right next to big areas, on beads about
  // 1.2 mm wide when the board fits a phone, so near misses between small and big targets are easy to try.
  { key: 'mistaps', name: 'Near misses', make: () => grid(48, 48, rainbow(8), (x, y) => {
    if (x % 6 === 3 && y % 6 === 3) return 5 + ((x + y) / 6 | 0) % 2; // lone dots
    if (y === 15 || x === 33) return 7 + (x < 24 ? 0 : 1); // thin lines
    return 1 + (x < 24 ? 0 : 1) + (y < 24 ? 0 : 2); // four big areas
  }) },
  { key: 'wide', name: 'Wide strip', make: () => grid(300, 3, rainbow(10), (x) => (x / 30 | 0) + 1) },
  { key: 'tall', name: 'Tall strip', make: () => grid(3, 200, rainbow(8), (_x, y) => (y / 25 | 0) + 1) },
  { key: 'p44k', name: 'PROTO 210 × 210', make: () => plasma(210, 210, 20) },
  { key: 'big', name: '512 × 512', make: () => plasma(512, 512, 24) },
  { key: 'huge', name: '2048 × 2048', make: () => plasma(2048, 2048, 32) },
];
