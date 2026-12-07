// The current selection (P.sel): its lifted beads (lift.ts) and the HUD.
import { P, renderer } from './state.ts';
import type { PlaySel } from './state.ts';
import { updateHud } from './hud.ts';
import { kick } from './loop.ts';
import { changeLift, LIFTED } from './lift.ts';

/** Make sel the selection. New board cells rise; board cells no longer selected (and not flying) fall back. */
export function setSel(sel: PlaySel | null) {
  const old = P.sel;
  P.sel = sel;
  changeLift(old, sel);
  updateHud();
  kick();
}
/** Is board cell i part of the current board selection? */
export function selHas(i: number) { return P.sel && P.sel.src === 'board' && renderer.flags[i] === LIFTED; }
