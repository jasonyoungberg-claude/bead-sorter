// Group-based starting layouts: each group of same-color holes (or each patch of one) starts filled with one color.
import type { Level } from './types.ts';

/** Random numbers in [0, 1). */
export type Rand = () => number;
/** Hole units: unit u owns cells[start[u] .. start[u+1]) and wants color[u]. */
export interface HoleUnits { count: number; start: Uint32Array; cells: Int32Array; color: Uint16Array }
const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1];

/**
 * Split the holes into units: connected groups of same-color holes (corners count, as in the game), each
 * optionally cut into patches of about `patch` holes grown from random seeds. Returns {count, start, cells, color}:
 * unit u owns cells[start[u] .. start[u+1]), listed in breadth-first order from its seed, and color[u] is its
 * target color.
 */
export function holeUnits(level: Level, rand: Rand, patch = Infinity): HoleUnits {
  const { w, h, target } = level, WH = w * h;
  const comp = new Int32Array(WH).fill(-1);
  const queue = new Int32Array(WH);
  // 1) Connected groups, listed group by group in `queue` (gStart marks where each begins).
  const gStart: number[] = [];
  let qn = 0;
  for (let s = 0; s < WH; s++) {
    if (!target[s] || comp[s] >= 0) continue;
    const g = gStart.length, c = target[s];
    gStart.push(qn);
    comp[s] = g; queue[qn++] = s;
    for (let q = gStart[g]; q < qn; q++) {
      const i = queue[q], x = i % w, y = (i - x) / w;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (target[j] === c && comp[j] < 0) { comp[j] = g; queue[qn++] = j; }
      }
    }
  }
  gStart.push(qn);
  const N = qn, G = gStart.length - 1;

  // 2) Grow each unit from random seeds inside its group (one seed per group unless it is cut into patches).
  const unit = new Int32Array(WH).fill(-1);
  const order = new Int32Array(N);
  let un = 0, on = 0;
  for (let g = 0; g < G; g++) {
    const a = gStart[g], size = gStart[g + 1] - a;
    const seeds = Math.max(1, Math.round(size / patch));
    const head = on;
    for (let k = 0; k < seeds; k++) {
      // pick distinct random members: partial Fisher-Yates over the group's slice of `queue`
      const r = a + k + Math.floor(rand() * (size - k));
      const t = queue[a + k]; queue[a + k] = queue[r]; queue[r] = t;
      const s = queue[a + k];
      unit[s] = un++; order[on++] = s;
    }
    for (let q = head; q < on; q++) {
      const i = order[q], x = i % w, y = (i - x) / w, u = unit[i];
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (comp[j] === g && unit[j] < 0) { unit[j] = u; order[on++] = j; }
      }
    }
  }
  // 3) Stable counting sort of the claim order by unit, so each unit's cells are contiguous and in BFS order.
  const start = new Uint32Array(un + 1);
  for (let q = 0; q < N; q++) start[unit[order[q]] + 1]++;
  for (let u = 0; u < un; u++) start[u + 1] += start[u];
  const fill = start.slice(0, un), cells = new Int32Array(N), color = new Uint16Array(un);
  for (let q = 0; q < N; q++) { const i = order[q], u = unit[i]; cells[fill[u]++] = i; color[u] = target[i]; }
  return { count: un, start, cells, color };
}

/**
 * Units in a random order where bigger ones tend to come first (they need the most beads of one color, and
 * filling the biggest group early keeps a dominant color from being left with nowhere to go).
 */
function unitOrder(units: HoleUnits, rand: Rand) {
  const { count, start } = units;
  const keys = new Float64Array(count);
  for (let u = 0; u < count; u++) {
    // Weighted random order (exponential race): smaller key = earlier, rate proportional to size.
    const v = -Math.log(1 - rand()) / (start[u + 1] - start[u]);
    keys[u] = Math.floor(Math.min(v, 31.99) * 2 ** 25) * 2 ** 22 + u; // key in high bits, unit index in low 22
  }
  keys.sort();
  const out = new Uint32Array(count);
  for (let k = 0; k < count; k++) out[k] = keys[k] % 2 ** 22;
  return out;
}

/**
 * A derangement of the colors that pairs colors of similar counts, so one color's holes can mostly be filled
 * by the other's beads: map[c] is the bead color for holes of color c.
 */
