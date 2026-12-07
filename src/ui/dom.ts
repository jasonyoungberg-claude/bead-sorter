// Tiny DOM helpers shared by every screen: element lookup, toast, screen switching.

import type { ElementIds } from './dom-ids.ts';

/** An element of index.html by id, typed by its tag (ui/dom-ids.ts). */
export const $ = <K extends keyof ElementIds>(id: K) => document.getElementById(id) as HTMLElementTagNameMap[ElementIds[K]];

let toastTimer = 0;
export function toast(msg: string, ms = 2400) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function showScreen(id: string) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

/** A long press on an item (the browser's contextmenu event, also a right-click) opens its ⋯ menu, as tapping its
 * `more` button would. The system's long-press haptic still plays; only the board blocks it (play/input.ts). */
export function longPressMenu(item: HTMLElement, more: HTMLElement, menu: HTMLElement) {

  item.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!menu.classList.contains('open')) more.click();
  });
}
