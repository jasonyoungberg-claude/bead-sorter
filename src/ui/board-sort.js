// The open folder's sort switch: Default, Name, Colors or Beads (core/folders.js BOARD_SORTS), kept in the settings.
import { $ } from './dom.js';
import { settings, saveSettings } from './settings.js';
import { renderLibrary } from './library.js';
import { BOARD_SORTS, isBoardSort } from '../core/folders.js';

const ICON_CHECK = '<svg viewBox="0 0 24 24" data-lucide="check"><path d="M20 6 9 17l-5-5"/></svg>';

/** The chosen board order (a BOARD_SORTS key); older or broken settings get the default. */
export const boardSort = () => (isBoardSort(settings.boardSort) ? settings.boardSort : 'default');

export function setBoardSort(key) {
  if (!isBoardSort(key)) return;
  settings.boardSort = key;
  saveSettings();
  renderLibrary();
}

export const closeSortMenu = () => $('sortMenu').classList.remove('open');

/** Show the chosen sort on the button (highlighted when it isn't the default). Called by renderFolderBar. */
export function renderSortButton() {
  const s = BOARD_SORTS.find((x) => x.key === boardSort());
  $('sortBtn').classList.toggle('on', s.key !== 'default');
  $('sortBtn').title = `Sort pictures: ${s.label}`;
  closeSortMenu();
}

function menuHtml() {
  const cur = boardSort();
  return '<div class="menu-label">Sort by</div>' + BOARD_SORTS.map((s) =>
    `<button data-sort="${s.key}" class="${s.key === cur ? 'on' : ''}">${s.key === cur ? ICON_CHECK : ''}<span>${s.label}</span></button>`).join('');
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
    const b = e.target.closest('button');
    if (!b) return;
    closeSortMenu();
    setBoardSort(b.dataset.sort);
  });
  document.addEventListener('click', closeSortMenu);
}
