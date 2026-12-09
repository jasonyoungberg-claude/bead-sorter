// Tap field: what each board cell in a rectangle offers a tap (drop, pick, the selection's own beads), its group, its
// depth inside the group and the depth of its deepest neighbour. core/tap-resolve.ts builds one around each touch,
// and the developer map (play/tap-map.ts) builds one over the screen and scores every pixel from it on the GPU, so
// both decide the same way. Depth near the rectangle's edge is only right when the rectangle reaches the aim margin
// plus two cells past the cells being scored (the rectangle's edge is not an edge; the board's edge is).
import type { Game } from './game.ts';
import type { Selection } from './types.ts';

/** What a cell offers a tap. */
export const KIND_NONE = 0, KIND_DROP = 1, KIND_PICK = 2, KIND_OWN = 3;

export interface TapField {
  /** The rectangle, in board cells. */
  x0: number; y0: number; W: number; H: number;
  /** Per cell (index y * W + x within the rectangle): KIND_*. */
  kind: Uint8Array;
  /** 1 for a loose bead whose color has nowhere to go (no free hole of its color, no tray room). */
  stuck: Uint8Array;
  /** Group label (8-connected cells of one class: a drop region, a bead group, the selection), -1 for none. */
  group: Int32Array;
  /** Depth: from the cell's center to its group's edge, in cells (0.5 for an edge cell). */
  dep: Float32Array;
  /** The deepest depth among the cell and its 8 neighbours in the same group: how deep a player could aim nearby. */
  cap: Float32Array;
  groups: number;
}

/** Build the field for cells x0..x1, y0..y1 (clamped to the board). inSel(i): board cell i is a selected bead. */
export function buildTapField(g: Game, sel: Selection | null, inSel: (i: number) => boolean,
  x0: number, y0: number, x1: number, y1: number): TapField {
  const { w, h, beads, target } = g, anyHole = g.rules.anyHole;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w - 1, x1); y1 = Math.min(h - 1, y1);
  const W = Math.max(0, x1 - x0 + 1), H = Math.max(0, y1 - y0 + 1), n = W * H;
  const trayRoom = g.trayFree() > 0;
  // Class codes for grouping: 1 = the selection, 2c + 2 = a hole for color c, 2c + 3 = a loose bead of color c.
  const code = new Int32Array(n), kind = new Uint8Array(n), stuck = new Uint8Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const j = (y0 + y) * w + x0 + x, b = beads[j], tg = target[j], i = y * W + x;
      if (!tg || b === tg) continue; // gap or locked bead
      if (b === 0) {
        if (sel && (anyHole || tg === sel.color)) { code[i] = 2 * tg + 2; kind[i] = KIND_DROP; }
      } else if (sel && sel.src === 'board' && inSel(j)) { code[i] = 1; kind[i] = KIND_OWN; }
      else {
        code[i] = 2 * b + 3; kind[i] = KIND_PICK;
        if (!((anyHole ? g.freeTotal > 0 : g.free[b] > 0) || trayRoom)) stuck[i] = 1;
      }
    }
  }

  // Groups: 8-connected cells of one class (what selectBoard and a drop's fill treat as one).
  const group = new Int32Array(n).fill(-1), queue = new Int32Array(n);
  let groups = 0;
  for (let s = 0; s < n; s++) {
    if (!code[s] || group[s] >= 0) continue;
    const L = groups++, k = code[s];
    let head = 0, tail = 0;
    queue[tail++] = s; group[s] = L;
    while (head < tail) {
      const i = queue[head++], x = i % W, y = (i - x) / W;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const jj = ny * W + nx;
          if (group[jj] < 0 && code[jj] === k) { group[jj] = L; queue[tail++] = jj; }
        }
      }
    }
  }

  // Depth: two chamfer passes within each group, from its edge cells (0.5, or √½ when only a corner touches out).
  const dep = new Float32Array(n).fill(Infinity);
  const other = (x: number, y: number, L: number) => {
    const bx = x0 + x, by = y0 + y;
    if (bx < 0 || by < 0 || bx >= w || by >= h) return true;
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    return group[y * W + x] !== L;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const L = group[y * W + x];
      if (L < 0) continue;
      if (other(x - 1, y, L) || other(x + 1, y, L) || other(x, y - 1, L) || other(x, y + 1, L)) dep[y * W + x] = 0.5;
      else if (other(x - 1, y - 1, L) || other(x + 1, y - 1, L) || other(x - 1, y + 1, L) || other(x + 1, y + 1, L)) {
        dep[y * W + x] = Math.SQRT1_2;
      }
    }
  }
  const relax = (i: number, x: number, y: number, step: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const jj = y * W + x;
    if (group[jj] === group[i] && dep[jj] + step < dep[i]) dep[i] = dep[jj] + step;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (group[i] < 0) continue;
      relax(i, x - 1, y, 1); relax(i, x - 1, y - 1, Math.SQRT2); relax(i, x, y - 1, 1); relax(i, x + 1, y - 1, Math.SQRT2);
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (group[i] < 0) continue;
      relax(i, x + 1, y, 1); relax(i, x + 1, y + 1, Math.SQRT2); relax(i, x, y + 1, 1); relax(i, x - 1, y + 1, Math.SQRT2);
    }
  }
  // Within a group that fills the whole rectangle nothing is an edge: its depth reads as very deep.
  for (let i = 0; i < n; i++) if (dep[i] > 1e6) dep[i] = 1e6;
  const cap = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, L = group[i];
      if (L < 0) continue;
      let m = dep[i];
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const jj = ny * W + nx;
          if (group[jj] === L && dep[jj] > m) m = dep[jj];
        }
      }
      cap[i] = m;
    }
  }
  return { x0, y0, W, H, kind, stuck, group, dep, cap, groups };
}

/** Soft aim distance to field cell i for a touch at (u, v), in cells: the distance to the cell's center plus its
 * shortfall: how much shallower it is than the aim margin, or than its deepest neighbour when that is shallower (a
 * lone bead or a thin strip can't be aimed deeper), times the edge-penalty weight. */
export function aimAt(f: TapField, i: number, u: number, v: number, margin: number, weight: number) {
  const x = i % f.W, y = (i - x) / f.W;
  const ex = u - (f.x0 + x + 0.5), ey = v - (f.y0 + y + 0.5);
  return Math.sqrt(ex * ex + ey * ey) + weight * Math.max(0, Math.min(margin, f.cap[i]) - f.dep[i]);
}

/** Distance from a touch at (u, v) to the nearest point of field cell i, in cells (0 when the touch is on it). */
export function reachTo(f: TapField, i: number, u: number, v: number) {
  const x = i % f.W, y = (i - x) / f.W, bx = f.x0 + x, by = f.y0 + y;
  return Math.hypot(Math.max(bx - u, 0, u - bx - 1), Math.max(by - v, 0, v - by - 1));
}
