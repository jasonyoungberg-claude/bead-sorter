// Core rules. Board cells hold a bead color (0 = empty). Target colors come from the image.
// A bead in a hole of its own color is locked. Beads only move into empty holes of their color, or into the tray.
// Two developer rules (game.rules, set by ui/dev.ts, never saved) relax that: an endless tray, and drops into any hole.
import type { Level, GameState, MoveRecord, MoveResult, MoveEffect, Selection, BoardSel, TraySel } from './types.ts';
import { asCell, asColor } from './brand.ts';
import { reverseRoute, routeOf } from './types.ts';
import type { CellIndex, ColorIndex } from './brand.ts';

type Pred = (j: number) => boolean;

export class Game {
  declare w: number; declare h: number;
  /** Colors in the palette. */
  declare n: number;
  declare target: Uint16Array;
  declare beads: Uint16Array;
  declare tray: Uint32Array;
  declare capacity: number; declare step: number; declare maxCap: number;
  declare undoStack: MoveRecord[]; declare redoStack: MoveRecord[];
  declare moves: number;
  declare rules: { infiniteTray: boolean; anyHole: boolean };
  /** Holes and correctly placed beads per color, and their totals. */
  declare total: Uint32Array; declare correct: Uint32Array;
  declare N: number; declare correctTotal: number;
  /** Empty holes per target color, and in all (for tap correction: can a picked-up color go anywhere?). */
  declare free: Uint32Array; declare freeTotal: number;
  declare trayCount: number; declare doneColors: number; declare colorCount: number;
  /** Scratch space for flood and costOrder. */
  declare mark: Uint32Array; declare gen: number; declare queue: Int32Array;
  declare depthAt?: Uint16Array; declare dist?: Float64Array;

  constructor(level: Level, st: GameState) {
    this.w = level.w; this.h = level.h;
    this.n = level.palette.length / 3;
    this.target = level.target;
    this.beads = st.beads;
    this.tray = st.tray;
    this.capacity = st.capacity;
    this.step = st.step;
    this.maxCap = st.maxCap;
    this.undoStack = st.undo || [];
    this.redoStack = st.redo || [];
    this.moves = st.moves || 0;
    this.rules = { infiniteTray: false, anyHole: false };
    const n = this.n;
    this.total = new Uint32Array(n + 1);
    this.correct = new Uint32Array(n + 1);
    this.free = new Uint32Array(n + 1);
    this.N = 0; this.correctTotal = 0; this.freeTotal = 0;
    for (let i = 0; i < this.target.length; i++) {
      const t = this.target[i];
      if (!t) continue;
      this.total[t]++; this.N++;
      if (!this.beads[i]) { this.free[t]++; this.freeTotal++; }
      if (this.beads[i] === t) { this.correct[t]++; this.correctTotal++; }
    }
    this.trayCount = 0;
    for (let c = 1; c <= n; c++) this.trayCount += this.tray[c];
    this.doneColors = 0; this.colorCount = 0;
    for (let c = 1; c <= n; c++) if (this.total[c]) { this.colorCount++; if (this.correct[c] === this.total[c]) this.doneColors++; }
    const size = this.w * this.h;
    this.mark = new Uint32Array(size);
    this.gen = 0;
    this.queue = new Int32Array(size);
  }

  get won() { return this.correctTotal === this.N; }
  isLocked(i: CellIndex) { const b = this.beads[i]; return b !== 0 && b === this.target[i]; }
  isDone(c: ColorIndex) { return this.correct[c] === this.total[c]; }
  /** Beads the tray can hold now: the unlocked slots, or Infinity with the infinite-tray rule. */
  get trayCap() { return this.rules.infiniteTray ? Infinity : this.capacity; }
  trayFree() { return this.trayCap - this.trayCount; }

  nextGen() {
    if (++this.gen === 0xffffffff) { this.mark.fill(0); this.gen = 1; }
    return this.gen;
  }

