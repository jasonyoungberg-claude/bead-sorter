// The current selection (P.sel) and its highlight flags in the renderer.
import { P, renderer } from './state.js';
import { updateHud } from './hud.js';
import { kick } from './loop.js';

export function setSel(sel) {
  const r = renderer, old = P.sel;
  if (old && old.src === 'board') for (const i of old.cells) r.setFlag(i, 0);
  P.sel = sel;
  if (sel && sel.src === 'board') for (const i of sel.cells) r.setFlag(i, 1);
  updateHud();
  kick();
}
/** Is board cell i part of the current board selection? */
export function selHas(i) { return P.sel && P.sel.src === 'board' && renderer.flags[i] === 1; }
