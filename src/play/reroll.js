// Reroll menu on the play screen: start the open picture over with a new layout from core/level.js LAYOUTS.
import { $ } from '../ui/dom.js';
import { settings, saveSettings } from '../ui/settings.js';
import { P } from './state.js';
import { rerollLevel } from './session.js';

/** One line on each layout, under its name (names come from the settings menu's options). */
const ABOUT = {
  groups: 'Each group of same-color holes starts with one other color',
  patches: 'Like groups, but big groups are cut into patches',
  swap: 'Every group of a color gets the same other color',
  clumpy: 'Blobs of color that ignore the picture',
  scattered: 'Beads placed at random',
};

const menu = () => $('rerollMenu');
export const isRerollOpen = () => menu().classList.contains('show');
export function closeReroll() { menu().classList.remove('show'); }

function render() {
  const list = $('rerollList');
  list.textContent = '';
  for (const opt of $('optLayout').options) {
    const b = document.createElement('button');
    b.className = 'btn' + (opt.value === P.layout ? ' current' : '');
    b.dataset.layout = opt.value;
    b.append(opt.textContent);
    if (ABOUT[opt.value]) { const s = document.createElement('small'); s.textContent = ABOUT[opt.value]; b.append(s); }
    list.append(b);
  }
}

export function initReroll() {
  $('backBtn').addEventListener('click', closeReroll);
  $('rerollBtn').addEventListener('click', () => {
    if (isRerollOpen()) return closeReroll();
    render();
    menu().classList.add('show');
  });
  $('rerollList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-layout]');
    if (!b || !P.game) return;
    // The picked layout also becomes the one for new games, so comparing layouts and playing stay in step.
    settings.layout = b.dataset.layout; saveSettings();
    rerollLevel(b.dataset.layout);
    render();
  });
  // Any press outside the menu closes it (and is swallowed, so it doesn't also move beads).
  document.addEventListener('pointerdown', (e) => {
    if (!isRerollOpen() || menu().contains(e.target) || $('rerollBtn').contains(e.target)) return;
    closeReroll();
    if (e.target.id === 'gl') { e.stopPropagation(); e.preventDefault(); }
  }, true);
}
