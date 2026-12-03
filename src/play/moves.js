// Applying moves on screen: bead flight animations, tray refresh, color-complete feedback, undo/redo.
// The rules themselves live in core/game.js; this module only presents their results.
import { $, toast } from '../ui/dom.js';
import { sfx } from '../platform/audio.js';
import { haptic } from '../platform/haptics.js';
import { P, renderer, now } from './state.js';
import { layout, cellCenter, boardToScreen } from './view.js';
import { refreshTray, slotOf, slotPos } from './tray.js';
import { updateHud } from './hud.js';
import { setSel } from './selection.js';
import { kick, setArrival } from './loop.js';
import { startFlash, burst, celebrateWin } from './effects.js';
import { scheduleSave } from './session.js';

/** Animate a move. res = result from game (rec, from, to); trayFromFirst picks which tray ordinals leave. */
function animateMove(res, oldList, trayFromFirst) {
  const g = P.game, r = renderer, { rec, from, to } = res;
  const c = rec.c, k = rec.k;
  const t = now();
  const many = k > 2500;
  const stagger = Math.min(0.03, 0.55 / Math.max(1, k));
  const delays = [];
  let srcTrayStart = 0;
  if (!from) {
    const oldCount = (oldList.find((e) => e[0] === c) || [c, 0])[1];
    srcTrayStart = trayFromFirst ? 0 : oldCount - k;
  }
  const newCount = g.tray[c];
  let lastArrival = t, lastCell = -1;
  for (let i = 0; i < k; i++) {
    const delay = i * stagger;
    let src;
    if (from) { const cc = cellCenter(from[i]); src = { kind: 'b', x: cc.x, y: cc.y }; r.setBead(from[i], 0); r.setFlag(from[i], 0); setArrival(from[i], 0); }
    else { const p = slotPos(slotOf(oldList, c, srcTrayStart + i)); src = { kind: 's', x: p.x, y: p.y }; }
    let dst;
    if (to) { const cc = cellCenter(to[i]); dst = { kind: 'b', x: cc.x, y: cc.y, i: to[i] }; }
    else dst = { kind: 't', ord: newCount - k + i };
    const sp = src.kind === 'b' ? boardToScreen(src.x, src.y) : src;
    const dp = dst.kind === 'b' ? boardToScreen(dst.x, dst.y) : slotPos(slotOf(P.trayList, c, dst.ord));
    const dist = Math.hypot(dp.x - sp.x, dp.y - sp.y);
    const dur = many ? 0.25 : 0.26 + 0.16 * Math.min(1, dist / 500);
    const arrive = t + delay + dur;
    if (to) { r.setBead(to[i], c); setArrival(to[i], arrive); lastCell = to[i]; }
    else P.pending[c]++;
    if (arrive > lastArrival) lastArrival = arrive;
    delays.push(delay + dur);
    if (!many || i < 400) P.flights.push({ c, src, dst, t0: t + delay, dur });
    else if (!to) P.pending[c]--; // no sprite: tray bead just appears
  }
  sfx.land(delays, !to);
  haptic.land(delays);
  return { lastArrival, lastCell };
}

/** Present a committed move (or undo/redo): refresh tray, animate, celebrate, update HUD, save. */
export function afterMove(res, oldList, opts = {}) {
  const g = P.game;
  refreshTray();
  if (opts.unlockedLayout || res.unlocked) layout();
  const { lastArrival, lastCell } = animateMove(res, oldList, opts.trayFromFirst);
  const delayMs = Math.max(0, (lastArrival - now()) * 1000);
  if (res.completed) {
    const c = res.rec.c;
    const cc = lastCell >= 0 ? cellCenter(lastCell) : { x: g.w / 2, y: g.h / 2 };
    setTimeout(() => {
      if (P.game !== g) return;
      if (g.won) celebrateWin(cc);
      else {
        startFlash(c, cc);
        sfx.complete(); haptic.complete(res.unlocked > 0);
        if (res.unlocked > 0) {
          sfx.unlock();
          const lbl = $('trayLabel'); lbl.classList.add('flash'); setTimeout(() => lbl.classList.remove('flash'), 1200);
          for (let k = g.capacity - res.unlocked; k < g.capacity; k++) burst(slotPos(k), P.palF.subarray(c * 3, c * 3 + 3), 6);
          toast(`Color complete! +${res.unlocked} tray slots`, 1800);
        } else toast('Color complete!', 1400);
      }
    }, delayMs);
  }
  if (res.unlocked < 0) layout();
  updateHud();
  scheduleSave();
  kick();
}

export function doUndo(redo = false) {
  const g = P.game;
  if (!g) return;
  const oldList = P.trayList;
  setSel(null);
  const res = redo ? g.redo() : g.undo();
  if (!res) return;
  sfx.undo();
  $('winPanel').classList.remove('show');
  afterMove(res, oldList, { trayFromFirst: false });
}
