// Developer overlay (Developer menu → Tap correction → Show decision borders): samples tap decisions over the visible
// board and draws a line wherever the meaning of a tap changes, with a light tint for drops, put-downs and the tray.
// Redrawn when the view, the selection, the board or the tuning changes.
import { $ } from '../ui/dom.ts';
import { tapTuning } from '../ui/dev-tap.ts';
import { P } from './state.ts';
import { decideAt, trayBandPx } from './tap-target.ts';
import type { TapTarget } from '../core/tap-resolve.ts';

/** Cells the resolver may look at per sample, summed over the map: the sample spacing grows to stay under it. */
const BUDGET = 40e6;
const TINT: Readonly<Record<TapTarget['kind'], string | null>> = {
  drop: 'rgba(80,160,255,0.22)', own: 'rgba(255,210,60,0.22)', tray: 'rgba(80,220,120,0.22)', pick: null, none: null,
};

let canvas: HTMLCanvasElement | null = null, timer = 0, last = '';

/** Turn the overlay on or off (dev-tap.ts calls this whenever its switches change). */
export function setTapMap(on: boolean) {
  if (!on) {
    if (timer) { clearInterval(timer); timer = 0; }
    if (canvas) canvas.hidden = true;
    last = '';
    return;
  }
  if (!timer) timer = window.setInterval(refresh, 250);
  last = '';
  refresh();
}

/** Which group each board cell belongs to (8-connected loose beads of one color, or empty holes of one color), found
 * on demand during one redraw: taps on different cells of one group mean the same thing. */
let groupOf: Int32Array = new Int32Array(0), groups = 0;
function groupAt(cell: number) {
  const g = P.game, id = groupOf[cell]!;
  if (id) return id;
  const { w, h, beads, target } = g, b = beads[cell]!, tc = target[cell]!;
  const same = b ? (j: number) => beads[j] === b && target[j] !== b : (j: number) => beads[j] === 0 && target[j] === tc;
  const n = ++groups, stack = [cell];
  groupOf[cell] = n;
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i - x) / w;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const j = ny * w + nx;
        if (!groupOf[j] && same(j)) { groupOf[j] = n; stack.push(j); }
      }
    }
  }
  return n;
}

/** What a target means, as a key: a tap anywhere on one group (or one drop region) means the same. */
function key(t: TapTarget) {
  return t.kind === 'tray' || t.kind === 'none' || t.kind === 'own' ? t.kind : `${t.kind}${groupAt(t.cell)}`;
}

function refresh() {
  const play = $('play'), g = P.game;
  if (!play.classList.contains('active') || !g) { if (canvas) canvas.hidden = true; last = ''; return; }
  const v = P.view, t = tapTuning(), W = play.clientWidth, H = play.clientHeight;
  const s = P.sel, sel = !s ? '-' : s.src === 'board' ? `b${s.color}:${s.cells.length}:${s.cells[0]}` : `t${s.color}:${s.count}`;
  const sig = [v.tx, v.ty, v.scale, W, H, g.moves, g.undoStack.length, g.redoStack.length, g.freeTotal, g.trayCount, sel,
    JSON.stringify(t)].join('|');
  if (sig === last && canvas && !canvas.hidden) return;
  last = sig;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'tap-map';
    play.appendChild(canvas);
  }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.hidden = false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!t.enabled) return;

  // Where a board tap can land: the board and a reach around it, down into the tray band for a board selection.
  const br = P.boardRect, reachPx = t.reachMm / t.mmPerPx;
  const top = Math.max(br.y, v.ty - reachPx), left = Math.max(br.x, v.tx - reachPx);
  const bottom = Math.min(v.ty + g.h * v.scale + reachPx, P.tray.y + trayBandPx());
  const right = Math.min(br.x + br.w, v.tx + g.w * v.scale + reachPx);
  if (right <= left || bottom <= top) return;
  // Sample spacing: about 3 px, coarser when the resolver's window is big (large reach on small beads).
  const cellMm = v.scale * t.mmPerPx;
  const win = 2 * Math.min(96, (t.reachMm + t.aimMarginMm * Math.max(1, t.shortfall)) / cellMm + 2) + 1;
  const area = (right - left) * (bottom - top);
  const step = Math.max(3, Math.ceil(Math.sqrt(area * win * win / BUDGET)));
  const nx = Math.ceil((right - left) / step), ny = Math.ceil((bottom - top) / step);
  if (groupOf.length !== g.w * g.h) groupOf = new Int32Array(g.w * g.h); else groupOf.fill(0);
  groups = 0;
  const ids = new Int32Array(nx * ny), kinds: TapTarget['kind'][] = [], names = new Map<string, number>();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = left + (i + 0.5) * step, y = top + (j + 0.5) * step;
      let target = decideAt(x, y).target;
      if (target.kind === 'none' && y >= P.tray.y) target = { kind: 'tray' }; // the tray takes it then
      const k = key(target);
      let id = names.get(k);
      if (id === undefined) { id = kinds.length; names.set(k, id); kinds.push(target.kind); }
      ids[j * nx + i] = id;
    }
  }
  // Tint, then the borders between samples that mean different things.
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = TINT[kinds[ids[j * nx + i]!]!];
      if (c) { ctx.fillStyle = c; ctx.fillRect(left + i * step, top + j * step, step, step); }
    }
  }
  const path = new Path2D();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const id = ids[j * nx + i]!, x = left + (i + 1) * step, y = top + (j + 1) * step;
      if (i + 1 < nx && ids[j * nx + i + 1] !== id) { path.moveTo(x, y - step); path.lineTo(x, y); }
      if (j + 1 < ny && ids[(j + 1) * nx + i] !== id) { path.moveTo(x - step, y); path.lineTo(x, y); }
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3; ctx.stroke(path);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke(path);
}
