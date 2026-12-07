// Color names (XKCD survey, Heer & Stone 2012): which names people give a color, and how likely two colors share one.
import { TERMS, K, PRESENT, TOP } from './color-names-data.ts';

const NL = 21, NA = 38, NB = 42, A0 = -85, B0 = -110;
let rank: Int32Array | null = null, top: Uint8Array | null = null; // grid slot → row in `top` (or -1), and the names

/** Name distribution: name indices (ascending) and their probabilities. */
export interface NameDist { t: number[]; p: number[] }
/** A CIELAB color as [L, a, b]. */
export type Lab = ArrayLike<number>;

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function init() {
  const bits = bytes(PRESENT);
  top = bytes(TOP);
  rank = new Int32Array(NL * NA * NB).fill(-1);
  for (let s = 0, r = 0; s < rank.length; s++) if (bits[s >> 3] & (1 << (s & 7))) rank[s] = r++;
}
const slot = (l: number, a: number, b: number) => (l < 0 || a < 0 || b < 0 || l >= NL || a >= NA || b >= NB ? -1 : (l * NA + a) * NB + b);

/**
 * Name distribution of a CIELAB color: {t: name indices (ascending), p: probabilities}. Blends the 8 grid bins
 * around the color; colors outside the data (rare, very saturated) use the nearest bin within 2 steps, else empty.
 */
export function nameDistribution(lab: Lab): NameDist {
  if (!rank) init();
  const g = [lab[0] / 5, (lab[1] - A0) / 5, (lab[2] - B0) / 5], lo = g.map(Math.floor), fr = g.map((v, i) => v - lo[i]);
  const acc = new Map<number, number>();
  let ws = 0;
  const add = (r: number, w: number) => {
    for (let k = 0; k < K; k++) {
      const p = top![(r * K + k) * 2 + 1];
      if (p) { const t = top![(r * K + k) * 2]; acc.set(t, (acc.get(t) || 0) + w * p / 255); }

    }
  };
  for (let dl = 0; dl < 2; dl++) for (let da = 0; da < 2; da++) for (let db = 0; db < 2; db++) {
    const w = (dl ? fr[0] : 1 - fr[0]) * (da ? fr[1] : 1 - fr[1]) * (db ? fr[2] : 1 - fr[2]);
    const s = slot(lo[0] + dl, lo[1] + da, lo[2] + db);
    if (w <= 0 || s < 0 || rank![s] < 0) continue;
    add(rank![s], w); ws += w;
  }
  if (!ws) {
    const c = g.map(Math.round);
    let best = -1, bd = Infinity;
    for (let dl = -2; dl <= 2; dl++) for (let da = -2; da <= 2; da++) for (let db = -2; db <= 2; db++) {
      const s = slot(c[0] + dl, c[1] + da, c[2] + db), d = dl * dl + da * da + db * db;
      if (s >= 0 && rank![s] >= 0 && d < bd) { bd = d; best = rank![s]; }
    }
    if (best >= 0) { add(best, 1); ws = 1; }
  }
  const t = [...acc.keys()].sort((a, b) => a - b);
  return { t, p: t.map((k) => acc.get(k)! / ws) };
}

/** Chance-like overlap of two name distributions (Bhattacharyya coefficient): 1 = named alike, 0 = never; null if unknown. */
export function nameOverlap(x: NameDist, y: NameDist) {
  if (!x.t.length || !y.t.length) return null;
  let s = 0;
  for (let i = 0, j = 0; i < x.t.length && j < y.t.length;) {
    if (x.t[i] === y.t[j]) s += Math.sqrt(x.p[i++] * y.p[j++]);
    else if (x.t[i] < y.t[j]) i++; else j++;
  }
  return Math.min(1, s);
}

/** The most likely name of a CIELAB color ('' outside the data). */
export function topName(lab: Lab) {

  const d = nameDistribution(lab);
  let b = -1;
  for (let i = 0; i < d.t.length; i++) if (b < 0 || d.p[i] > d.p[b]) b = i;
  return b < 0 ? '' : TERMS[d.t[b]];
}
