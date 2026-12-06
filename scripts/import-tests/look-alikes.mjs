// Look-alike color test pictures (developer menu → Test imports), 1 image pixel = 1 bead. Run from the repo root:
// node scripts/import-tests/look-alikes.mjs. Writes public/import-tests/look-alike-settings/ (the import settings
// that use memory distance) and public/import-tests/look-alikes/ (symbols: Debug boards as pictures and close mixes).
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { TEST_BOARDS } from '../../src/core/test-boards.js';
import { rng } from '../../src/core/level.js';

const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4);
  len.writeUInt32BE(data.length); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]);
}
/** RGBA PNG: px(x, y) → [r, g, b], or null for transparent. */
function png(path, w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = px(x, y), o = y * (w * 4 + 1) + 1 + x * 4;
    if (c) { raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  console.log('wrote', path, `${w}×${h}`);
}

// Import settings (the smoke and unit test cases of the look-alike settings, as files)
let dir = 'public/import-tests/look-alike-settings';
mkdirSync(dir, { recursive: true });
// Two near-identical greens (memory distance 0.17) and a red band: Merge look-alikes 0.2 or more gives 2 colors.
png(`${dir}/greens.png`, 6, 6, (x, y) => hex(y === 2 || y === 3 ? '#e53935' : x < 3 ? '#2e7d32' : '#34843a'));
// #000 next to #0b0b0b, plus red: Merge similar 8 keeps the blacks apart, Merge look-alikes 0.5 joins them.
png(`${dir}/near-black.png`, 8, 6, (x, y) => hex(y >= 4 ? '#d9473f' : x < 4 ? '#000000' : '#0b0b0b'));
// Max colors 3 with two blacks and two greens: plain merging joins the greens, Merge look-alikes first the blacks.
png(`${dir}/alike-first.png`, 8, 8, (x, y) => hex([['#000000', '#161616'], ['#3a7a3a', '#3a6a6a']][y >> 2][x >> 2]));
// A 1-pixel line between two similar blues, Max colors 2: Keep outlines keeps the line and merges the blues.
png(`${dir}/outline.png`, 11, 10, (x) => hex(x < 5 ? '#4060c0' : x === 5 ? '#3050b0' : '#4c6ccc'));
// Red and orange halves, Max colors 1: Merged color Saturated keeps the chroma, Average comes out grayer.
png(`${dir}/saturation.png`, 8, 4, (x) => hex(x < 4 ? '#d04040' : '#d09040'));

// Symbols on look-alike colors
dir = 'public/import-tests/look-alikes';
mkdirSync(dir, { recursive: true });
for (const key of ['ramps', 'vision', 'scene', 'grays', 'pairs', 'shades', 'many']) {
  const lv = TEST_BOARDS.find((t) => t.key === key).make(), pal = lv.palette;
  png(`${dir}/${key}.png`, lv.w, lv.h, (x, y) => {
    const c = lv.target[y * lv.w + x];
    return c ? [pal[c * 3 - 3], pal[c * 3 - 2], pal[c * 3 - 1]] : null;
  });
}
// Four close colors mixed at random: near-blacks (symbols must show on them), light skin tones, mid greens.
const MIXES = {
  'near-blacks': ['#141414', '#1d1a21', '#211d17', '#161d1a'],
  'skin-tones': ['#e8b796', '#e0ab89', '#efc3a5', '#dba584'],
  'greens': ['#4f8f41', '#478a47', '#58933c', '#4a8638'],
};
Object.entries(MIXES).forEach(([name, cols], k) => {
  const r = rng(7 + k * 31);
  png(`${dir}/${name}.png`, 10, 7, () => hex(cols[Math.floor(r() * 4)]));
});
// Ten bead colors from near-black to near-white, each next to a shade 6 steps lighter: symbol ink at every lightness.
const SHEET = ['#121212', '#1b2238', '#7a1f22', '#7f7f7f', '#d8433a', '#4f8f41', '#74a4db', '#f2d14b', '#e8b796', '#f4f2ec'];
png(`${dir}/ink-sheet.png`, 4, 10, (x, y) => hex(SHEET[y]).map((v) => Math.min(255, v + [0, 6, 0, 6][x])));
