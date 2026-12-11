// Play-screen input: taps and long-presses on board and tray, pan/pinch/wheel, keyboard, toolbar buttons. What a board
// tap means (near misses included) comes from play/tap-target.ts.
// Long-press (LONG_MS) means "just one bead"; dragging past MOVE_TOL pixels turns a tap into a pan.
import { $, toast } from '../ui/dom.ts';
import { sfx, unlockAudio } from '../platform/audio.ts';
import { haptic, gameHaptics } from '../platform/haptics.ts';
import { P, canvas } from './state.ts';
import { clampView, fitView, zoomAt, centerOnCell } from './view.ts';
import { slotAt, slotColor } from './tray.ts';
import { setSel, selHas } from './selection.ts';
import { wiggle } from './lift.ts';
import { skipWin } from './effects.ts';
import { afterMove, doUndo } from './moves.ts';
import { newSelId } from './flights.ts';
import { kick } from './loop.ts';
import { perfNote } from './perf.ts';
import { tapTarget, trayBandPx, correctsPointer } from './tap-target.ts';
import type { TapTarget } from '../core/tap-resolve.ts';
import type { PlaySel, View } from './state.ts';
import { asCell, cellAt } from '../core/brand.ts';
import type { CellIndex } from '../core/brand.ts';
import { assertNever } from '../core/result.ts';
import { logTrayFull } from './balance-log.ts';

type Point = { x: number; y: number };

/**
 * A gesture in progress. A finger that goes down is a tap (a long press once `long` is set) until it moves too far,
 * then a pan; a second finger makes it a pinch, and lifting one of two turns the pinch back into a pan.
 */
type Gesture =
  /** Down at (sx, sy) at time t0; `timer` fires the long press; `mouse`: a mouse button, not a finger or pen. */
  | { type: 'tap'; sx: number; sy: number; t0: number; long: boolean; timer: ReturnType<typeof setTimeout>;
    mouse: boolean }
  /** Last position and time, and the smoothed velocity (px/s) for the fling when it ends. */
  | { type: 'pan'; lx: number; ly: number; lt: number; vx: number; vy: number }
  /** Finger distance and midpoint, and the view, when the pinch started. */
  | { type: 'pinch'; d0: number; m0: { x: number; y: number }; v0: View };

const LONG_MS = 420, MOVE_TOL = 9;

/** A tap the selection can't be used for: the selection wiggles, with a soft knock and a matching soft tick. */
function errorFx() { wiggle(); sfx.mistake(); haptic.mistake(); }
/** Putting the selection back down. */
function deselect() { setSel(null); sfx.deselect(); haptic.deselect(); }

/** A tap or long-press at screen point (x, y), timed for the performance overlay. */
function handleTap(x: number, y: number, long: boolean, mouse: boolean) {
  const t0 = performance.now();
  tapAt(x, y, long, mouse);
  perfNote('tap', performance.now() - t0);
}

function tapAt(x: number, y: number, long: boolean, mouse: boolean) {
  const g = P.game;
  if (!g) return;
  unlockAudio();
  if (skipWin()) return;
  // A mouse click is precise: it skips tap correction (unless the developer menu forces it).
  const fix = correctsPointer(mouse);
  // Near the tray's top edge, a board selection weighs the holes above against the tray (play/tap-target.ts).
  if (y >= P.tray.y + (fix ? trayBandPx() : 0)) return tapTray(x, y, long);
  if (y < P.boardRect.y) return;
  const t: TapTarget = fix ? tapTarget(x, y, long) : { kind: 'none' };
  switch (t.kind) {
    case 'drop': return dropAt(t.cell, long);
    case 'pick': return pickAt(t.cell, long);
    case 'own': if (long) putDownOne(t.cell); else deselect(); return;
    case 'tray': return tapTray(x, y, long);
    case 'none': break;
    default: assertNever(t);
  }
  // Nothing useful in reach (or tap correction off): the cell under the finger, as it always was.
  if (y >= P.tray.y) return tapTray(x, y, long);
  const v = P.view;
  const bx = Math.floor((x - v.tx) / v.scale), by = Math.floor((y - v.ty) / v.scale);
  if (bx < 0 || by < 0 || bx >= g.w || by >= g.h || !g.target[by * g.w + bx]) {
    if (P.sel) { deselect(); }
    return;
  }
  const i = cellAt(g.w, bx, by);
  const b = g.beads[i];
  if (b) {
    if (g.isLocked(i)) { if (P.sel) { deselect(); } return; }
    if (selHas(i)) { if (long) putDownOne(i); else deselect(); return; }
    return pickAt(i, long);
  }
  // empty hole
  if (!P.sel) return;
  if (!g.canDrop(P.sel, i)) { errorFx(); return; }
  dropAt(i, long);
}

