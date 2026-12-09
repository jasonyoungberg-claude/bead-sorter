// What a tap on the board means (core/tap-resolve.ts) from its screen point, and the developer overlay that shows how
// each tap was decided (Developer menu → Tap correction → Show tap decisions).
import { $ } from '../ui/dom.ts';
import { tapTuning, showTapDecisions, correctMouseClicks } from '../ui/dev-tap.ts';
import { resolveTap } from '../core/tap-resolve.ts';
import type { TapDecision, TapOption, TapTarget } from '../core/tap-resolve.ts';
import { P } from './state.ts';
import { selHas } from './selection.ts';
import { boardToScreen, cellCenter } from './view.ts';

/** Whether a tap gets tap correction: touch and pen always, a mouse click only when the developer menu forces it
 * (a cursor is precise, and correcting it would only surprise). */
export function correctsPointer(mouse: boolean) { return !mouse || correctMouseClicks(); }

/** How far into the tray a tap still weighs the board's holes against the tray, in CSS px (0: none). */
export function trayBandPx() {
  const t = tapTuning();
  return t.enabled && P.sel?.src === 'board' ? t.reachMm / t.mmPerPx : 0;
}

/** How a tap at screen point (x, y) would be decided now (also used by play/tap-map.ts). */
export function decideAt(x: number, y: number, long = false): TapDecision {
  const t = tapTuning(), v = P.view, sel = P.sel;
  return resolveTap(P.game, {
    u: (x - v.tx) / v.scale, v: (y - v.ty) / v.scale, cellMm: v.scale * t.mmPerPx, sel,
    inSel: (i) => selHas(i) === true,
    trayMm: sel?.src === 'board' ? (P.tray.y - y) * t.mmPerPx : null, long,
  }, t);
}

/** The target of a tap at screen point (x, y). */
export function tapTarget(x: number, y: number, long: boolean): TapTarget {
  const d = decideAt(x, y, long);
  if (showTapDecisions()) showDecision(x, y, d, long);
  return d.target;
}

let overlay: HTMLElement | null = null, timer = 0;

/** Where a target sits on screen (a cell's center and size, or the tray's top edge under the touch). */
function targetBox(t: TapOption['target'], x: number) {
  if (t.kind === 'tray') return { x, y: P.tray.y, r: 14 };
  const c = cellCenter(t.cell), p = boardToScreen(c.x, c.y);
  return { ...p, r: Math.max(7, P.view.scale * 0.6) };
}
const name = (t: TapTarget, long: boolean) => {
  const sel = P.sel;
  if (t.kind === 'pick' && sel) {
    return long && sel.src === 'board' && P.game.beads[t.cell] === sel.color ? 'add' : 'switch';
  }
  return t.kind === 'own' ? (long ? 'put one down' : 'put down') : t.kind;
};

/** Mark the touch and the chosen target, and list the options with their scores, for 4 s. */
function showDecision(x: number, y: number, d: TapDecision, long: boolean) {
  if (!overlay) { overlay = document.createElement('div'); overlay.className = 'tap-debug'; $('play').appendChild(overlay); }
  const parts = [`<div class="tap-dot" style="left:${x}px;top:${y}px"></div>`];
  if (d.target.kind !== 'none') {
    const b = targetBox(d.target, x);
    const box = `left:${b.x - b.r}px;top:${b.y - b.r}px;width:${2 * b.r}px;height:${2 * b.r}px`;
    parts.push(`<div class="tap-ring" style="${box}"></div>`);
  }
  const lines = [`${name(d.target, long)} (${d.how}${long ? ', long press' : ''})`,
    `bead ${(P.view.scale * tapTuning().mmPerPx).toFixed(2)} mm`];
  for (const o of d.options.slice(0, 6)) {
    const score = `${o.score.toFixed(3)} = ${o.prior.toFixed(2)} × ${o.closeness.toFixed(2)}`;
    lines.push(`${name(o.target, long).padEnd(12)} ${score}`);
  }
  const text = document.createElement('div');
  text.className = 'tap-text';
  text.textContent = lines.join('\n');
  overlay.innerHTML = parts.join('');
  overlay.appendChild(text);
  overlay.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => { if (overlay) overlay.hidden = true; }, 4000);
}
