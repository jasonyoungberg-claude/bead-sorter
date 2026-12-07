// Celebration effects: the color-complete ripple, small sparkles where tray slots open, and the win (a warm sweep,
// the board easing out to fit and flattening into plain pixel art, then the win panel).
import { $ } from '../ui/dom.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { P, now, reducedMotion } from './state.ts';
import { saveNow, prepareWinPanel } from './session.ts';
import { fitView } from './view.ts';
import { COMPLETE_PAUSE, WIN_FLATTEN_AT, WIN_PANEL_AT, flattenAt } from '../core/feel.ts';

type XY = { x: number; y: number };

/** Start a ripple through color `color`'s placed beads (-1: all of them) from board point `at`, after `delay` s. */
export function startFlash(color: number, at: XY, delay = COMPLETE_PAUSE, slow = 1) {
  if (reducedMotion()) return;
  const g = P.game, D = Math.max(g.w, g.h);
  P.flash = { color, x: at.x, y: at.y, r: 0, w: Math.max(1.5, D * 0.07), t0: now() + delay, speed: Math.max(14, D * 1.5) * slow,
    end: D * 1.5 };
}
/** A few sparkles in the board's own colors (where new tray slots open). */
export function burst(p: XY, rgb: ArrayLike<number>, n: number) {
  if (reducedMotion()) return;
  const t = now();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 30 + Math.random() * 80;
    P.sparkles.push({ x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50, t0: t, life: 0.45 + Math.random() * 0.3,
      r: 3 + Math.random() * 4, rgb: [rgb[0]!, rgb[1]!, rgb[2]!] });
  }
}

/** How far the finished board has flattened into pixel art at time t (0 while unfinished). */
export function flatten(t: number) {
  const g = P.game;
  return g && g.won && P.winT !== null ? flattenAt(t - P.winT) : 0;
}

function showWinPanel() {
  const g = P.game;
  if (P.winPanelTimer) { clearTimeout(P.winPanelTimer); P.winPanelTimer = 0; }
  if (!g || !g.won) return;
  $('winStats').textContent = `${g.w}×${g.h} · ${g.N.toLocaleString()} beads · ${g.moves.toLocaleString()} moves`;
  prepareWinPanel();
  $('winPanel').classList.add('show');
}
/** A tap during the win celebration skips to the panel. True when it did. */
export function skipWin() {
  if (!P.winPanelTimer) return false;
  if (P.winT !== null) P.winT = Math.min(P.winT, now() - WIN_FLATTEN_AT - 10); // finish flattening at once
  showWinPanel();
  return true;
}

/** The picture is finished: a warm sweep across every bead from the last one placed, the board eases out to fit
 * and flattens into pixel art (like ironing fuse beads), and the panel follows, so the picture itself is the reward. */
export function celebrateWin(at: XY) {
  const g = P.game;
  startFlash(-1, at, 0.05, 0.6);
  P.winT = now();
  fitView(true, 0.9);
  sfx.win(); haptic.win();
  P.meta.done = true; P.meta.progress = 1; saveNow();
  if (P.winPanelTimer) clearTimeout(P.winPanelTimer);
  P.winPanelTimer = window.setTimeout(() => { P.winPanelTimer = 0; if (P.game === g) showWinPanel(); }, WIN_PANEL_AT * 1000);
}
