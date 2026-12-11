// Screen layout (board area + tray) and the board view transform: fit, clamp, zoom, center.
import { $ } from '../ui/dom.ts';
import { P, canvas, now } from './state.ts';
import { kick } from './loop.ts';
import { protoLayout } from './tray-proto.ts';

let probe: HTMLElement = null!; // measures env(safe-area-inset-bottom)

/** Slots the tray shows: the unlocked ones plus the next locked step, and never fewer than the beads in it. */
export function trayShown() {
  const g = P.game;
  let extra = 0;
  if (g.doneColors < g.colorCount && g.capacity < g.maxCap) extra = Math.min(g.step, g.maxCap - g.capacity);
  // Infinite tray (developer rule): every bead plus free room, in steps of 8 so the layout doesn't change every move.
  if (g.rules.infiniteTray) return Math.max(g.capacity + extra, Math.ceil((g.trayCount + 1) / 8) * 8);
  return Math.max(g.capacity + extra, g.trayCount);
}

export function layout() {
  if (!P.game) return;
  const g = P.game;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const top = document.querySelector<HTMLElement>('.topbar')!.offsetHeight;
  const sb = probe.offsetHeight;
  const shown = trayShown();
  const maxH = Math.max(80, H * 0.24);
  let s = 42, cols, rows;
  const minS = g.rules.infiniteTray ? 6 : 14;
  for (;;) {
    cols = Math.max(1, Math.floor((W - 20) / s));
    rows = Math.ceil(shown / cols);
    if (rows * s <= maxH || s <= minS) break;
    s -= 2;
  }
  // An infinite tray stops growing at its height; beads past the last slot aren't drawn (tray.ts slotPos).
  if (g.rules.infiniteTray) rows = Math.min(rows, Math.max(1, Math.floor(maxH / s)));
  const labelH = 22, pad = 6;
  let ex = 0;
  if (g.doneColors < g.colorCount && g.capacity < g.maxCap) ex = Math.min(g.step, g.maxCap - g.capacity);
  const pl = protoLayout(W, maxH, shown, g.capacity, ex);
  if (pl) { s = pl.s; cols = pl.cols; rows = pl.rows; }
  const bodyH = pl && 'bodyH' in pl ? pl.bodyH! : pl && 'tileH' in pl ? pl.barH! + rows * pl.tileH! : rows * s;
  const trayH = labelH + bodyH + pad * 2 + sb;
  P.tray = { y: H - trayH, h: trayH, s, cols, rows, ox: (W - cols * s) / 2, oy: H - trayH + labelH + pad, shown };
  P.boardRect = { x: 0, y: top, w: W, h: Math.max(10, H - trayH - top) };
  $('trayLabel').style.top = (P.tray.y + 5) + 'px';
  $('selBadge').style.top = (P.tray.y + 3) + 'px';
  clampView();
  P.dirtyFrame = true;
}

function fitScale() {
  const r = P.boardRect, g = P.game;
  return Math.min((r.w - 16) / g.w, (r.h - 16) / g.h);
}
export function fitView(animate: boolean, dur = 0.35) {
  const r = P.boardRect, g = P.game;
  const s = fitScale();
  P.minScale = Math.min(s * 0.6, 4);
  P.maxScale = Math.max(s * 1.5, 110);
  const to = { scale: s, tx: r.x + (r.w - g.w * s) / 2, ty: r.y + (r.h - g.h * s) / 2 };
  if (animate) P.viewAnim = { from: { ...P.view }, to, t0: now(), dur };
  else P.view = to;
  kick();
}
export function clampView() {
  const v = P.view, r = P.boardRect, g = P.game;
  if (!g) return;
  const bw = g.w * v.scale, bh = g.h * v.scale, m = 60;
  v.tx = Math.min(r.x + r.w - Math.min(m, bw), Math.max(r.x + Math.min(m, bw) - bw, v.tx));
  v.ty = Math.min(r.y + r.h - Math.min(m, bh), Math.max(r.y + Math.min(m, bh) - bh, v.ty));
}
export function zoomAt(x: number, y: number, factor: number) {
  const v = P.view;
  const ns = Math.min(P.maxScale, Math.max(P.minScale, v.scale * factor));
  const k = ns / v.scale;
  v.tx = x - (x - v.tx) * k; v.ty = y - (y - v.ty) * k; v.scale = ns;
  clampView(); kick();
}
export function centerOnCell(i: number, minScale: number) {
  const g = P.game, r = P.boardRect;
  const x = i % g.w + 0.5, y = Math.floor(i / g.w) + 0.5;
  const s = Math.max(P.view.scale, Math.min(minScale, P.maxScale));
  P.viewAnim = { from: { ...P.view }, to: { scale: s, tx: r.x + r.w / 2 - x * s, ty: r.y + r.h / 2 - y * s }, t0: now(), dur: 0.4 };
  kick();
}

/** Board cell index → board coordinates of its center (in cells). */
export function cellCenter(i: number) { const w = P.game.w; return { x: i % w + 0.5, y: Math.floor(i / w) + 0.5 }; }
/** Board coordinates → screen pixels. */
export function boardToScreen(bx: number, by: number) { const v = P.view; return { x: v.tx + bx * v.scale, y: v.ty + by * v.scale }; }

export function initView() {
  probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;bottom:0;height:env(safe-area-inset-bottom,0px);width:1px;pointer-events:none;visibility:hidden';
  document.body.appendChild(probe);
  window.addEventListener('resize', () => { layout(); kick(); });
}
