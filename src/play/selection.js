// The current selection (P.sel): its lifted beads (lift.js) and the HUD.
import { P, renderer } from './state.js';
import { updateHud } from './hud.js';
import { kick } from './loop.js';
import { changeLift, LIFTED } from './lift.js';

/** Make sel the selection. New board cells rise; board cells no longer selected (and not flying) fall back. */
export function setSel(sel) {
  const old = P.sel;
  P.sel = sel;
  changeLift(old, sel);
  updateHud();
  kick();
}
/** Is board cell i part of the current board selection? */
export function selHas(i) { return P.sel && P.sel.src === 'board' && renderer.flags[i] === LIFTED; }
