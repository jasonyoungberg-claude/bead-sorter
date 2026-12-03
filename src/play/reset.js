// Reset button on the play screen: reset progress on the open picture (asks first once a move was made; see
// session.js askResetLevel for the confirmation and the Undo).
import { $ } from '../ui/dom.js';
import { askResetLevel } from './session.js';

export function initReset() {
  $('resetBtn').addEventListener('click', (e) => askResetLevel(e.currentTarget));
}
