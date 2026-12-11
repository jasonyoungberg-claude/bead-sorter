// Applying moves on screen: tray refresh, starting flights, color-complete feedback, undo/redo.
// The rules themselves live in core/game.ts; this module only presents their results.
import { $, toast } from '../ui/dom.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { P } from './state.ts';
import { layout, cellCenter, trayShown } from './view.ts';
import { refreshTray, slotPos } from './tray.ts';
import { updateHud } from './hud.ts';
import { setSel } from './selection.ts';
import { kick } from './loop.ts';
import { startMove, onSettled, flushAll } from './flights.ts';
import { startFlash, burst, celebrateWin, skipWin } from './effects.ts';
import { scheduleSave } from './session.ts';
import type { PlaySel } from './state.ts';
import type { MoveResult } from '../core/types.ts';
import { feel } from '../core/feel-tuning.ts';
import { logMove } from './balance-log.ts';

/** Present a committed move (or undo/redo): refresh tray, start its flights, celebrate once its beads have landed,
 * update HUD, save. opts.sel: the selection the move came from (moves from one selection share a flight stream). */
export function afterMove(res: MoveResult, opts: { unlockedLayout?: boolean; sel?: PlaySel } = {}) {
  const g = P.game;
  logMove(g, res);
  refreshTray();
  if (opts.unlockedLayout || res.unlocked || P.tray.shown !== trayShown()) layout();
  startMove(res, opts.sel || null);
  if (res.completed) {
    const c = res.rec.c, k = res.rec.k;
    const last = res.to?.[k - 1];
    const cc = last !== undefined ? cellCenter(last) : { x: g.w / 2, y: g.h / 2 };
    // The win waits for every bead in the air (other colors can still be flying), a color for its own beads.
    const won = g.won;
    onSettled(won ? -1 : c, () => {
      if (P.game !== g) return;
      if (won) { if (g.won) celebrateWin(cc); }
      else {
        // A beat of stillness, then the ripple, chord and click together (all delayed by feel().completePause); new tray
        // slots open a moment later. No toast for the color itself: the ripple says it.
        startFlash(c, cc);
        sfx.complete(); haptic.complete(res.unlocked > 0);
        if (res.unlocked > 0) {
          sfx.unlock();
          const n = res.unlocked;
          setTimeout(() => {
            if (P.game !== g) return;
            const lbl = $('trayLabel'); lbl.classList.add('flash'); setTimeout(() => lbl.classList.remove('flash'), 1200);
            for (let k = g.capacity - n; k < g.capacity; k++) burst(slotPos(k), P.palF.subarray(c * 3, c * 3 + 3), 4);
            kick();
            toast(`+${n} tray slot${n === 1 ? '' : 's'}`, 1600);
          }, (feel().completePause + feel().unlockDelay) * 1000);
        }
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
  skipWin(); // an undo during the win celebration brings the top bar and tray straight back
  sfx.undo(); haptic.undo();
  $('winPanel').classList.remove('show');
  afterMove(res);
}
