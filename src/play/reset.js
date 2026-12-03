// Start-over button on the play screen: reshuffles the open picture, asking first once the player has made a move.
import { $ } from '../ui/dom.js';
import { P } from './state.js';
import { resetLevel } from './session.js';

const dialog = () => $('resetConfirm');
export const isResetOpen = () => dialog().classList.contains('show');
export function closeReset() { dialog().classList.remove('show'); }

export function initReset() {
  $('resetBtn').addEventListener('click', () => {
    if (!P.game) return;
    if (!P.game.moves) resetLevel(); // nothing to lose yet
    else dialog().classList.add('show');
  });
  $('resetOk').addEventListener('click', () => { closeReset(); resetLevel(); });
  $('resetCancel').addEventListener('click', closeReset);
  dialog().addEventListener('click', (e) => { if (e.target === dialog()) closeReset(); });
}
