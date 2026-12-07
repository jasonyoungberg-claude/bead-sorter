// The ⋯ menu on the play screen: Reset progress on the open picture (session.ts askResetLevel asks and offers Undo),
// or Reshuffle before the first move (no question, no Undo), and Settings, so they don't need a trip to the levels.
import { $ } from '../ui/dom.ts';
import { askResetLevel, resetTier } from './session.ts';
import { P } from './state.ts';

const menu = () => $('playMenu');
export const closePlayMenu = () => menu().classList.remove('open');

export function initPlayMenu() {
  $('playMore').addEventListener('click', (e) => {
    e.stopPropagation();
    menu().querySelector('[data-a=reset]')!.textContent = P.game && P.game.moves ? 'Reset progress' : 'Reshuffle';
    menu().classList.toggle('open');
  });
  menu().addEventListener('click', async (e) => {
    e.stopPropagation();
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-a]');
    if (!btn) return;
    if (btn.dataset['a'] === 'settings') {
      closePlayMenu();
      $('settingsBtn').click(); // the menu's own Settings button: settings.ts and graphics.ts both listen to it
    } else if (btn.dataset['a'] === 'reset') {
      // Asks inline in the menu (Debug boards, PR builds) or in a popover by the ⋯ button, which the menu then leaves.
      if (!(P.game && P.game.moves && resetTier() === 1)) closePlayMenu();
      if (await askResetLevel(btn, { anchor: $('playMore') })) closePlayMenu();
    }
  });
  document.addEventListener('click', closePlayMenu); // a tap anywhere else closes it
}
