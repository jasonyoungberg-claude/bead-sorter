// Memory distance: how easily two colors get mixed up when a player matches small beads from memory on a phone.
// Units: about 1 = half of players could tell them apart from memory at bead size; below 1 they often can't; 3+ is safe.
// Steps: color vision simulation → screen glare → CIELAB → per-axis noticeable difference at bead size (Szafir 2018)
// with saturation counting less than hue → ÷ memory penalty (Olkkonen et al. 2014) → shared color names count closer,
// different names farther (Heer & Stone 2012). closePairs() adds a shade-ramp term (Bauer, Jolicoeur & Cowan 1996).
import { nameDistribution, nameOverlap } from './color-names.ts';
import type { NameDist } from './color-names.ts';
import type { Triple } from './types.ts';

/** Color vision to simulate: typical, the three dichromacies, or none (monochrome). */
export type Vision = 'typical' | 'protan' | 'deutan' | 'tritan' | 'mono';
/** A color as a player sees it: CIELAB after glare, its chroma, and its name distribution once needed. */
export interface Seen { lab: number[]; C: number; names: NameDist | null }
/** Two palette colors (indices) at memory distance M. */
export interface ClosePair { i: number; j: number; M: number }

/** Model constants (starting points from the literature, to be tuned in play). */
export const MEMORY = {
  size: 0.5,      // bead size in degrees of visual angle (a 3 mm bead at 35 cm)
  flare: 0.015,   // room light reflected by the screen, as a fraction of white: dark colors merge
  memory: 1.6,    // matching from memory needs this much more difference than side by side
  chroma: 1.5,    // a saturation difference counts this much less than a hue difference (not next to gray)
  names: 1,       // strength of the color-name term: ×2^(names·(0.5 − overlap)), 0.71 … 1.41
  ramp: 0.8,      // a color between two close neighbors (middle of a shade ramp) counts this much closer to them
  rampNear: 3,    // how close those neighbors must be
};

// Machado, Oliveira & Fernandes (2009) dichromacy simulation, severity 1, in linear RGB.
const CVD: Partial<Record<Vision, number[]>> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const LIN = Float64Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Linear RGB (0..1) of an sRGB color (0..255) as seen with the given color vision. */
export function simulateLinear(r: number, g: number, b: number, vision: Vision = 'typical'): Triple {
  let R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
  if (vision === 'mono') { R = G = B = 0.2126 * R + 0.7152 * G + 0.0722 * B; }
  else if (CVD[vision]) { const m = CVD[vision]!; [R, G, B] = [m[0] * R + m[1] * G + m[2] * B, m[3] * R + m[4] * G + m[5] * B, m[6] * R + m[7] * G + m[8] * B]; }
  return [clamp01(R), clamp01(G), clamp01(B)];
}

/** CIELAB difference half of viewers notice on a round mark of `size` degrees (Szafir 2018, points, p = 50%). */
export function noticeable(size = MEMORY.size) {
  const d = Math.max(0.2, size);
  return { L: 0.5 / (0.0937 - 0.0085 / d), a: 0.5 / (0.0775 - 0.0121 / d), b: 0.5 / (0.0611 - 0.0096 / d) };
}
const ND = noticeable();

