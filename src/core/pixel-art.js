// Pure pixel-art analysis: upscale detection and level building from raw pixels.
// No DOM access, so everything here runs (and is tested) in Node.
// Pixels are Uint32 values in ABGR order (little-endian view of canvas RGBA bytes).

export const MAX_COLORS = 65535;

const gcd = (a, b) => { while (b) { const t = a % b; a = b; b = t; } return a; };

function makeSame(tol) {
  if (tol === 0) {
    return (a, b) => a === b || ((a >>> 24) < 128 && (b >>> 24) < 128);
  }
  return (a, b) => {
    if (a === b) return true;
    const ta = (a >>> 24) < 128, tb = (b >>> 24) < 128;
    if (ta || tb) return ta && tb;
    return Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) +
      Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) <= tol;
  };
}

/** Find every position along one axis where some row/column changes color. */
function axisBoundaries(w, h, px, same, horizontal) {
  const len = horizontal ? w : h;
  const mark = new Uint8Array(len);
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 1; x < w; x++) if (!mark[x] && !same(px[row + x - 1], px[row + x])) mark[x] = 1;
    }
  } else {
    for (let y = 1; y < h; y++) {
      const a = (y - 1) * w, b = y * w;
      for (let x = 0; x < w; x++) if (!same(px[a + x], px[b + x])) { mark[y] = 1; break; }
    }
  }
  const pos = [];
  for (let i = 1; i < len; i++) if (mark[i]) pos.push(i);
  return pos;
}

/** Best scale for one axis. strong=true only with real evidence (2+ distinct boundaries). */
function axisScale(pos, len) {
  if (pos.length === 0) return { s: 0, o: 0, strong: false, pos };
  let gEdge = len;
  for (const p of pos) gEdge = gcd(gEdge, p);
  if (gEdge >= 2) return { s: gEdge, o: 0, strong: pos.length >= 2, pos };
  let gOff = 0;
  for (const p of pos) gOff = gcd(gOff, p - pos[0]);
  if (gOff >= 2) return { s: gOff, o: pos[0] % gOff, strong: pos.length >= 2, pos };
  return { s: 1, o: 0, strong: pos.length >= 2, pos };
}

function fits(axis, s) {
  // Does this axis's evidence agree with scale s (some offset)?
  if (axis.pos.length === 0) return { ok: true, o: 0 };
  const o = axis.pos[0] % s;
  for (const p of axis.pos) if (p % s !== o) return { ok: false };
  return { ok: true, o };
}

/**
 * Detect integer upscaling. Returns {sx, ox, sy, oy}. Returns scale 1 unless every
 * color edge in the image lands on a block grid — real pixel art is never downscaled.
 */
export function detectScale(w, h, px, tol = 0) {
  const same = makeSame(tol);
  const ax = axisScale(axisBoundaries(w, h, px, same, true), w);
  const ay = axisScale(axisBoundaries(w, h, px, same, false), h);
  const none = { sx: 1, ox: 0, sy: 1, oy: 0 };
  let sx = 1, ox = 0, sy = 1, oy = 0;
  if (ax.strong && ay.strong) {
    if (ax.s < 2 || ay.s < 2) return none; // one axis is clearly 1:1 → treat as real pixel art
    sx = ax.s; ox = ax.o; sy = ay.s; oy = ay.o;
  } else if (ax.strong && ax.s >= 2) {
    const f = fits(ay, ax.s); if (!f.ok) return none;
    sx = ax.s; ox = ax.o; sy = ax.s; oy = f.o;
  } else if (ay.strong && ay.s >= 2) {
    const f = fits(ax, ay.s); if (!f.ok) return none;
    sy = ay.s; oy = ay.o; sx = ay.s; ox = f.o;
  } else return none;
  // Very lopsided ratios are suspicious; real upscales are nearly always square.
  if (Math.max(sx, sy) / Math.min(sx, sy) > 4) return none;
  return { sx, ox, sy, oy };
}

function cellCenters(len, s, o) {
  const c = [];
  let start = 0;
  if (o > 0) { c.push(Math.floor((o - 1) / 2)); start = o; }
  for (let a = start; a < len; a += s) { const e = Math.min(len, a + s); c.push(Math.floor((a + e - 1) / 2)); }
  return c;
}

function countColorsUpTo(px, limit) {
  const set = new Set();
  for (let i = 0; i < px.length; i++) {
    const p = px[i];
    if ((p >>> 24) < 128) continue;
    set.add(p & 0xffffff);
    if (set.size > limit) break;
  }
  return set.size;
}

