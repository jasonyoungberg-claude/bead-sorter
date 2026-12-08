// Celebration effects: the color-complete ripple, small sparkles where tray slots open, and the win (a wave of hops
// and a glint through every bead, the board eased out to fit and presented alone, then the win panel).
import { $ } from '../ui/dom.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { P, now, reducedMotion } from './state.ts';
import { saveNow, prepareWinPanel } from './session.ts';
import { fitView } from './view.ts';
import { COMPLETE_PAUSE, WIN_PANEL_AT, WIN_PRESENT_AT, presentAt } from '../core/feel.ts';

type XY = { x: number; y: number };

/** Start a ripple through color `color`'s placed beads (-1: all of them) from board point `at`, after `delay` s. It
 * crosses the board in about `cross` s, and each bead glows and hops for about `hop` s as it passes. */
export function startFlash(color: number, at: XY, delay = COMPLETE_PAUSE, cross = 1, hop = 0.25) {
  if (reducedMotion()) return;
  const g = P.game, D = Math.max(g.w, g.h), speed = Math.max(12, D * 1.5 / cross);
  P.flash = { color, x: at.x, y: at.y, r: 0, w: Math.max(1.2, speed * hop / 2), t0: now() + delay, speed, end: D * 1.5 };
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

/** How far the top bar and tray have faded away for the win at time t: 0 all there, 1 gone. */
export function presenting(t: number) {
  if (P.winT === null) return 0;
  return presentAt(t - P.winT, P.winPanelAt === null ? -1 : t - P.winPanelAt);
}

function showWinPanel() {
  const g = P.game;
  if (P.winPanelTimer) { clearTimeout(P.winPanelTimer); P.winPanelTimer = 0; }
  $('play').classList.remove('presenting');
  if (!g) return;
  if (P.winPanelAt === null) P.winPanelAt = now();
  if (!g.won) return;
  $('winStats').textContent = `${g.w}×${g.h} · ${g.N.toLocaleString()} beads · ${g.moves.toLocaleString()} moves`;
  prepareWinPanel();
  $('winPanel').classList.add('show');
}
/** A tap during the win celebration skips to the panel. True when it did. */
export function skipWin() {
  if (!P.winPanelTimer) return false;
  showWinPanel();
  return true;
}

/** The picture is finished: a wave of hops and a warm glint runs through every bead from the last one placed, the
 * board eases out to fit, and the top bar and tray fade away so the picture sits alone; then the panel. */
export function celebrateWin(at: XY) {
  const g = P.game;
  startFlash(-1, at, 0.05, 1.4, 0.35);
  P.winT = now(); P.winPanelAt = null;
  fitView(true, 0.9);
  sfx.win(); haptic.win();
  P.meta.done = true; P.meta.progress = 1; saveNow();
  if (P.winPanelTimer) clearTimeout(P.winPanelTimer);
  window.setTimeout(() => { if (P.game === g && P.winPanelTimer) $('play').classList.add('presenting'); }, WIN_PRESENT_AT * 1000);
  P.winPanelTimer = window.setTimeout(() => { P.winPanelTimer = 0; if (P.game === g) showWinPanel(); }, WIN_PANEL_AT * 1000);
}
