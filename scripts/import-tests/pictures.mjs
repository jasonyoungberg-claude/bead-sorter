// Still test pictures for Test pictures (Add images menu, developer mode), 1 image pixel = 1 bead. Run from the repo
// root: node scripts/import-tests/pictures.mjs. Writes public/import-tests/look-alikes/ (pictures full of colors players
// mix up: merge look-alikes, symbols) and public/import-tests/gradients/ (smooth sRGB gradients: color reduction).
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { TEST_BOARDS } from '../../src/core/test-boards.js';

// ---- PNG writer
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4);
  len.writeUInt32BE(data.length); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]);
}
/** RGBA PNG from 0xRRGGBB ints (-1 = transparent). */
function png(path, w, h, cells) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = cells[y * w + x], o = y * (w * 4 + 1) + 1 + x * 4;
    if (c >= 0) { raw[o] = (c >> 16) & 255; raw[o + 1] = (c >> 8) & 255; raw[o + 2] = c & 255; raw[o + 3] = 255; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  console.log('wrote', path, `${w}×${h}`);
}
const picture = (w, h, fill) => {
  const cells = new Int32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = fill(x, y);
  return { w, h, cells };
};

// ---- Colors (0xRRGGBB ints), OKLab as in the color memory demo
const LIN = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const gam = (v) => { v = Math.max(0, Math.min(1, v)); v = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; return Math.round(v * 255); };
const rgbInt = (r, g, b) => (r << 16) | (g << 8) | b;
const H6 = (h) => parseInt(h.slice(1), 16);
function oklab(c) {
  const r = LIN[(c >> 16) & 255], g = LIN[(c >> 8) & 255], b = LIN[c & 255];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab(L, A, B) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return rgbInt(gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));
}
function mixOk(a, b, t) { const p = oklab(a), q = oklab(b); return fromOklab(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t); }
function ramp(stops, t) {
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) return mixOk(stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  return stops[stops.length - 1][1];
}
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** HSL (h in turns) to an int. */
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return rgbInt(f(0), f(8), f(4));
}

// ---- Look-alike pictures: the color memory demo's Sunset harbor and Garden, and the Debug board landscape
/** A sunset over a harbor: a 12-step sky ramp, its darker reflection, a sun of close yellows, near-black hills and boats. */
function sunset() {
  seed = 7; const w = 48, h = 32, cells = new Int32Array(w * h), hz = 19;
  const sky = [[0, H6('#2d1b4e')], [0.35, H6('#6b2f6b')], [0.62, H6('#c2456a')], [0.82, H6('#ee7a52')], [1, H6('#f9b25e')]];
  const lv = 12, skyC = Array.from({ length: lv }, (_, i) => ramp(sky, i / (lv - 1)));
  const seaC = skyC.map((c) => { const p = oklab(c); return fromOklab(p[0] * 0.8, p[1] * 0.85, p[2] * 0.85); });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c;
    if (y < hz) { const t = y / (hz - 1) * (lv - 1); let l = Math.floor(t); if (rnd() < (t - l) * 0.6) l++; c = skyC[Math.min(lv - 1, l)]; }
    else { const t = (h - 1 - y) / (h - hz) * (lv - 1); const l = Math.floor(t) + (((x >> 2) + y) % 3 === 0 ? 1 : 0); c = seaC[Math.max(0, Math.min(lv - 1, l))]; }
    const dx = x - 33, dy = y - 14, r = Math.hypot(dx, dy * 1.1);
    if (y < hz) { if (r < 2.2) c = H6('#fff0b8'); else if (r < 4.4) c = H6('#ffe08a'); else if (r < 5.3) c = H6('#ffd36f'); }
    if (y >= hz && Math.abs(x - 33) <= 3 - (y - hz) / 6 && (x + y) % 2 === 0) c = y % 2 ? H6('#f6c46a') : H6('#f2b85f');
    const far = hz - 2 - Math.round(2 * Math.sin(x / 5) + Math.sin(x / 2.3));
    if (y >= far && y < hz && x < 26) c = H6('#3b2547');
    const near = h - 9 + Math.round(3 * Math.sin(x / 7 + 1)) + (x > 18 ? 12 : 0);
    if (y >= near) c = y >= near + 4 ? H6('#0d0a12') : y >= near + 2 ? H6('#120e18') : H6('#17121e');
    if (x === 40 && y >= 8 && y < 24) c = H6('#1c1726');
    if (y >= 8 && y < 12 && x >= 39 && x <= 41) c = y === 9 ? H6('#ffe9a3') : H6('#1c1726');
    if (y >= 22 && y <= 23 && x >= 10 && x <= 18 - (y - 22)) c = H6('#1a1420');
    if (y >= 14 && y < 22 && x >= 13 && x <= 13 + (y - 14) * 0.7) c = x - 13 < (y - 14) * 0.35 ? H6('#c94038') : H6('#d9473f');
    if (y === 21 && x === 13) c = H6('#1a1420');
    cells[y * w + x] = c;
  }
  return { w, h, cells };
}
/** A garden: four close sky blues, five close grasses, three soils, white clouds and fence, pink and red flowers. */
function garden() {
  seed = 11; const w = 40, h = 32, cells = new Int32Array(w * h);
  const sky = ['#8ec5f0', '#93c9f2', '#98cdf4', '#9fd2f6'].map(H6), gr = ['#3f7d34', '#4a8a3c', '#4f8f41', '#5a9a4b', '#6aa857'].map(H6);
  const soil = ['#6b4a2f', '#704e32', '#5e4029'].map(H6);
  const nz = (x, y) => Math.sin(x * 0.45 + y * 0.2) + Math.sin(y * 0.6 - x * 0.17) + 0.6 * Math.sin(x * 1.3 + y * 1.1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c;
    if (y < 10) c = sky[Math.min(3, (y / 2.6) | 0)];
    else if (y >= h - 3) c = soil[(x + y * 2) % 3];
    else c = gr[Math.max(0, Math.min(4, Math.round(2 + nz(x, y))))];
    if (y < 7 && Math.hypot((x - 9) / 2.2, y - 3) < 2.2) c = y < 3 ? H6('#f4f6f8') : H6('#eef1f4');
    if (y < 7 && Math.hypot((x - 28) / 2.6, y - 4) < 2) c = H6('#f4f6f8');
    if (y >= 9 && y < 15 && (x % 5 === 1 || x % 5 === 2) && x < 38) c = x % 5 === 2 ? H6('#e9e4d6') : H6('#f4f1e8');
    if ((y === 10 || y === 13) && x < 38) c = H6('#fffdf6');
    cells[y * w + x] = c;
  }
  for (let f = 0; f < 22; f++) {
    const x = 2 + Math.floor(rnd() * (w - 4)), y = 18 + Math.floor(rnd() * (h - 23)), pink = rnd() < 0.6, tone = rnd() < 0.5;
    const pet = pink ? (tone ? '#e86a9a' : '#ec74a2') : (tone ? '#d9473f' : '#d24a44'), mid = tone ? '#f4c542' : '#f7cc4f';
    for (let k = 1; k <= 2; k++) if (y + k < h - 3) cells[(y + k) * w + x] = H6('#2f6b2a');
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) cells[(y + dy) * w + x + dx] = H6(pet);
    cells[y * w + x] = H6(mid);
  }
  return { w, h, cells };
}
/** A Debug board as a picture (gaps transparent). */
function board(key) {
  const lv = TEST_BOARDS.find((t) => t.key === key).make(), p = lv.palette;
  return picture(lv.w, lv.h, (x, y) => { const c = lv.target[y * lv.w + x]; return c ? rgbInt(p[c * 3 - 3], p[c * 3 - 2], p[c * 3 - 1]) : -1; });
}

