// The open folder's sort switch: Default, Name, Colors, Beads or Completion (core/folders.ts BOARD_SORTS), and
// Reverse for all but Default. Kept in the settings.
import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';
import { renderLibrary } from './library.ts';
import { BOARD_SORTS, isBoardSort } from '../core/folders.ts';

const ICON_CHECK = '<svg viewBox="0 0 24 24" data-lucide="check"><path d="M20 6 9 17l-5-5"/></svg>';

/** The chosen board order (a BOARD_SORTS key); older or broken settings get the default. */
export const boardSort = () => (isBoardSort(settings.boardSort) ? settings.boardSort : 'default');
/** Whether the chosen order is reversed (never for the default order). */
export const boardSortReverse = () => boardSort() !== 'default' && settings.boardSortReverse === true;

export function setBoardSort(key: string | undefined, reverse = boardSortReverse()) {
  if (!isBoardSort(key)) return;
  settings.boardSort = key;
  settings.boardSortReverse = key !== 'default' && !!reverse;
  saveSettings();
  renderLibrary();
}

export const closeSortMenu = () => $('sortMenu').classList.remove('open');

/** Show the chosen sort on the button (highlighted when it isn't the default). Called by renderFolderBar. */
export function renderSortButton() {
  const s = BOARD_SORTS.find((x) => x.key === boardSort())!, rev = boardSortReverse();
  $('sortBtn').classList.toggle('on', s.key !== 'default');
  $('sortBtn').classList.toggle('rev', rev);
  $('sortBtn').title = `Sort pictures: ${s.label}${rev ? ', reversed' : ''}`;
  closeSortMenu();
}

function menuHtml() {
  const cur = boardSort(), rev = boardSortReverse();
  const opt = (attr: string, on: boolean, label: string) => `<button ${attr} class="${on ? 'on' : ''}">${on ? ICON_CHECK : ''}<span>${label}</span></button>`;
  return '<div class="menu-label">Sort by</div>' + BOARD_SORTS.map((s) => opt(`data-sort="${s.key}"`, s.key === cur, s.label)).join('') +
    (cur === 'default' ? '' : '<div class="menu-sep"></div>' + opt('data-reverse', rev, 'Reverse order'));
}

export function initBoardSort() {
  const menu = $('sortMenu');
  $('sortBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !menu.classList.contains('open');
    document.querySelectorAll('.card .menu.open, .fcard .menu.open, #folderMenu.open').forEach((x) => x.classList.remove('open'));
    if (open) { menu.innerHTML = menuHtml(); menu.classList.add('open'); } else closeSortMenu();
  });
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = (e.target as Element).closest('button');
    if (!b) return;
    closeSortMenu();
    if (b.hasAttribute('data-reverse')) setBoardSort(boardSort(), !boardSortReverse());
    else setBoardSort(b.dataset.sort);
  });
  document.addEventListener('click', closeSortMenu);
}
