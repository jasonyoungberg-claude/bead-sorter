// Play-screen input: taps and long-presses on board and tray, pan/pinch/wheel, keyboard, toolbar buttons.
// Long-press (LONG_MS) means "just one bead"; dragging past MOVE_TOL pixels turns a tap into a pan.
import { $, toast } from '../ui/dom.ts';
import { sfx, unlockAudio } from '../platform/audio.ts';
import { haptic, gameHaptics } from '../platform/haptics.ts';
import { P, canvas } from './state.ts';
import { clampView, fitView, zoomAt, centerOnCell } from './view.ts';
import { slotAt, slotColor } from './tray.ts';
import { setSel, selHas } from './selection.ts';
import { afterMove, doUndo } from './moves.ts';
import { newSelId } from './flights.ts';
import { kick } from './loop.ts';
import { perfNote } from './perf.ts';
import type { PlaySel, View } from './state.ts';
import { asCell, cellAt } from '../core/brand.ts';

/** A gesture in progress. Stage 1 keeps one loose shape; a tap turns into a pan in place. */
interface Gesture {
  type: 'tap' | 'pan' | 'pinch'; sx: number; sy: number; lx: number; ly: number; lt: number; vx: number; vy: number;
  long: boolean; timer: ReturnType<typeof setTimeout>; d0: number; m0: { x: number; y: number }; v0: View;
}

const LONG_MS = 420, MOVE_TOL = 9;

function errorFx() { sfx.error(); haptic.error(); }

/** A tap or long-press at screen point (x, y), timed for the performance overlay. */
function handleTap(x: number, y: number, long: boolean) {
  const t0 = performance.now();
  tapAt(x, y, long);
  perfNote('tap', performance.now() - t0);
}

function tapAt(x: number, y: number, long: boolean) {
  const g = P.game;
  if (!g) return;
  unlockAudio();
  if (y >= P.tray.y) return tapTray(x, y, long);
  if (y < P.boardRect.y) return;
  const v = P.view;
  const bx = Math.floor((x - v.tx) / v.scale), by = Math.floor((y - v.ty) / v.scale);
  if (bx < 0 || by < 0 || bx >= g.w || by >= g.h || !g.target[by * g.w + bx]) {
    if (P.sel) { setSel(null); sfx.deselect(); }
    return;
  }
  const i = cellAt(g.w, bx, by);
  const b = g.beads[i];
  if (b) {
    if (g.isLocked(i)) { if (P.sel) { setSel(null); sfx.deselect(); } return; }
    if (!long && selHas(i)) { setSel(null); sfx.deselect(); return; }
    const sel: PlaySel | null = g.selectBoard(i, long);
    if (!sel) return;
    sel.id = newSelId();
    setSel(sel); // the beads rise in waves from here, with their own ticks
    return;
  }
  // empty hole
  if (!P.sel) return;
  if (!g.canDrop(P.sel, i)) { errorFx(); return; }
  const sel = P.sel;
  const res = g.moveToBoard(sel, i, long);
  if (!res) return;
  // remaining selection
  let rest: PlaySel | null = null;
  if (sel.src === 'board') {
    const left = sel.cells.slice(res.rec.k).filter((j) => g.beads[j] === sel.color && !g.isLocked(asCell(j)));
    if (left.length) rest = { ...sel, cells: Int32Array.from(left), depth: null };
  } else {
    const left = Math.min(sel.count - res.rec.k, g.tray[sel.color]);
    if (left > 0) rest = { ...sel, count: left };
  }
  // The moved beads wait lifted for their turn to fly; the rest stay selected until the next move or a deselect.
  afterMove(res, { sel });
  setSel(rest);
}

function tapTray(x: number, y: number, long: boolean) {
  const g = P.game;
  if (P.sel && P.sel.src === 'board') {
    const sel = P.sel;
    const res = g.moveToTray(sel, long);
    if (!res) return;
    if (res.full) {
      errorFx();
      toast(g.capacity < g.maxCap ? 'Tray is full. Finish a color to unlock more slots' : 'Tray is full', 2000);
      return;
    }
    const left = sel.cells.slice(res.rec.k);
    afterMove(res, { sel });
    setSel(left.length ? { ...sel, cells: left, depth: null } : null);
    return;
  }
  const k = slotAt(x, y);
  const hit = k >= 0 && k < g.trayCount ? slotColor(k) : null;
  if (!hit) { if (P.sel) { setSel(null); sfx.deselect(); } return; }
  if (!long && P.sel && P.sel.src === 'tray' && P.sel.color === hit.c) { setSel(null); sfx.deselect(); return; }
  const sel: PlaySel | null = g.selectTray(hit.c, long);
  if (!sel) return; // a slot whose beads are already on their way out
  sel.id = newSelId();
  setSel(sel);
  sfx.select(sel.count);
  if (!long) haptic.tap();
}