  // BFS over 8-neighbours (edges and corners) accepting cells where pred(j) is true. Returns cells in BFS order.
  // With withDepth, this.depthAt[cell] gets each reached cell's step count from start (capped at 65535).
  flood(start: number, pred: Pred, limit = Infinity, withDepth = false) {
    const { w, h, queue, mark } = this;
    const g = this.nextGen();
    let head = 0, tail = 0;
    if (withDepth && !this.depthAt) this.depthAt = new Uint16Array(w * h);
    const depthAt = this.depthAt!;
    queue[tail++] = start; mark[start] = g;
    if (withDepth) depthAt[start] = 0;
    scan: while (head < tail && tail < limit) {
      const i = queue[head++];
      const di = withDepth ? Math.min(65535, depthAt[i] + 1) : 0;
      const x = i % w, y = (i - x) / w;
      const x0 = x > 0 ? x - 1 : x, x1 = x < w - 1 ? x + 1 : x;
      const y0 = y > 0 ? y - 1 : y, y1 = y < h - 1 ? y + 1 : y;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0, j = ny * w + x0; nx <= x1; nx++, j++) {
          if (mark[j] === g || !pred(j)) continue;
          mark[j] = g; queue[tail++] = j;
          if (withDepth) depthAt[j] = di;
          if (tail >= limit) break scan;
        }
      }
    }
    return queue.slice(0, Math.min(tail, limit));
  }

  // Cells reachable from start through 8-neighbours where pred(j) is true, in order of path cost from start: an
  // orthogonal step costs 1 and a diagonal step costs √2, around obstacles. Equal costs go clockwise starting
  // straight up from start, then by discovery order. Stops after `limit` cells.
  // Dijkstra with unit-wide buckets: every step costs at least 1, so once the search reaches bucket b (costs in
  // [b, b+1)) nothing can still lower a cost inside it. Each bucket is sorted once, so the work is about n log(ring).
  costOrder(start: number, pred: Pred, limit = Infinity) {
    const { w, h, mark, queue: out } = this;
    const size = w * h;
    if (!this.dist) this.dist = new Float64Array(size);
    const dist = this.dist;
    const seen = this.nextGen(), done = this.nextGen();
    let pc = new Int32Array(256), pn = new Int32Array(256), np = 0; // bucket entries: cell, next entry
    let heads = new Int32Array(64).fill(-1);
    let cand = new Int32Array(256), key = new Float64Array(256), idx = new Int32Array(256);
    const sx = start % w, sy = (start - sx) / w;
    let n = 0;
    mark[start] = seen; dist[start] = 0; pc[0] = start; pn[0] = -1; heads[0] = 0; np = 1;
    for (let b = 0; b < heads.length && n < limit; b++) {
      let m = 0;
      for (let e = heads[b]; e >= 0; e = pn[e]) {
        const j = pc[e];
        if (mark[j] !== seen || Math.floor(dist[j]) !== b) continue; // finished, or moved to a lower bucket
        mark[j] = done;
        if (m === cand.length) { const c2 = new Int32Array(m * 2); c2.set(cand); cand = c2; key = new Float64Array(m * 2); idx = new Int32Array(m * 2); }
        cand[m++] = j;
      }
      if (m > 1) {
        // One number per cell, sorted natively: cost within the bucket (to 2^-20; equal costs are equal sums of 1s
        // and √2s), then the clockwise angle from straight up (2^14 steps), then the cell's slot in cand (2^19).
        const big = m > 524288;
        for (let k = 0; k < m; k++) {
          const j = cand[k], x = j % w, dx = x - sx, dy = sy - (j - x) / w, a = Math.abs(dx) + Math.abs(dy);
          const ang = dx >= 0 && dy > 0 ? dx / a : dx > 0 ? 1 - dy / a : dy < 0 ? 2 - dx / a : 3 + dy / a;
          const q = Math.min(1048575, Math.round((dist[j] - b) * 1048576)) * 16384 + Math.min(16383, Math.floor(ang * 4096));
          key[k] = big ? q : q * 524288 + k; idx[k] = k;
        }
        if (big) {
          const ix = idx.subarray(0, m);
          ix.sort((p, q) => key[p] - key[q] || cand[p] - cand[q]);
          for (let k = 0; k < m; k++) key[k] = cand[ix[k]];
        } else {
          key.subarray(0, m).sort();
          for (let k = 0; k < m; k++) key[k] = cand[key[k] % 524288];
        }
        for (let k = 0; k < m; k++) cand[k] = key[k];
      }
      for (let k = 0; k < m && n < limit; k++) {
        const i = cand[k];
        out[n++] = i;
        const x = i % w, y = (i - x) / w, di = dist[i];
        for (let ny = y > 0 ? y - 1 : y; ny <= y + 1 && ny < h; ny++) {
          for (let nx = x > 0 ? x - 1 : x; nx <= x + 1 && nx < w; nx++) {
            const j = ny * w + nx, mj = mark[j];
            if (mj === done) continue; // includes i itself
            const d = di + (nx !== x && ny !== y ? Math.SQRT2 : 1);
            if (mj === seen) { if (d >= dist[j] - 1e-9) continue; } else if (!pred(j)) continue;
            mark[j] = seen; dist[j] = d;
            const bj = Math.floor(d);
            if (bj >= heads.length) { const nh = new Int32Array(Math.max(bj + 1, heads.length * 2)).fill(-1); nh.set(heads); heads = nh; }
            if (np === pc.length) { const a2 = new Int32Array(np * 2), n2 = new Int32Array(np * 2); a2.set(pc); n2.set(pn); pc = a2; pn = n2; }
            pc[np] = j; pn[np] = heads[bj]; heads[bj] = np++;
          }
        }
      }
    }
    return out.slice(0, n);
  }

  /** Board selection from cell i: cells in flight order (costOrder) and each one's chessboard step count from i
   * around obstacles (depth, for the rise animation). single picks just cell i. */
  selectBoard(i: CellIndex, single: boolean): BoardSel | null {
    if (!this.beads[i] || this.isLocked(i)) return null;
    const c = asColor(this.beads[i]);
    if (single) return { src: 'board', color: c, cells: Int32Array.of(i), depth: Uint16Array.of(0), single: true };
    const { beads, target } = this;
    const pred = (j: number) => beads[j] === c && target[j] !== c;
    this.flood(i, pred, Infinity, true);
    const cells = this.costOrder(i, pred);
    const depth = new Uint16Array(cells.length);
    for (let k = 0; k < cells.length; k++) depth[k] = this.depthAt![cells[k]];
    return { src: 'board', color: c, cells, depth, single: false };
  }

  /** A board selection with loose bead i added (a long press on a bead of the selection's color): it joins last in
   * flight order. Null when i isn't a loose bead of that color or is already selected. */
  addToBoard(sel: BoardSel, i: CellIndex): BoardSel | null {
    if (this.beads[i] !== sel.color || this.isLocked(i) || sel.cells.includes(i)) return null;
    const n = sel.cells.length, cells = new Int32Array(n + 1);
    cells.set(sel.cells); cells[n] = i;
    let depth: Uint16Array | null = null;
    if (sel.depth) { depth = new Uint16Array(n + 1); depth.set(sel.depth); }
    return { ...sel, cells, depth };
  }

  /** A board selection without cell i (a long press on one of its beads puts just that bead down). Null when that
   * leaves nothing selected; the same selection when i isn't in it. */
  removeFromBoard(sel: BoardSel, i: CellIndex): BoardSel | null {
    const k = sel.cells.indexOf(i);
    if (k < 0) return sel;
    if (sel.cells.length === 1) return null;
    const keep = (_: number, j: number) => j !== k;
    return { ...sel, cells: sel.cells.filter(keep), depth: sel.depth ? sel.depth.filter(keep) : null };
  }

  selectTray(c: ColorIndex, single: boolean): TraySel | null {
    if (!this.tray[c]) return null;
    return { src: 'tray', color: c, count: single ? 1 : this.tray[c], single };
  }

  selCount(sel: Selection | null) { return sel ? (sel.src === 'board' ? sel.cells.length : sel.count) : 0; }

  /** An empty hole of the selection's color, or with the any-hole rule any empty hole. */
  canDrop(sel: Selection | null, t: CellIndex): sel is Selection {
    return !!sel && this.beads[t] === 0 && this.target[t] !== 0 && (this.rules.anyHole || this.target[t] === sel.color);
  }

  moveToBoard(sel: Selection | null, t: CellIndex, single: boolean) {
    if (!this.canDrop(sel, t)) return null;
    const c = sel.color;
    const want = single ? 1 : this.selCount(sel);
    const { beads, target } = this;
    const tc = target[t]; // the tapped hole's color: the drop fills it and its empty neighbours of that color
    const to = this.costOrder(t, (j) => beads[j] === 0 && target[j] === tc, want);
    const k = to.length;
    const rec: MoveRecord = sel.src === 'board' ? { c, k, from: sel.cells.slice(0, k), to, unlock: -1 } : { c, k, from: null, to, unlock: -1 };
    return this.commit(rec);
  }

  moveToTray(sel: Selection | null, single: boolean): (MoveResult & { full?: never }) | { full: true } | null {
    if (!sel || sel.src !== 'board') return null;
    const free = this.trayFree();
    if (free <= 0) return { full: true };
    const k = Math.min(single ? 1 : sel.cells.length, free);
    const rec: MoveRecord = { c: sel.color, k, from: sel.cells.slice(0, k), to: null, unlock: -1 };
    return this.commit(rec);
  }

  commit(rec: MoveRecord): MoveResult {
    const res = this.apply(rec, false);
    this.undoStack.push(rec);
    if (this.undoStack.length > 2000) this.undoStack.splice(0, this.undoStack.length - 2000);
    this.redoStack.length = 0;
    this.moves++;
    return { rec, how: 'move', ...res };
  }

  undo(): MoveResult | null {
    const rec = this.undoStack.pop();
    if (!rec) return null;
    const res = this.apply(rec, true);
    this.redoStack.push(rec);
    this.moves++;
    return { rec, how: 'undo', ...res };
  }

  redo(): MoveResult | null {
    const rec = this.redoStack.pop();
    if (!rec) return null;
    const res = this.apply(rec, false);
    this.undoStack.push(rec);
    this.moves++;
    return { rec, how: 'redo', ...res };
  }

  apply(rec: MoveRecord, reverse: boolean): MoveEffect {
    const { c, k } = rec;
    const route = reverse ? reverseRoute(rec) : rec;
    const { from, to } = route;
    const { beads, target } = this;
    const wasDone = this.correct[c] === this.total[c];
    if (from) {
      for (let i = 0; i < k; i++) {
        const j = from[i];
        if (target[j] === c) { this.correct[c]--; this.correctTotal--; }
        beads[j] = 0; this.free[target[j]]++; this.freeTotal++;
      }
    } else { this.tray[c] -= k; this.trayCount -= k; }
    if (to) {
      for (let i = 0; i < k; i++) {
        const j = to[i];
        beads[j] = c; this.free[target[j]]--; this.freeTotal--;
        if (target[j] === c) { this.correct[c]++; this.correctTotal++; }
      }
    } else { this.tray[c] += k; this.trayCount += k; }
    const isDone = this.correct[c] === this.total[c];
    let completed = false, unlocked = 0;
    if (!wasDone && isDone) {
      this.doneColors++;
      if (rec.unlock < 0) rec.unlock = Math.max(0, Math.min(this.step, this.maxCap - this.capacity));
      this.capacity += rec.unlock;
      completed = true; unlocked = rec.unlock;
    } else if (wasDone && !isDone) {
      this.doneColors--;
      this.capacity -= Math.max(0, rec.unlock);
      unlocked = -Math.max(0, rec.unlock);
    }
    return { completed, unlocked, ...routeOf(route) };
  }

  /** The first empty hole for color c from cell `from` on, wrapping around: for the "find" button. */
  findEmpty(c: ColorIndex, from: CellIndex = asCell(0)): CellIndex | null {
    const { beads, target } = this;
    const L = target.length;
    for (let s = 0; s < L; s++) {
      const i = (from + s) % L;
      if (target[i] === c && beads[i] === 0) return asCell(i);
    }
    return null;
  }

  serializeHistory() {
    const enc = (stack: MoveRecord[]) => {
      const out: number[] = [];
      for (const r of stack) {
        out.push(r.c, r.k, r.unlock, r.from ? 1 : 0, r.to ? 1 : 0);
        if (r.from) for (let i = 0; i < r.k; i++) out.push(r.from[i]);
        if (r.to) for (let i = 0; i < r.k; i++) out.push(r.to[i]);
      }
      return Int32Array.from(out);
    };
    // Keep history bounded so saves stay small on huge boards
    let u = this.undoStack;
    let total = 0, start = u.length;
    while (start > 0 && total < 400000) { start--; total += u[start].k * 2 + 5; }
    return { undo: enc(u.slice(start)), redo: enc(this.redoStack) };
  }
}

/**
 * Whether a saved game state belongs to `level`: same board size, a tray per color, only beads in holes, and every
 * color's beads (board + tray) matching its hole count. A state that doesn't fit (a broken or mismatched save) is
 * replaced by a fresh shuffle instead of being played.
 */
export function stateFitsLevel(level: Level, st: GameState | null | undefined) {
  const n = level.palette.length / 3, size = level.w * level.h, { beads, tray } = st || ({} as Partial<GameState>);
  if (!beads || !tray || beads.length !== size || level.target.length !== size || tray.length !== n + 1) return false;
  if (!(st!.capacity > 0)) return false;

  const left = new Int32Array(n + 1);
  for (let i = 0; i < size; i++) {
    const t = level.target[i], b = beads[i];
    if (t) left[t]++;
    if (!b) continue;
    if (!t || b > n) return false;
    left[b]--;
  }
  for (let c = 1; c <= n; c++) if (left[c] !== tray[c]) return false;
  return tray[0] === 0;
}
