// Tiny DOM helpers shared by every screen: element lookup, toast, screen switching.

export const $ = (id) => document.getElementById(id);

let toastTimer = 0;
export function toast(msg, ms = 2400) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

/** A long press on an item (the browser's contextmenu event, also a right-click) opens its ⋯ menu, as tapping its
 * `more` button would. The system's long-press haptic still plays; only the board blocks it (play/input.js). */
export function longPressMenu(item, more, menu) {
  item.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!menu.classList.contains('open')) more.click();
  });
}
