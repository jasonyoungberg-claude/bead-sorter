// A few original starter pictures so the game is playable before importing anything.
import { buildLevel } from './pixel-art.ts';
import type { Level } from './types.ts';

const hex = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; // ABGR
};

function fromAscii(rows: string[], pal: Record<string, string>) {
  const H = rows.length, W = rows[0]!.length, px = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = rows[y]![x]!;
    px[y * W + x] = ch === '.' ? 0 : hex(pal[ch]!);
  }
  return buildLevel(W, H, px);
}

function heart() {
  return fromAscii([
    'bbbbbbbbbbbbb',
    'bbkkkbbbkkkbb',
    'bkrrrkbkrrrkb',
    'kkrwrrkrrrrrk',
    'krwrrrrrrrrrk',
    'krrrrrrrrrrdk',
    'kkrrrrrrrrrdk',
    'bkrrrrrrrrdkb',
    'bbkrrrrrrdkbb',
    'bbbkrrrrdkbbb',
    'bbbbkrrdkbbbb',
    'bbbbbkdkbbbbb',
    'bbbbbbkbbbbbb',
  ], { b: '#bfe3ff', k: '#3a2333', r: '#ff5a7a', w: '#ffe0e8', d: '#c23757' });
}

function cactus() {
  return fromAscii([
    '..............',
    '......gg......',
    '.....gGGg.....',
    '.....gGGg..g..',
    '..g..gGGg.gGg.',
    '.gGg.gGGg.gGg.',
    '.gGg.gGGg.gGg.',
    '.gGggGGGggGg..',
    '..gGGGGGGGg...',
    '...ggGGGgg....',
    '.....gGGg.....',
    '....ttttttt...',
    '...TTTTTTTTT..',
    '....ttttttt...',
    '....ttttttt...',
    '.....ttttt....',
  ].map((r) => r.padEnd(14, '.')), { g: '#2f8a4a', G: '#5cc46a', t: '#c9693f', T: '#e08a5a' });
}

function sunset() {
  const W = 28, H = 18, px = new Uint32Array(W * H);
  const sky = ['#2b2050', '#4a2a6a', '#7a3577', '#b84a6e', '#e86f5c', '#f7a35a'].map(hex);
  const sea = ['#1d3557', '#24456b', '#2f5d85'].map(hex);
  const sun = hex('#ffe08a'), sunR = hex('#ffc65c'), hill = hex('#191433'), hill2 = hex('#2a1f48');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c: number;
    if (y < 12) {
      c = sky[Math.min(5, Math.floor(y / 2))]!;
      const dx = x - 14, dy = y - 11.5, d = Math.sqrt(dx * dx + dy * dy * 1.1);
      if (d < 5.2) c = d < 3.8 ? sun : sunR;
      const h1 = 9.5 + 2.2 * Math.sin(x * 0.45 + 1) + 1.0 * Math.sin(x * 1.3);
      if (y > h1 && (x < 8 || x > 21)) c = x < 8 ? hill2 : hill;
    } else {
      c = sea[Math.min(2, Math.floor((y - 12) / 2))]!;
      const dx = Math.abs(x - 14);
      if ((y - 12) % 2 === 0 && dx < 5 - (y - 12) * 0.6) c = sunR;
    }
    px[y * W + x] = c;
  }
  return buildLevel(W, H, px);
}

function planet() {
  const W = 40, H = 40, px = new Uint32Array(W * H);
  const space = hex('#0f1026'), star = hex('#ffffff'), star2 = hex('#8fa3ff');
  const p = ['#3f2b7a', '#5b3fa8', '#7d5ed6', '#a98bf2'].map(hex);
  const band = hex('#ff9fb6'), ring = hex('#ffd38a'), ringD = hex('#c98f4a');
  let s = 7;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = space;
    const r = rand();
    if (r < 0.025) c = star; else if (r < 0.04) c = star2;
    const dx = x - 19.5, dy = y - 19.5, d = Math.sqrt(dx * dx + dy * dy);
    // ring behind
    const rx = dx * Math.cos(-0.35) - dy * Math.sin(-0.35), ry = dx * Math.sin(-0.35) + dy * Math.cos(-0.35);
    const rd = Math.sqrt(rx * rx + (ry * 3.2) * (ry * 3.2));
    const onRing = rd > 14 && rd < 18.5;
    if (onRing && ry < 0) c = rd < 16 ? ringD : ring;
    if (d < 11.5) {
      const l = (-dx - dy) / 16 + 0.5 - d / 30;
      c = p[Math.max(0, Math.min(3, Math.floor((l + 0.15) * 4)))]!;
      if (Math.abs(dy - 2 - dx * 0.25) < 1.2) c = band;
    }
    if (onRing && ry >= 0) c = rd < 16 ? ringD : ring;
    px[y * W + x] = c;
  }
  return buildLevel(W, H, px);
}

export function sampleLevels(): { name: string; level: Level }[] {

  return [
    { name: 'Little heart', level: heart() },
    { name: 'Cactus', level: cactus() },
    { name: 'Sunset', level: sunset() },
    { name: 'Ringed planet', level: planet() },
  ];
}
