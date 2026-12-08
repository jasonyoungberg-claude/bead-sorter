// Group-based starting layouts: each group of same-color holes (or each patch of one) starts filled with one color.
import type { Level } from './types.ts';

/** Random numbers in [0, 1). */
export type Rand = () => number;
/** Hole units: unit u owns cells[start[u] .. start[u+1]) and wants color[u]; unit[i] is cell i's unit (-1: no hole). */
export interface HoleUnits { count: number; start: Uint32Array; cells: Int32Array; color: Uint16Array; unit: Int32Array }
/** The layouts groupFill makes (core/level.ts LAYOUTS has them all). */
export type GroupMode = 'blobs' | 'groups' | 'patches' | 'swap';
/** Blobs: chance that a growing blob passes over a neighbouring group (lower = rounder, bigger blobs). */
const SPILL_SKIP = 0.35;
const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1];

/**
 * Split the holes into units: connected groups of same-color holes (corners count, as in the game), each
 * optionally cut into patches of about `patch` holes grown from random seeds. Returns {count, start, cells, color,
 * unit}: unit u owns cells[start[u] .. start[u+1]), listed in breadth-first order from its seed, color[u] is its
 * target color and unit[i] the unit of cell i (-1 where there is no hole).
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
  return { count: un, start, cells, color, unit };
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
 * mode: 'groups' (whole groups), 'patches' (groups cut into patches), 'swap' (every group of a color prefers
 * the same other color, so the picture shows up with its colors swapped) or 'blobs' (whole groups, but a group
 * that needs several colors gets them as compact blobs instead of rings around its seed, and a small group's color
 * spills into the groups next to it until the blob is about `blobSize(N)` beads).
 */
export function groupFill(level: Level, rand: Rand, mode: GroupMode = 'groups') {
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
  const blobs = mode === 'blobs', S0 = blobSize(remaining);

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

  // Blobs only: units already filled (by spilling), a cell queue, and per-unit marks for one spill (u + 1).
  const done = new Uint8Array(blobs ? units.count : 0), queue = new Int32Array(blobs ? units.cells.length : 0);
  const seen = new Int32Array(blobs ? units.count : 0);
  const { cells, start, unit } = units;
  const put = (c: number, t: number, m: number) => {
    supply[c] -= m; holes[t] -= m; remaining -= m; total -= m; add(c, -m);
  };

  /**
   * Blobs: m beads of color c into unit u's free holes, as compact pieces grown from random free holes on the edge
   * of what is still free, so the rest stays in one piece too (filling in the unit's own breadth-first order
   * instead would lay the colors down in rings around its seed).
   */
  function carve(u: number, c: number, m: number, p: number) {
    const end = start[u + 1];
    let got = 0, qh = 0, qt = 0;
    while (got < m) {
      if (qh === qt) { // (re)seed at a random free hole, preferably on the edge of the free area
        while (beads[cells[p]]) p++;
        let s = cells[p];
        for (let tries = 0; tries < 16; tries++) {
          let r = p + Math.floor(rand() * (end - p));
          while (beads[cells[r]]) r = r + 1 === end ? p : r + 1;
          s = cells[r];
          if (onEdge(u, s)) break;
        }
        beads[s] = c; queue[qt++] = s; got++;
        continue;
      }
      const i = queue[qh++], x = i % w, y = (i - x) / w;
      for (let d = 0; d < 8 && got < m; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (unit[j] === u && !beads[j]) { beads[j] = c; queue[qt++] = j; got++; }
      }
    }
    return p;
  }

  /** Does hole i of unit u touch anything but a free hole of u (the board's edge, a gap, another unit, a bead)? */
  function onEdge(u: number, i: number) {
    const x = i % w, y = (i - x) / w;
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return true;
      const j = ny * w + nx;
      if (unit[j] !== u || beads[j]) return true;
    }
    return false;
  }

  /** Can s beads of color c go into holes of color t and still leave every other color enough other holes? */
  function canPour(c: number, t: number, s: number) {
    if (peak <= remaining - s || (peak = peakNow()) <= remaining - s) return true;
    for (let x = 1; x <= n; x++) if (x !== c && x !== t && supply[x] + holes[x] > remaining - s) return false;
    return true;
  }

  /** Blobs: after unit u was filled with color c alone, keep pouring c into whole neighbouring units. */
  function spill(u: number, c: number) {
    const target = Math.round(S0 * (0.5 + rand()));
    let size = start[u + 1] - start[u];
    if (size >= target) return;
    let qh = 0, qt = 0;
    for (let q = start[u]; q < start[u + 1]; q++) queue[qt++] = cells[q];
    seen[u] = u + 1;
    while (qh < qt && size < target && supply[c]) {
      const i = queue[qh++], x = i % w, y = (i - x) / w, d0 = Math.floor(rand() * 8);
      for (let e = 0; e < 8; e++) {
        const d = (d0 + e) & 7, nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = unit[ny * w + nx];
        if (v < 0 || seen[v] === u + 1) continue;
        seen[v] = u + 1;
        const t = units.color[v], s = start[v + 1] - start[v];
        if (done[v] || t === c || s > supply[c] || size + s > target * 1.5 || rand() < SPILL_SKIP) continue;
        if (!canPour(c, t, s)) continue;
        for (let q = start[v]; q < start[v + 1]; q++) { beads[cells[q]] = c; queue[qt++] = cells[q]; }
        done[v] = 1; size += s; put(c, t, s);
        if (size >= target || !supply[c]) return;
      }
    }
  }

  const ord = unitOrder(units, rand);
  for (let k = 0; k < units.count; k++) {
    const u = ord[k], t = units.color[u];
    let p = start[u];
    const end = start[u + 1];
    if (!blobs) {
      while (p < end) {
        const c = pick(t, end - p), m = Math.min(cap, supply[c]);
        for (let e = p + m; p < e; p++) beads[cells[p]] = c;
        put(c, t, m);
      }
      continue;
    }
    if (done[u]) continue;
    done[u] = 1;
    for (let left = end - p; left > 0;) {
      const c = pick(t, left), m = Math.min(cap, supply[c]);
      if (m === left) { for (; p < end; p++) if (!beads[cells[p]]) beads[cells[p]] = c; }
      else p = carve(u, c, m, p);
      put(c, t, m);
      if (m === end - start[u] && c !== t) spill(u, c);
      left -= m;
    }
  }
  return beads;
}

/** Blobs: about how many beads a blob grows to when small groups merge (a little under √N, at least 8). */
export const blobSize = (N: number) => Math.max(8, Math.round(Math.sqrt(N) * 0.8));
