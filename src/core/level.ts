// Starting layout: every bead begins in a hole of a different color.
import { groupFill } from './placement.ts';
import type { Rand } from './placement.ts';
import type { Level, GameState, TrayLock } from './types.ts';
import { trayTuning } from './tray-tuning.ts';
import type { TrayTuning } from './tray-tuning.ts';

/** Starting layouts, in the order the menus list them. The first is the default. */
export const LAYOUTS = ['blobs', 'groups', 'patches', 'swap', 'clumpy', 'scattered'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const isLayout = (x: unknown): x is Layout => (LAYOUTS as readonly unknown[]).includes(x);
/** The seed every level is scrambled with, so a picture always starts the same way (developer mode can reshuffle). */
export const LEVEL_SEED = 1;

export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(w: number, h: number, G: number, rand: Rand) {
  const gw = Math.ceil(w / G) + 2, gh = Math.ceil(h / G) + 2;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  return (x: number, y: number) => {
    const fx = x / G, fy = y / G, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };
}

/**
 * Tray size for N beads in C colors: the tray starts at 0.33 × N^0.6 slots rounded to a multiple of 4 (at least 8),
 * and every finished color adds the same step, 25% of the start (at least 2). Colors grow faster than √N on bigger
 * pictures (their color count barely changes), so the start does too. maxCap is the size once every color is done,
 * so no color is cut short. The numbers come from core/tray-tuning.ts (the developer menu can change them).
 */
export function trayPlan(N: number, C: number, t: Readonly<TrayTuning> = trayTuning()) {
  const round = Math.max(1, t.round);
  const base = Math.max(t.minStart, round * Math.round(t.coef * N ** t.exp / round), 1);
  const step = Math.max(t.minStep, Math.round(t.stepShare * base));
  return { base, step, maxCap: base + C * step };
}

/** The tray plan of a locked game (no cap: maxCap is just the size once every color is done). */
export const lockedPlan = (lock: TrayLock, C: number) =>
  ({ base: lock.start, step: lock.step, maxCap: lock.start + C * lock.step });

/**
 * Puts a saved game on the current tray plan, so a plan change reaches games already in progress: the tray is the
 * plan's start plus one step per finished color, and every color-finishing move in the history unlocks one step (so
 * undo and redo stay in balance; those records are changed in place). The tray may then hold more beads than it has
 * slots; beads can still leave it. With a `lock` (a balancing test game) its start and step are the plan instead.
 */
export function applyTrayPlan(level: Level, st: GameState, lock?: TrayLock): GameState {
  const { target } = level, n = level.palette.length / 3;
  const total = new Uint32Array(n + 1), correct = new Uint32Array(n + 1);
  for (let i = 0; i < target.length; i++) {
    const t = target[i]!;
    if (!t) continue;
    total[t]!++;
    if (st.beads[i] === t) correct[t]!++;
  }
  let N = 0, C = 0, done = 0;
  for (let c = 1; c <= n; c++) if (total[c]) { N += total[c]!; C++; if (correct[c] === total[c]) done++; }
  const plan = lock ? lockedPlan(lock, C) : trayPlan(N, C);
  for (const r of st.undo ?? []) if (r.unlock >= 0) r.unlock = plan.step;
  for (const r of st.redo ?? []) if (r.unlock >= 0) r.unlock = plan.step;
  return { ...st, capacity: plan.base + done * plan.step, step: plan.step, maxCap: plan.maxCap };
}

/**
 * The noise layouts: order the holes (by smooth noise for 'clumpy', randomly otherwise), then lay beads down
 * color by color in that order, in a shuffled color order.
 */
function orderedFill(level: Level, rand: Rand, cells: number[], counts: Uint32Array, clumpy: boolean) {
  const { w, h } = level, N = cells.length, n = counts.length - 1;
  // Order the holes: smooth noise makes beads of one color land in blobs.
  const keys = new Uint16Array(N);
  if (clumpy) {
    const G1 = Math.max(2, Math.round(Math.sqrt(N) / 5));
    const n1 = valueNoise(w, h, G1, rand), n2 = valueNoise(w, h, Math.max(1.5, G1 / 2.7), rand);
    for (let k = 0; k < N; k++) {
      const i = cells[k], x = i % w, y = (i / w) | 0;
      const v = 0.62 * n1(x, y) + 0.28 * n2(x, y) + 0.10 * rand();
      keys[k] = Math.min(65535, Math.max(0, Math.floor(v * 65535)));
    }
  } else {
    for (let k = 0; k < N; k++) keys[k] = Math.floor(rand() * 65535);
  }
  // counting sort by key
  const bucket = new Uint32Array(65537);
  for (let k = 0; k < N; k++) bucket[keys[k] + 1]++;
  for (let b = 1; b < bucket.length; b++) bucket[b] += bucket[b - 1];
  const sorted = new Int32Array(N);
  for (let k = 0; k < N; k++) sorted[bucket[keys[k]]++] = cells[k];

  // Lay beads down color by color in a shuffled color order.
  const order: number[] = [];
  for (let c = 1; c <= n; c++) if (counts[c]) order.push(c);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const beads = new Uint16Array(w * h);
  let p = 0;
  for (const c of order) for (let k = 0; k < counts[c]; k++) beads[sorted[p++]] = c;
  return beads;
}

/**
 * Scramble a level. Returns {beads: Uint16Array, tray: Uint32Array(n+1), capacity, step, maxCap}
 */
export function scramble(level: Level, seed: number, layout: Layout = LAYOUTS[0]): GameState {
  const { w, h, target } = level;
  const n = level.palette.length / 3;
  const rand = rng(seed);
  const cells: number[] = [];
  const counts = new Uint32Array(n + 1);
  for (let i = 0; i < target.length; i++) if (target[i]) { cells.push(i); counts[target[i]]++; }
  const N = cells.length;

  const mode = layout;
  const beads = mode === 'clumpy' || mode === 'scattered'
    ? orderedFill(level, rand, cells, counts, mode === 'clumpy') : groupFill(level, rand, mode);

  // Fix beads that landed in their own color: swap with a nearby compatible bead, else with any compatible one.
  // A partner for a bead of color c is a hole where neither the bead nor the hole is c, and there are exactly
  // N - 2 * counts[c] + own[c] of those, so the scan below runs only when one exists and always finds it.
  const own = new Uint32Array(n + 1), scan = new Uint32Array(n + 1);
  for (let k = 0; k < N; k++) if (beads[cells[k]] === target[cells[k]]) own[beads[cells[k]]]++;
  const swap = (a: number, b: number) => {
    own[beads[a]]--;
    if (beads[b] === target[b]) own[beads[b]]--;
    const tmp = beads[a]; beads[a] = beads[b]; beads[b] = tmp;
  };
  const R = Math.max(3, Math.round(Math.sqrt(N) / 4));
  for (let k = 0; k < N; k++) {
    const a = cells[k], c = beads[a];
    if (c !== target[a] || N - 2 * counts[c] + own[c] === 0) continue; // fine, or no partner exists
    const ax = a % w, ay = (a / w) | 0;
    for (let t = 0; t < 60; t++) {
      let b: number;

      if (t < 30) {
        const bx = ax + Math.round((rand() * 2 - 1) * R), by = ay + Math.round((rand() * 2 - 1) * R);
        if (bx < 0 || by < 0 || bx >= w || by >= h) continue;
        b = by * w + bx;
        if (!target[b]) continue;
      } else b = cells[Math.floor(rand() * N)];
      if (beads[b] !== target[a] && beads[a] !== target[b]) { swap(a, b); break; }
    }
    if (beads[a] !== c) continue;
    for (let q = scan[c]; ; q = q + 1 === N ? 0 : q + 1) {
      const b = cells[q];
      if (beads[b] !== c && target[b] !== c) { swap(a, b); scan[c] = q; break; }
    }
  }
  // If one color covers over half the picture, some of its beads can't start elsewhere: then exactly
  // 2 * counts[c] - N of them start in place, the fewest possible (the partner count above reached 0).
  const tray = new Uint32Array(n + 1);
  let C = 0;
  for (let c = 1; c <= n; c++) if (counts[c]) C++;
  const plan = trayPlan(N, C);
  return { beads, tray, capacity: plan.base, step: plan.step, maxCap: plan.maxCap };
}
