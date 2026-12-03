// Core rules. Board cells hold a bead color (0 = empty). Target colors come from the image.
// A bead in a hole of its own color is locked. Beads only move into empty holes of their color, or into the tray.

export class Game {
  constructor(level, st) {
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
    const n = this.n;
    this.total = new Uint32Array(n + 1);
    this.correct = new Uint32Array(n + 1);
    this.N = 0; this.correctTotal = 0;
    for (let i = 0; i < this.target.length; i++) {
      const t = this.target[i];
      if (!t) continue;
      this.total[t]++; this.N++;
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
  isLocked(i) { const b = this.beads[i]; return b !== 0 && b === this.target[i]; }
  isDone(c) { return this.correct[c] === this.total[c]; }
  trayFree() { return this.capacity - this.trayCount; }

  nextGen() {
    if (++this.gen === 0xffffffff) { this.mark.fill(0); this.gen = 1; }
    return this.gen;
  }

  // BFS over 8-neighbours (edges and corners) accepting cells where pred(j) is true. Returns cells in BFS order.
  flood(start, pred, limit = Infinity) {
    const { w, h, queue, mark } = this;
    const g = this.nextGen();
    let head = 0, tail = 0;
    queue[tail++] = start; mark[start] = g;
    scan: while (head < tail && tail < limit) {
      const i = queue[head++];
      const x = i % w, y = (i - x) / w;
      const x0 = x > 0 ? x - 1 : x, x1 = x < w - 1 ? x + 1 : x;
      const y0 = y > 0 ? y - 1 : y, y1 = y < h - 1 ? y + 1 : y;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0, j = ny * w + x0; nx <= x1; nx++, j++) {
          if (mark[j] === g || !pred(j)) continue;
          mark[j] = g; queue[tail++] = j;
          if (tail >= limit) break scan;
        }
      }
    }
    return queue.slice(0, Math.min(tail, limit));
  }

  selectBoard(i, single) {
    const c = this.beads[i];
    if (!c || this.isLocked(i)) return null;
    if (single) return { src: 'board', color: c, cells: Int32Array.of(i), single: true };
    const { beads, target } = this;
    const cells = this.flood(i, (j) => beads[j] === c && target[j] !== c);
    return { src: 'board', color: c, cells, single: false };
  }

  selectTray(c, single) {
    if (!this.tray[c]) return null;
    return { src: 'tray', color: c, count: single ? 1 : this.tray[c], single };
  }

  selCount(sel) { return sel ? (sel.src === 'board' ? sel.cells.length : sel.count) : 0; }

  canDrop(sel, t) { return sel && this.beads[t] === 0 && this.target[t] === sel.color; }

  moveToBoard(sel, t, single) {
    if (!this.canDrop(sel, t)) return null;
    const c = sel.color;
    const want = single ? 1 : this.selCount(sel);
    const { beads, target } = this;
    const to = this.flood(t, (j) => beads[j] === 0 && target[j] === c, want);
    const k = to.length;
    const rec = { c, k, from: sel.src === 'board' ? sel.cells.slice(0, k) : null, to, unlock: -1 };
    return this.commit(rec);
  }

  moveToTray(sel, single) {
    if (!sel || sel.src !== 'board') return null;
    const free = this.trayFree();
    if (free <= 0) return { full: true };
    const k = Math.min(single ? 1 : sel.cells.length, free);
    const rec = { c: sel.color, k, from: sel.cells.slice(0, k), to: null, unlock: -1 };
    return this.commit(rec);
  }

  commit(rec) {
    const res = this.apply(rec, false);
    this.undoStack.push(rec);
    if (this.undoStack.length > 2000) this.undoStack.splice(0, this.undoStack.length - 2000);
    this.redoStack.length = 0;
    this.moves++;
    return { rec, ...res };
  }

  undo() {
    const rec = this.undoStack.pop();
    if (!rec) return null;
    const res = this.apply(rec, true);
    this.redoStack.push(rec);
    this.moves++;
    return { rec, reverse: true, ...res };
  }

  redo() {
    const rec = this.redoStack.pop();
    if (!rec) return null;
    const res = this.apply(rec, false);
    this.undoStack.push(rec);
    this.moves++;
    return { rec, reverse: false, ...res };
  }

  apply(rec, reverse) {
    const { c, k } = rec;
    const from = reverse ? rec.to : rec.from;
    const to = reverse ? rec.from : rec.to;
    const { beads, target } = this;
    const wasDone = this.correct[c] === this.total[c];
    if (from) {
      for (let i = 0; i < k; i++) {
        const j = from[i];
        if (target[j] === c) { this.correct[c]--; this.correctTotal--; }
        beads[j] = 0;
      }
    } else { this.tray[c] -= k; this.trayCount -= k; }
    if (to) {
      for (let i = 0; i < k; i++) {
        const j = to[i];
        beads[j] = c;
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
    return { completed, unlocked, from, to };
  }

  /** Empty holes for color c, nearest to (x,y) first — for the "find" button. */
  findEmpty(c, startIndex = 0) {
    const { beads, target } = this;
    const L = target.length;
    for (let s = 0; s < L; s++) {
      const i = (startIndex + s) % L;
      if (target[i] === c && beads[i] === 0) return i;
    }
    return -1;
  }

  serializeHistory() {
    const enc = (stack) => {
      const out = [];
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

export function decodeHistory(arr) {
  const out = [];
  if (!arr) return out;
  let p = 0;
  while (p < arr.length) {
    const c = arr[p++], k = arr[p++], unlock = arr[p++], hf = arr[p++], ht = arr[p++];
    const from = hf ? arr.slice(p, p + k) : null; if (hf) p += k;
    const to = ht ? arr.slice(p, p + k) : null; if (ht) p += k;
    out.push({ c, k, unlock, from, to });
  }
  return out;
}