function colorSwap(counts: Float64Array, rand: Rand) {
  const used: number[] = [];
  for (let c = 1; c < counts.length; c++) if (counts[c]) used.push(c);
  const key = new Map(used.map((c) => [c, -counts[c] * (0.8 + 0.4 * rand())]));
  used.sort((a, b) => key.get(a)! - key.get(b)!);
  const map = new Uint16Array(counts.length);
  // Neighbours in count order, cycled in short runs so it doesn't become one long chain.
  for (let a = 0; a < used.length;) {
    let len = Math.min(used.length - a, 2 + Math.floor(rand() * 3));
    if (used.length - a - len === 1) len++; // never leave a single color to map onto itself
    for (let k = 0; k < len; k++) map[used[a + k]] = used[a + (k + 1) % len];
    a += len;
  }
  return map;
}

/**
 * Fill each unit with one bead color while that color lasts, then the next. Never puts a bead in a hole of its
 * own color unless nothing else is left (scramble() fixes those afterwards).
 * mode: 'groups' (whole groups), 'patches' (groups cut into patches) or 'swap' (every group of a color prefers
 * the same other color, so the picture shows up with its colors swapped).
 */
export function groupFill(level: Level, rand: Rand, mode: 'groups' | 'patches' | 'swap' = 'groups') {
  const { w, h, target } = level;
  const n = level.palette.length / 3;
  const supply = new Float64Array(n + 1), holes = new Float64Array(n + 1);
  for (let i = 0; i < target.length; i++) if (target[i]) supply[target[i]]++;
  holes.set(supply);
  let remaining = 0;
  for (let c = 1; c <= n; c++) remaining += holes[c];
  const patch = mode === 'patches' ? Math.max(12, Math.round(Math.sqrt(remaining))) : Infinity;
  const units = holeUnits(level, rand, patch);
  const prefer = mode === 'swap' ? colorSwap(supply, rand) : null;

  // Remaining beads per color in a Fenwick tree, so a weighted pick costs O(log n) even with many colors.
  const tree = new Float64Array(n + 1);
  const add = (c: number, d: number) => { for (; c <= n; c += c & -c) tree[c] += d; };
  const below = (c: number) => { let s = 0; for (; c > 0; c -= c & -c) s += tree[c]; return s; }; // supply of colors 1..c
  let top = 1;
  while (top * 2 <= n) top *= 2;
  const find = (r: number) => { // the color holding bead number r (0-based) in color order
    let c = 0;
    for (let b = top; b; b >>= 1) if (c + b <= n && tree[c + b] <= r) { c += b; r -= tree[c]; }
    return c + 1;
  };
  let total = 0;
  for (let c = 1; c <= n; c++) { add(c, supply[c]); total += supply[c]; }
  // Upper bound on max(supply[c] + holes[c]); both only shrink, so it stays an upper bound between recounts.
  const peakNow = () => { let m = 0; for (let c = 1; c <= n; c++) m = Math.max(m, supply[c] + holes[c]); return m; };
  let peak = peakNow();

  const beads = new Uint16Array(w * h);
  let cap = 0; // how many beads of the picked color to place (only less than the unit when forced)
  function pick(t: number, need: number) {

    // Feasibility: color c can only go into holes of other colors. If filling this unit with something else
    // would leave c fewer free holes than beads, that many beads of c have to go here (just those: two colors
    // can be short at once).
    cap = need;
    if (peak > remaining - need && (peak = peakNow()) > remaining - need) {
      let forced = 0, worst = 0;
      for (let c = 1; c <= n; c++) {
        const excess = supply[c] - (remaining - holes[c] - need);
        if (c !== t && excess > worst) { worst = excess; forced = c; }
      }
      if (forced) { cap = Math.min(worst, need); return forced; }
    }
    if (prefer && prefer[t] && supply[prefer[t]]) return prefer[t];
    // Weighted by how many beads are left (big colors go first), with a bonus for a color that fills the
    // whole unit: sample by supply, then accept a color that doesn't fill it with probability 0.3.
    const others = total - supply[t];
    if (!others) return t; // only this unit's own color is left
    const skip = below(t - 1);
    let c = t;
    for (let tries = 0; tries < 8; tries++) {
      let r = Math.floor(rand() * others);
      if (r >= skip) r += supply[t];
      c = find(r);
      if (supply[c] >= need || rand() < 0.3) break;
    }
    return c;
  }

  const ord = unitOrder(units, rand);
  for (let k = 0; k < units.count; k++) {
    const u = ord[k], t = units.color[u];
    let p = units.start[u];
    const end = units.start[u + 1];
    while (p < end) {
      const c = pick(t, end - p), m = Math.min(cap, supply[c]);
      for (let e = p + m; p < e; p++) beads[units.cells[p]] = c;
      supply[c] -= m; holes[t] -= m; remaining -= m; total -= m; add(c, -m);
    }
  }
  return beads;
}
