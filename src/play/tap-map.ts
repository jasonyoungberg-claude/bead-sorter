// Developer overlay (Developer menu → Tap correction → Show decision borders): samples tap decisions over the visible
// board and draws a line wherever the meaning of a tap changes, with a light tint for drops, put-downs and the tray.
// Redrawn when the view, the selection, the board or the tuning changes: once things hold still for a moment, and in
// slices of a few ms per frame so play never stutters: a rough map first, then the fine one. While the board moves,
// the last map moves with it; after a move or a new selection it stays, faded, until the new one is drawn.
import { $ } from '../ui/dom.ts';
import { tapTuning } from '../ui/dev-tap.ts';
import { P } from './state.ts';
import { decideAt, trayBandPx } from './tap-target.ts';
import type { TapTarget } from '../core/tap-resolve.ts';

/** Cells the resolver may look at per sample, summed over the map: the sample spacing grows to stay under it. */
const BUDGET = 12e6;
/** How long things must hold still before a redraw starts, and the time per slice of work. */
const SETTLE_MS = 120, SLICE_MS = 6;
const TINT: Readonly<Record<TapTarget['kind'], string | null>> = {
  drop: 'rgba(80,160,255,0.22)', own: 'rgba(255,210,60,0.22)', tray: 'rgba(80,220,120,0.22)', pick: null, none: null,
};

/** A redraw in progress: the sample grid, filled a few rows per slice. */
interface Job {
  sig: string; view: { tx: number; ty: number; scale: number };
  left: number; top: number; step: number; nx: number; ny: number; row: number;
  /** The quick first pass (a coarser grid); the fine pass follows it. */
  rough: boolean;
  ids: Int32Array; kinds: TapTarget['kind'][]; names: Map<string, number>;
  /** Board cells whose groups may be looked up (the sampled area and a reach around it). */
  cx0: number; cy0: number; cx1: number; cy1: number;
}

let canvas: HTMLCanvasElement | null = null, timer = 0, on = false;
let job: Job | null = null, shown: { sig: string; view: Job['view'] } | null = null, seen = '', seenAt = 0;

/** Turn the overlay on or off (dev-tap.ts calls this whenever its switches change). */
export function setTapMap(want: boolean) {
  on = want; job = null; shown = null; seen = '';
  if (canvas) canvas.hidden = true;
  if (on && !timer) timer = window.setInterval(watch, 60);
  if (!on && timer) { clearInterval(timer); timer = 0; }
}

/** Which group each board cell belongs to (8-connected loose beads of one color, or empty holes of one color), found
 * on demand during one redraw within the job's cells: taps on different cells of one group mean the same thing. */
let groupOf: Int32Array = new Int32Array(0), groups = 0;
function groupAt(cell: number, j: Job) {
  const g = P.game, id = groupOf[cell]!;
  if (id) return id;
  const { w, beads, target } = g, b = beads[cell]!, tc = target[cell]!;
  const same = b ? (k: number) => beads[k] === b && target[k] !== b : (k: number) => beads[k] === 0 && target[k] === tc;
  const n = ++groups, stack = [cell];
  groupOf[cell] = n;
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i - x) / w;
    for (let ny = Math.max(j.cy0, y - 1); ny <= Math.min(j.cy1, y + 1); ny++) {
      for (let nx = Math.max(j.cx0, x - 1); nx <= Math.min(j.cx1, x + 1); nx++) {
        const k = ny * w + nx;
        if (!groupOf[k] && same(k)) { groupOf[k] = n; stack.push(k); }
      }
    }
  }
  return n;
}

/** What a target means, as a key: a tap anywhere on one group (or one drop region) means the same. */
function key(t: TapTarget, j: Job) {
  return t.kind === 'tray' || t.kind === 'none' || t.kind === 'own' ? t.kind : `${t.kind}${groupAt(t.cell, j)}`;
}

/** Everything a map depends on except the view's position and zoom. */
function signature() {
  const g = P.game, t = tapTuning(), s = P.sel, play = $('play');
  const sel = !s ? '-' : s.src === 'board' ? `b${s.color}:${s.cells.length}:${s.cells[0]}` : `t${s.color}:${s.count}`;
  return [play.clientWidth, play.clientHeight, g.moves, g.undoStack.length, g.redoStack.length, g.freeTotal,
    g.trayCount, sel, JSON.stringify(t)].join('|');
}

/** Every 60 ms: keep the shown map under the board as it moves, and start or continue a redraw once things settle. */
function watch() {
  const play = $('play'), g = P.game;
  if (!on || !play.classList.contains('active') || !g) {
    if (canvas) canvas.hidden = true;
    job = null; shown = null;
    return;
  }
  const v = P.view, sig = signature(), full = `${sig}|${v.tx}|${v.ty}|${v.scale}`, now = performance.now();
  if (full !== seen) { seen = full; seenAt = now; job = null; }
  if (canvas && shown) {
    if (shown.sig !== sig) canvas.style.opacity = '0.35'; // the board or selection changed: the old map is out of date
    else {
      const k = v.scale / shown.view.scale;
      canvas.style.transform = `translate(${v.tx - shown.view.tx * k}px, ${v.ty - shown.view.ty * k}px) scale(${k})`;
    }
  }
  const sv = shown?.view;
  if (shown?.sig === sig && sv && sv.tx === v.tx && sv.ty === v.ty && sv.scale === v.scale) return;
  if (now - seenAt < SETTLE_MS) return;
  if (job) return; // a redraw is running
  const j = start(sig, true);
  if (j) { job = j; requestAnimationFrame(() => slice(j)); return; }
  shown = { sig, view: { tx: v.tx, ty: v.ty, scale: v.scale } }; // nothing to draw here
  if (canvas) canvas.hidden = true;
}

