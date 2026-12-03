// Top bar and tray label: progress, undo/redo/find enabled state, selection badge.
import { $ } from '../ui/dom.js';
import { P } from './state.js';

export function updateHud() {
  const g = P.game;
  if (!g) return;
  const pct = g.correctTotal / g.N;
  $('progressFill').style.width = (pct * 100).toFixed(1) + '%';
  $('progressText').textContent = pct >= 1 ? '100%' : Math.min(99, Math.floor(pct * 100)) + '%';
  $('undoBtn').disabled = !g.undoStack.length;
  $('redoBtn').disabled = !g.redoStack.length;
  $('findBtn').disabled = !P.sel;
  const lbl = $('trayLabel');
  lbl.textContent = `Tray ${g.trayCount} / ${g.trayCap === Infinity ? '∞' : g.capacity}` + (g.doneColors < g.colorCount ? ` · ${g.doneColors}/${g.colorCount} colors done` : '');
  lbl.classList.toggle('full', g.trayCount >= g.trayCap);
  const badge = $('selBadge');
  const n = g.selCount(P.sel);
  badge.textContent = n ? `${n.toLocaleString()} selected` : '';
  badge.classList.toggle('show', n > 0);
}