/** A color as a player sees it on a phone: {lab, C, names} (names is filled in on first use). */
export function seen(r: number, g: number, b: number, vision: Vision = 'typical'): Seen {
  const f = MEMORY.flare, [R, G, B] = simulateLinear(r, g, b, vision).map((v) => (v + f) / (1 + f));
  const t = (v: number) => (v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
  const fx = t((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), fy = t(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const fz = t((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  const lab = [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  return { lab, C: Math.hypot(lab[1], lab[2]), names: null };
}

/** Memory distance before the color-name term. */
function baseDistance(p: Seen, q: Seen) {
  return base(p.lab[0], p.lab[1], p.lab[2], p.C, q.lab[0], q.lab[1], q.lab[2], q.C);
}
function base(L1: number, a1: number, b1: number, C1: number, L2: number, a2: number, b2: number, C2: number) {
  const dL = (L1 - L2) / ND.L;
  let da = a1 - a2, db = b1 - b2;
  const ma = (a1 + a2) / 2, mb = (b1 + b2) / 2, mc = Math.sqrt(ma * ma + mb * mb);
  if (mc > 1) { // shrink the saturation part (along the mean hue), less so when one color is near gray
    const k = 1 + (MEMORY.chroma - 1) * Math.min(1, Math.min(C1, C2) / 20), ux = ma / mc, uy = mb / mc;
    const along = (da * ux + db * uy) / k, across = -da * uy + db * ux;
    da = along * ux - across * uy; db = along * uy + across * ux;
  }
  da /= ND.a; db /= ND.b;
  return Math.sqrt(dL * dL + da * da + db * db) / MEMORY.memory;
}

/** Factor for the color-name term: shared names count closer (down to 0.71), different names farther (up to 1.41). */
function nameFactor(p: Seen, q: Seen) {
  if (!MEMORY.names) return 1;
  p.names ||= nameDistribution(p.lab); q.names ||= nameDistribution(q.lab);
  const s = nameOverlap(p.names, q.names);
  return s === null ? 1 : 2 ** (MEMORY.names * (0.5 - s));
}

/** Memory distance between two seen() colors. */
export function memoryDistance(p: Seen, q: Seen) { return baseDistance(p, q) * nameFactor(p, q); }

/** Memory distance between two sRGB colors ([r, g, b], 0..255). */
export const memoryDistanceRGB = (a: ArrayLike<number>, b: ArrayLike<number>, vision: Vision = 'typical') =>
  memoryDistance(seen(a[0], a[1], a[2], vision), seen(b[0], b[1], b[2], vision));

/** Chance of a mix-up at memory distance M: e^(−M²/2) (1 at 0, 0.61 at 1, 0.01 at 3). */
export const confusion = (M: number) => Math.exp(-M * M / 2);

const RAMP_NEIGHBORS = 8; // closest neighbors checked for the shade-ramp term
const RINGS = 4;          // grid rings searched around a color before checking the rest one by one

/**
 * Pairs of seen() colors closer than `limit`, with the shade-ramp term applied: [{i, j, M}], i < j.
 * Each color keeps only its `perColor` nearest neighbors (a pair stays if either color keeps it): in a dense palette
 * where hundreds of colors are close to each other, the far ones add work but change nothing for symbols.
 */
export function closePairs(colors: Seen[], limit: number, perColor = 32): ClosePair[] {
  const n = colors.length, raw = Math.max(limit / MEMORY.ramp, MEMORY.rampNear);
  const minFactor = 2 ** (-0.5 * MEMORY.names) * MEMORY.ramp; // nothing brings two colors closer than this
  // Per color: its nearest neighbors (nb), their distances (nd), how many, and the farthest kept slot.
  const K = Math.max(perColor, RAMP_NEIGHBORS), nb = new Int32Array(n * K), nd = new Float64Array(n * K);
  const cnt = new Int32Array(n), far = new Int32Array(n);
  const keep = (i: number, j: number, M: number) => {
    const o = i * K;
    if (cnt[i] < K) {
      const k = cnt[i]++;
      nb[o + k] = j; nd[o + k] = M;
      if (M > nd[o + far[i]]) far[i] = k;
      return;
    }
    nb[o + far[i]] = j; nd[o + far[i]] = M;
    let f = 0;
    for (let k = 1; k < K; k++) if (nd[o + k] > nd[o + f]) f = k;
    far[i] = f;
  };
  // A grid over a space where plain distance ÷ memory never exceeds the base distance (saturation shrinks Δab by at
  // most `chroma`, and each axis is divided by its noticeable difference), so each color searches outward cell by
  // cell and stops once nothing closer can be left.
  const sab = MEMORY.chroma * Math.max(ND.a, ND.b), reach = raw * MEMORY.memory / minFactor;
  const fl = new Float64Array(n * 4), pos = new Float64Array(n * 3), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const c = colors[i];
    fl.set([c.lab[0], c.lab[1], c.lab[2], c.C], i * 4);
    pos.set([c.lab[0] / ND.L, c.lab[1] / sab, c.lab[2] / sab], i * 3);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i * 3 + k]); hi[k] = Math.max(hi[k], pos[i * 3 + k]); }
  }
  // Cells of about K/8 colors (so a color usually finds its nearest within a ring or two), at most reach/4.
  const vol = hi.reduce((v, x, k) => v * Math.max(x - lo[k], reach / 256), 1);
  const h = Math.min(reach / 4, Math.max(reach / 256, Math.cbrt(vol * K / 8 / Math.max(1, n))));
  const cell = new Int32Array(n * 3), grid = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (x + 1024) * 4194304 + (y + 1024) * 2048 + (z + 1024);
  for (let i = 0; i < n; i++) {
    const x = Math.floor(pos[i * 3] / h), y = Math.floor(pos[i * 3 + 1] / h), z = Math.floor(pos[i * 3 + 2] / h);
    cell.set([x, y, z], i * 3);
    const k = key(x, y, z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  }
  for (let i = 0; i < n; i++) {
    const o = i * 4, L1 = fl[o], a1 = fl[o + 1], b1 = fl[o + 2], C1 = fl[o + 3];
    const cx = cell[i * 3], cy = cell[i * 3 + 1], cz = cell[i * 3 + 2];
    for (let r = 0; ; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const list = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (!list) continue;
        for (const j of list) {
          if (j === i) continue;
          const q = j * 4, d = base(L1, a1, b1, C1, fl[q], fl[q + 1], fl[q + 2], fl[q + 3]) * minFactor;
          if (d >= raw || (cnt[i] === K && d >= nd[i * K + far[i]])) continue;
          const M = d / minFactor * nameFactor(colors[i], colors[j]);
          if (M < raw && (cnt[i] < K || M < nd[i * K + far[i]])) keep(i, j, M);
        }
      }
      // Everything not searched yet is at least r·h away in the grid space.
      const left = r * h / MEMORY.memory * minFactor;
      if (left >= raw || (cnt[i] === K && left >= nd[i * K + far[i]])) break;
      if (r === RINGS) { // a color far from the crowd: check the rest one by one rather than ring after empty ring
        for (let j = 0; j < n; j++) {
          if (Math.max(Math.abs(cell[j * 3] - cx), Math.abs(cell[j * 3 + 1] - cy), Math.abs(cell[j * 3 + 2] - cz)) <= RINGS) continue;
          const q = j * 4, d = base(L1, a1, b1, C1, fl[q], fl[q + 1], fl[q + 2], fl[q + 3]) * minFactor;
          if (d >= raw || (cnt[i] === K && d >= nd[i * K + far[i]])) continue;
          const M = d / minFactor * nameFactor(colors[i], colors[j]);
          if (M < raw && (cnt[i] < K || M < nd[i * K + far[i]])) keep(i, j, M);
        }
        break;
      }
    }
  }
  const pairs = new Map<number, number>(); // i * n + j (i < j) → M
  for (let i = 0; i < n; i++) for (let k = 0; k < cnt[i]; k++) {
    const j = nb[i * K + k];
    pairs.set(Math.min(i, j) * n + Math.max(i, j), nd[i * K + k]);
  }
  // Shade ramps: a color with close neighbors on opposite sides of it is hard to search for among them.
  const sc = (c: Seen) => [c.lab[0] / ND.L, c.lab[1] / ND.a, c.lab[2] / ND.b], ramp = new Set<number>();
  for (let i = 0; i < n; i++) {
    const near: number[] = [];
    for (let k = 0; k < cnt[i]; k++) if (nd[i * K + k] < MEMORY.rampNear) near.push(k);
    if (near.length < 2) continue;
    near.sort((a, b) => nd[i * K + a] - nd[i * K + b]);
    const js = near.slice(0, RAMP_NEIGHBORS).map((k) => nb[i * K + k]);
    const ci = sc(colors[i]), v = js.map((j) => sc(colors[j]).map((x, k) => x - ci[k]));
    for (let a = 0; a < v.length; a++) for (let b = a + 1; b < v.length; b++) {
      const dot = v[a][0] * v[b][0] + v[a][1] * v[b][1] + v[a][2] * v[b][2];
      if (dot <= -0.5 * Math.hypot(...v[a]) * Math.hypot(...v[b])) for (const j of [js[a], js[b]]) ramp.add(Math.min(i, j) * n + Math.max(i, j));
    }
  }
  const out: ClosePair[] = [];
  for (const [key, m] of pairs) {

    const M = ramp.has(key) ? m * MEMORY.ramp : m;
    if (M < limit) out.push({ i: Math.floor(key / n), j: key % n, M });
  }
  return out;
}