function hueKey(rgb) {
  const r = (rgb & 255) / 255, g = ((rgb >>> 8) & 255) / 255, b = ((rgb >>> 16) & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15 || d < 0.06) return l; // grays first, dark → light
  let hh;
  if (max === r) hh = ((g - b) / d + 6) % 6; else if (max === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4;
  return 1 + Math.floor(hh * 4) + l * 0.999; // 24 hue buckets, then lightness
}

/** Build level data from a 2D grid of ABGR pixels. */
export function buildLevel(W, H, cells, mergeTol = 0) {
  const map = new Map();
  let colors = [];
  let target = new Uint16Array(W * H);
  for (let i = 0; i < cells.length; i++) {
    const p = cells[i];
    if ((p >>> 24) < 128) continue;
    const rgb = p & 0xffffff;
    let idx = map.get(rgb);
    if (idx === undefined) {
      if (colors.length >= MAX_COLORS) throw new Error(`Too many colors (over ${MAX_COLORS}). This doesn't look like pixel art.`);
      idx = colors.length; map.set(rgb, idx); colors.push(rgb);
    }
    target[i] = idx + 1;
  }
  if (!colors.length) throw new Error('The image is fully transparent');
  let remap = null;
  if (mergeTol > 0) {
    // Greedy cluster of near-identical colors (only for noisy upscaled images)
    const counts = new Uint32Array(colors.length);
    for (let i = 0; i < target.length; i++) if (target[i]) counts[target[i] - 1]++;
    const order = colors.map((_, i) => i).sort((a, b) => counts[b] - counts[a]);
    const reps = []; remap = new Int32Array(colors.length);
    const same = makeSame(mergeTol);
    for (const ci of order) {
      const c = colors[ci] | 0xff000000;
      let found = -1;
      for (let r = 0; r < reps.length && r < 4096; r++) if (same(reps[r] | 0xff000000, c)) { found = r; break; }
      if (found < 0) { found = reps.length; reps.push(colors[ci]); }
      remap[ci] = found;
    }
    for (let i = 0; i < target.length; i++) if (target[i]) target[i] = remap[target[i] - 1] + 1;
    colors = reps;
  }
  // Order the palette by hue so the tray reads like a rainbow
  const order = colors.map((c, i) => [hueKey(c), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const rank = new Uint16Array(colors.length);
  order.forEach((ci, r) => { rank[ci] = r + 1; });
  for (let i = 0; i < target.length; i++) if (target[i]) target[i] = rank[target[i] - 1];
  const palette = new Uint8Array(colors.length * 3);
  order.forEach((ci, r) => {
    const c = colors[ci];
    palette[r * 3] = c & 255; palette[r * 3 + 1] = (c >>> 8) & 255; palette[r * 3 + 2] = (c >>> 16) & 255;
  });
  return { w: W, h: H, palette, target };
}

function sampleGrid(w, h, px, sc) {
  const xs = cellCenters(w, sc.sx, sc.ox), ys = cellCenters(h, sc.sy, sc.oy);
  const W = xs.length, H = ys.length, out = new Uint32Array(W * H);
  for (let j = 0; j < H; j++) {
    const row = ys[j] * w;
    for (let i = 0; i < W; i++) out[j * W + i] = px[row + xs[i]];
  }
  return { W, H, out };
}

/** Convert raw RGBA to a level. Returns {level, scale:{sx,sy}, tolerant} */
export function imageToLevel(w, h, data) {
  const px = new Uint32Array(data.buffer, data.byteOffset, w * h);
  let sc = detectScale(w, h, px, 0);
  let tolerant = false;
  if (sc.sx === 1 && sc.sy === 1 && w * h > 64 && countColorsUpTo(px, 64) > 64) {
    // Maybe a JPEG or lightly blurred upscale: retry with a small color tolerance.
    const t = detectScale(w, h, px, 36);
    if (t.sx >= 2 && t.sy >= 2) { sc = t; tolerant = true; }
  }
  if (sc.sx === 1 && sc.sy === 1) {
    return { level: buildLevel(w, h, px.slice()), scale: sc, tolerant };
  }
  const g = sampleGrid(w, h, px, sc);
  return { level: buildLevel(g.W, g.H, g.out, tolerant ? 36 : 0), scale: sc, tolerant };
}