/** Pick up the group of the loose bead in cell i (just that bead on a long press). */
function pickAt(i: CellIndex, long: boolean) {
  // A long press on a bead of the selection's color adds that bead instead of starting over.
  const cur = P.sel;
  const more = long && cur?.src === 'board' ? P.game.addToBoard(cur, i) : null;
  if (more) { setSel(cur?.id === undefined ? more : { ...more, id: cur.id }); return; }
  const sel: PlaySel | null = P.game.selectBoard(i, long);
  if (!sel) return;
  sel.id = newSelId();
  setSel(sel); // the beads rise in waves from here, with their own ticks
}

/** A long press on a lifted bead: just that bead falls back; the rest stay selected. */
function putDownOne(i: CellIndex) {
  const cur = P.sel;
  if (cur?.src !== 'board') return;
  const rest = P.game.removeFromBoard(cur, i);
  if (!rest) { deselect(); return; }
  setSel(cur.id === undefined ? rest : { ...rest, id: cur.id }); sfx.deselect(); haptic.deselect();
}

/** Drop the selection into the empty hole in cell i, filling its region from there (one bead on a long press). */
function dropAt(i: CellIndex, long: boolean) {
  const g = P.game, sel = P.sel;
  if (!sel || !g.canDrop(sel, i)) { errorFx(); return; }
  const res = g.moveToBoard(sel, i, long);
  if (!res) return;
  // remaining selection
  let rest: PlaySel | null = null;
  if (sel.src === 'board') {
    const left = sel.cells.slice(res.rec.k).filter((j) => g.beads[j] === sel.color && !g.isLocked(asCell(j)));
    if (left.length) rest = { ...sel, cells: Int32Array.from(left), depth: null };
  } else {
    const left = Math.min(sel.count - res.rec.k, g.tray[sel.color]!);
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
      logTrayFull(long ? 1 : sel.cells.length, g.trayFree());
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
  if (!hit) { if (P.sel) { deselect(); } return; }
  if (!long && P.sel && P.sel.src === 'tray' && P.sel.color === hit.c) { deselect(); return; }
  const sel: PlaySel | null = g.selectTray(hit.c, long);
  if (!sel) return; // a slot whose beads are already on their way out
  sel.id = newSelId();
  setSel(sel);
  sfx.select();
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
  const pointers = new Map<number, Point>();
  let gest: Gesture | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    P.vel = null; P.viewAnim = null;
    if (pointers.size === 1) {
      const timer = setTimeout(() => {
        if (gest?.type !== 'tap') return;
        gest.long = true; haptic.long(); handleTap(gest.sx, gest.sy, true, gest.mouse);
      }, LONG_MS);
      gest = { type: 'tap', sx: e.clientX, sy: e.clientY, t0: performance.now(), long: false, timer,
        mouse: e.pointerType === 'mouse' };
    } else if (pointers.size === 2) {
      if (gest && gest.type === 'tap') clearTimeout(gest.timer);
      const [a, b] = [...pointers.values()] as [Point, Point];
      gest = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...P.view } };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !gest) return;
    p.x = e.clientX; p.y = e.clientY;
    if (gest.type === 'tap' && !gest.long && Math.hypot(e.clientX - gest.sx, e.clientY - gest.sy) > MOVE_TOL && gest.sy < P.tray.y) {
      clearTimeout(gest.timer); gest = { type: 'pan', lx: gest.sx, ly: gest.sy, lt: gest.t0, vx: 0, vy: 0 };
    }
    if (gest.type === 'pan') {
      const dx = e.clientX - gest.lx, dy = e.clientY - gest.ly, t = performance.now(), dt = Math.max(1, t - gest.lt) / 1000;
      P.view.tx += dx; P.view.ty += dy; clampView();
      gest.vx = gest.vx * 0.6 + (dx / dt) * 0.4; gest.vy = gest.vy * 0.6 + (dy / dt) * 0.4;
      gest.lx = e.clientX; gest.ly = e.clientY; gest.lt = t;
      kick();
    } else if (gest.type === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [Point, Point];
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
    switch (gest.type) {
      case 'tap':
        clearTimeout(gest.timer);
        if (!gest.long && e.type === 'pointerup') handleTap(gest.sx, gest.sy, false, gest.mouse);
        gest = null;
        break;
      case 'pan':
        if (performance.now() - gest.lt < 80 && Math.hypot(gest.vx, gest.vy) > 150) P.vel = { vx: gest.vx, vy: gest.vy };
        gest = null; kick();
        break;
      case 'pinch': {
        const [p] = [...pointers.values()];
        if (pointers.size === 1 && p) gest = { type: 'pan', lx: p.x, ly: p.y, lt: performance.now(), vx: 0, vy: 0 };
        else if (pointers.size === 0) gest = null;
        break;
      }
      default: assertNever(gest);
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
