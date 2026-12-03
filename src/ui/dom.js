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