function initToolbar() {
  $('undoBtn').addEventListener('click', () => { unlockAudio(); doUndo(false); });
  $('redoBtn').addEventListener('click', () => { unlockAudio(); doUndo(true); });
  $('fitBtn').addEventListener('click', () => fitView(true));
  $('findBtn').addEventListener('click', () => {
    const g = P.game;
    if (!g || !P.sel) return;
    const i = g.findEmpty(P.sel.color, P.findCursor);
    if (i === null) { toast('No empty holes for this color'); return; }
    P.findCursor = asCell(i + 1);
    centerOnCell(i, 28);
  });
  window.addEventListener('keydown', (e) => {
    if (!P.game) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); doUndo(e.shiftKey); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doUndo(true); }
    else if (k === 'escape') setSel(null);
    else if (k === '0') fitView(true);
  });
}

function initPointer() {
  const pointers = new Map<number, { x: number; y: number }>();
  let gest: Gesture | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    P.vel = null; P.viewAnim = null;
    if (pointers.size === 1) {
      gest = { type: 'tap', sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, long: false } as Gesture;
      gest.timer = setTimeout(() => {
        if (gest && gest.type === 'tap') { gest.long = true; haptic.long(); handleTap(gest.sx, gest.sy, true); }
      }, LONG_MS);
    } else if (pointers.size === 2) {
      if (gest) clearTimeout(gest.timer);
      const [a, b] = [...pointers.values()];
      gest = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...P.view } } as Gesture;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !gest) return;
    p.x = e.clientX; p.y = e.clientY;
    if (gest.type === 'tap' && !gest.long && Math.hypot(e.clientX - gest.sx, e.clientY - gest.sy) > MOVE_TOL && gest.sy < P.tray.y) {
      clearTimeout(gest.timer); gest.type = 'pan';
    }
    if (gest.type === 'pan') {
      const dx = e.clientX - gest.lx, dy = e.clientY - gest.ly, t = performance.now(), dt = Math.max(1, t - gest.lt) / 1000;
      P.view.tx += dx; P.view.ty += dy; clampView();
      gest.vx = gest.vx * 0.6 + (dx / dt) * 0.4; gest.vy = gest.vy * 0.6 + (dy / dt) * 0.4;
      gest.lx = e.clientX; gest.ly = e.clientY; gest.lt = t;
      kick();
    } else if (gest.type === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const v0 = gest.v0;
      const ns = Math.min(P.maxScale, Math.max(P.minScale, v0.scale * d / gest.d0));
      const bx = (gest.m0.x - v0.tx) / v0.scale, by = (gest.m0.y - v0.ty) / v0.scale;
      P.view = { scale: ns, tx: m.x - bx * ns, ty: m.y - by * ns };
      clampView(); kick();
    }
  });
  function endPointer(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!gest) return;
    if (gest.type === 'tap') {
      clearTimeout(gest.timer);
      if (!gest.long && e.type === 'pointerup') handleTap(gest.sx, gest.sy, false);
      gest = null;
    } else if (gest.type === 'pan') {
      if (performance.now() - gest.lt < 80 && Math.hypot(gest.vx, gest.vy) > 150) P.vel = { vx: gest.vx, vy: gest.vy };
      gest = null; kick();
    } else if (gest.type === 'pinch') {
      if (pointers.size === 1) {
        const [p] = [...pointers.values()];
        gest = { type: 'pan', lx: p.x, ly: p.y, lt: performance.now(), vx: 0, vy: 0 } as Gesture;
      } else if (pointers.size === 0) gest = null;
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!P.game) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (e.ctrlKey || Math.abs(dy) >= 40 || !e.deltaX) zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)));
    else { P.view.tx -= e.deltaX; P.view.ty -= dy; clampView(); kick(); }
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Selecting beads: when the game plays its own long-press haptic, cancel the browser's long-press gesture (and its
  // buzz) on the board. This is the only place the system long-press is blocked.
  canvas.addEventListener('touchstart', (e) => { if (gameHaptics()) e.preventDefault(); }, { passive: false });
}

export function initInput() {
  initToolbar();
  initPointer();
}
