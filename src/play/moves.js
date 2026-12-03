// Applying moves on screen: tray refresh, starting flights, color-complete feedback, undo/redo.
// The rules themselves live in core/game.js; this module only presents their results.
import { $, toast } from '../ui/dom.js';
import { sfx } from '../platform/audio.js';
import { haptic } from '../platform/haptics.js';
import { P } from './state.js';
import { layout, cellCenter, trayShown } from './view.js';
import { refreshTray, slotPos } from './tray.js';
import { updateHud } from './hud.js';
import { setSel } from './selection.js';
import { kick } from './loop.js';
import { startMove, onSettled, flushAll } from './flights.js';
import { startFlash, burst, celebrateWin } from './effects.js';
import { scheduleSave } from './session.js';

/** Present a committed move (or undo/redo): refresh tray, start its flights, celebrate once its beads have landed,
 * update HUD, save. opts.sel: the selection the move came from (moves from one selection share a flight stream). */
export function afterMove(res, opts = {}) {
  const g = P.game;
  refreshTray();
  if (opts.unlockedLayout || res.unlocked || P.tray.shown !== trayShown()) layout();
  startMove(res, opts.sel || null);
  if (res.completed) {
    const c = res.rec.c, k = res.rec.k;
    const cc = res.to ? cellCenter(res.to[k - 1]) : { x: g.w / 2, y: g.h / 2 };
    onSettled(c, () => {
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
    });
  }
  if (res.unlocked < 0) layout();
  updateHud();
  scheduleSave();
  kick();
}

export function doUndo(redo = false) {
  const g = P.game;
  if (!g) return;
  setSel(null);
  flushAll(); // land everything still moving, so the undo starts from the board as the game sees it
  const res = redo ? g.redo() : g.undo();
  if (!res) return;
  sfx.undo();
  $('winPanel').classList.remove('show');
  afterMove(res);
}
