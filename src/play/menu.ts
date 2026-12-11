// The ⋯ menu on the play screen: Reset progress once the open picture has a move (session.ts askResetLevel asks and
// offers Undo), Reshuffle before the first move in developer mode (a new random seed; no question, no Undo), and
// Settings, so they don't need a trip to the levels. Players never reshuffle: every level starts from one fixed seed.
// A balancing test game also has Feedback (ui/balance.ts) and never reshuffles.
import { $ } from '../ui/dom.ts';
import { devActive } from '../ui/dev.ts';
import { askResetLevel, reshuffleLevel, resetTier } from './session.ts';
import { P } from './state.ts';
import { askFeedback } from '../ui/balance.ts';

const menu = () => $('playMenu');
export const closePlayMenu = () => menu().classList.remove('open');

export function initPlayMenu() {
  $('playMore').addEventListener('click', (e) => {
    e.stopPropagation();
    const moved = !!(P.game && P.game.moves);
    menu().querySelector<HTMLButtonElement>('[data-a=reset]')!.hidden = !moved;
    menu().querySelector<HTMLButtonElement>('[data-a=reshuffle]')!.hidden = moved || !devActive() || !!P.meta?.balance;
    menu().querySelector<HTMLButtonElement>('[data-a=feedback]')!.hidden = !P.meta?.balance;
    menu().classList.toggle('open');
  });
  menu().addEventListener('click', async (e) => {
    e.stopPropagation();
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-a]');
    if (!btn) return;
    if (btn.dataset['a'] === 'settings') {
      closePlayMenu();
      $('settingsBtn').click(); // the menu's own Settings button: settings.ts and graphics.ts both listen to it
    } else if (btn.dataset['a'] === 'feedback') {
      closePlayMenu();
      askFeedback(false);
    } else if (btn.dataset['a'] === 'reshuffle') {
      closePlayMenu();
      reshuffleLevel();
    } else if (btn.dataset['a'] === 'reset') {
      // Asks inline in the menu (Debug boards, PR builds) or in a popover by the ⋯ button, which the menu then leaves.
      if (resetTier() !== 1) closePlayMenu();
      if (await askResetLevel(btn, { anchor: $('playMore') })) closePlayMenu();
    }
  });
  document.addEventListener('click', closePlayMenu); // a tap anywhere else closes it
}