let dir = 'public/import-tests/look-alikes';
mkdirSync(dir, { recursive: true });
for (const [name, pic] of [['sunset-harbor', sunset()], ['garden', garden()], ['landscape', board('scene')]]) png(`${dir}/${name}.png`, pic.w, pic.h, pic.cells);

// ---- Gradients: every bead a different color (or nearly), so the colors must be reduced
dir = 'public/import-tests/gradients';
mkdirSync(dir, { recursive: true });
// Hue across, lightness down (black to white), full saturation
png(`${dir}/hue-lightness.png`, 64, 48, picture(64, 48, (x, y) => hsl(x / 64, 1, (y + 0.5) / 48)).cells);
// Hue across, saturation down (full color to gray), mid lightness
png(`${dir}/hue-saturation.png`, 64, 48, picture(64, 48, (x, y) => hsl(x / 64, 1 - y / 47, 0.5)).cells);
// The whole RGB cube at 16 levels (4096 colors): red across and green down in each tile, blue from tile to tile. Tiles
// are mirrored so neighbors match at their shared edge: every step between beads is one level of one channel.
png(`${dir}/rgb-cube.png`, 64, 64, picture(64, 64, (x, y) => {
  const tx = x >> 4, ty = y >> 4, b = ty * 4 + (ty % 2 ? 3 - tx : tx);
  const r = tx % 2 ? 15 - (x & 15) : x & 15, g = ty % 2 ? 15 - (y & 15) : y & 15;
  return rgbInt(r * 17, g * 17, b * 17);
}).cells);
// Two-dimensional sRGB ramp between four corner colors (red, yellow, blue, white), mixed in sRGB
png(`${dir}/four-corners.png`, 48, 48, picture(48, 48, (x, y) => {
  const u = x / 47, v = y / 47, C = [[230, 40, 40], [250, 220, 50], [40, 70, 220], [250, 250, 250]];
  const ch = (k) => Math.round((C[0][k] * (1 - u) + C[1][k] * u) * (1 - v) + (C[2][k] * (1 - u) + C[3][k] * u) * v);
  return rgbInt(ch(0), ch(1), ch(2));
}).cells);
// Every gray from black to white
png(`${dir}/grays-256.png`, 32, 8, picture(32, 8, (x, y) => { const g = y * 32 + x; return rgbInt(g, g, g); }).cells);
// The Debug board: 256 colors in 2×2 blocks, hue across and lightness down
const many = board('many');
png(`${dir}/colors-256.png`, many.w, many.h, many.cells);
