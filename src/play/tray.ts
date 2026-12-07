// Tray model: which color sits in which slot, and slot ↔ screen position math.
import { P } from './state.ts';
import { outgoingCount } from './flights.ts';
import { asColor } from '../core/brand.ts';
import type { TrayEntry } from './state.ts';

/** Rebuild P.trayList ([[color, count], ...] in color order) from the game's tray counts. Beads a move has taken
 * but that haven't taken off yet stay listed, first in their color (see flights.ts). */
export function refreshTray() {
  const g = P.game;
  const list: TrayEntry[] = [];
  for (let c = 1; c <= g.n; c++) { const k = g.tray[c]! + outgoingCount(c); if (k) list.push([asColor(c), k]); }
  P.trayList = list;
}
/** Slot index of the ord-th bead of color c in a given tray list. */
export function slotOf(list: TrayEntry[], c: number, ord: number) {
  let k = 0;
  for (const [cc, cnt] of list) { if (cc === c) return k + ord; k += cnt; }
  return k + ord;
}
/** Screen center of slot k. Slots past the last row (only an infinite tray has them) sit on the last slot. */
export function slotPos(k: number) {
  const t = P.tray;
  k = Math.min(k, t.cols * t.rows - 1);
  return { x: t.ox + (k % t.cols) * t.s + t.s / 2, y: t.oy + Math.floor(k / t.cols) * t.s + t.s / 2 };
}
/** Slot index under a screen point, or -1. */
export function slotAt(x: number, y: number) {
  const t = P.tray;
  const col = Math.floor((x - t.ox) / t.s), row = Math.floor((y - t.oy) / t.s);
  if (col < 0 || col >= t.cols || row < 0 || row >= t.rows) return -1;
  return row * t.cols + col;
}
/** Color and ordinal of the bead in slot k, or null for an empty slot. */
export function slotColor(k: number) {
  let acc = 0;
  for (const [c, cnt] of P.trayList) { if (k < acc + cnt) return { c, ord: k - acc }; acc += cnt; }
  return null;
}