/** Set up a redraw of the current view (null: nothing to draw). */
function start(sig: string, rough: boolean): Job | null {
  const g = P.game, v = P.view, t = tapTuning();
  if (!t.enabled) return null;
  // Where a board tap can land: the board and a reach around it, down into the tray band for a board selection.
  const br = P.boardRect, reachPx = t.reachMm / t.mmPerPx;
  const top = Math.max(br.y, v.ty - reachPx), left = Math.max(br.x, v.tx - reachPx);
  const bottom = Math.min(v.ty + g.h * v.scale + reachPx, P.tray.y + trayBandPx());
  const right = Math.min(br.x + br.w, v.tx + g.w * v.scale + reachPx);
  if (right <= left || bottom <= top) return null;
  // Sample spacing: about 3 px, coarser when the resolver's window is big (large reach on small beads).
  const cellMm = v.scale * t.mmPerPx;
  const win = 2 * Math.min(96, (t.reachMm + t.aimMarginMm * Math.max(1, t.shortfall)) / cellMm + 2) + 1;
  const fine = Math.max(3, Math.ceil(Math.sqrt((right - left) * (bottom - top) * win * win / BUDGET)));
  const step = rough ? Math.max(12, fine * 4) : fine;
  const nx = Math.ceil((right - left) / step), ny = Math.ceil((bottom - top) / step), pad = reachPx / v.scale + 2;
  if (rough) { // group ids stay valid for the fine pass: same board, same view
    if (groupOf.length !== g.w * g.h) groupOf = new Int32Array(g.w * g.h); else groupOf.fill(0);
    groups = 0;
  }
  return {
    sig, view: { tx: v.tx, ty: v.ty, scale: v.scale }, left, top, step, nx, ny, row: 0, rough,
    ids: new Int32Array(nx * ny), kinds: [], names: new Map(),
    cx0: Math.max(0, Math.floor((left - v.tx) / v.scale - pad)),
    cx1: Math.min(g.w - 1, Math.ceil((right - v.tx) / v.scale + pad)),
    cy0: Math.max(0, Math.floor((top - v.ty) / v.scale - pad)),
    cy1: Math.min(g.h - 1, Math.ceil((bottom - v.ty) / v.scale + pad)),
  };
}

/** A few ms of sampling; the next frame continues, and the last slice draws. A newer job or a change drops this one. */
function slice(j: Job) {
  if (job !== j || !on) return;
  const end = performance.now() + SLICE_MS;
  for (; j.row < j.ny && performance.now() < end; j.row++) {
    const y = j.top + (j.row + 0.5) * j.step;
    for (let i = 0; i < j.nx; i++) {
      const x = j.left + (i + 0.5) * j.step;
      let target = decideAt(x, y).target;
      if (target.kind === 'none' && y >= P.tray.y) target = { kind: 'tray' }; // the tray takes it then
      const k = key(target, j);
      let id = j.names.get(k);
      if (id === undefined) { id = j.kinds.length; j.names.set(k, id); j.kinds.push(target.kind); }
      j.ids[j.row * j.nx + i] = id;
    }
  }
  if (j.row < j.ny) { requestAnimationFrame(() => slice(j)); return; }
  job = null;
  draw(j);
  shown = { sig: j.sig, view: j.view };
  const v = P.view;
  if (j.rough && v.tx === j.view.tx && v.ty === j.view.ty && v.scale === j.view.scale && signature() === j.sig) {
    const f = start(j.sig, false);
    if (f) { job = f; requestAnimationFrame(() => slice(f)); }
  }
}

function draw(j: Job) {
  const play = $('play'), W = play.clientWidth, H = play.clientHeight;
  if (!canvas) { canvas = document.createElement('canvas'); canvas.className = 'tap-map'; play.appendChild(canvas); }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.transform = ''; canvas.style.opacity = '';
  canvas.hidden = false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const { nx, ny, ids, kinds, step, left, top } = j;
  // Tint, then the borders between samples that mean different things.
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const c = TINT[kinds[ids[y * nx + x]!]!];
      if (c) { ctx.fillStyle = c; ctx.fillRect(left + x * step, top + y * step, step, step); }
    }
  }
  const path = new Path2D();
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const id = ids[y * nx + x]!, px = left + (x + 1) * step, py = top + (y + 1) * step;
      if (x + 1 < nx && ids[y * nx + x + 1] !== id) { path.moveTo(px, py - step); path.lineTo(px, py); }
      if (y + 1 < ny && ids[(y + 1) * nx + x] !== id) { path.moveTo(px - step, py); path.lineTo(px, py); }
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3; ctx.stroke(path);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke(path);
}
