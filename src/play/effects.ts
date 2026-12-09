// Celebration effects: the color-complete ripple, small sparkles where tray slots open, and the win (the board eased
// out to fit and presented alone, then a wave of jumping beads and a glint through every bead, then the win panel).
import { $ } from '../ui/dom.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { P, now, reducedMotion } from './state.ts';
import type { Renderer } from '../render/renderer.ts';
import { liftHeight, LIFT_MIN_SCALE } from './lift.ts';
import { NO_SYMBOL } from '../core/symbols.ts';
import { saveNow, prepareWinPanel } from './session.ts';
import { fitView } from './view.ts';
import { winPanelDelay, jumpTime, presentAt, jumpCurve } from '../core/feel.ts';
import { feel } from '../core/feel-tuning.ts';

type XY = { x: number; y: number };

/** Start a ripple through color `color`'s placed beads (-1: all of them) from board point `at`, after `delay` s. It
 * crosses the board in about `cross` s, and each bead glows and hops for about `hop` s as it passes (in its cell;
 * with `jump`, beads leave their holes and jump for exactly jumpTime() s, drawn by drawJumps). Defaults: the color-complete ripple's tuning. */
export function startFlash(color: number, at: XY, delay = feel().completePause, cross = feel().rippleCross, hop = feel().rippleHop,
  jump = false) {
  if (reducedMotion()) return;
  const g = P.game, D = Math.max(g.w, g.h), speed = Math.max(12, D * 1.5 / cross);
  const w = jump ? speed * jumpTime() / 2 : Math.max(1.2, speed * hop / 2);
  P.flash = { color, x: at.x, y: at.y, r: 0, w, t0: now() + delay, speed, end: D * 1.5, jump };
}
/** Per frame: beads jumping in the win wave, as sprites over their holes (the board shader leaves the holes empty
 * while flashHop is above 0, from LIFT_MIN_SCALE up). Each rises and falls like a selected bead (core/feel.ts
 * jumpCurve), starting when the wave front reaches it, with the wave's warm glint on its color. */
export function drawJumps(r: Renderer, t: number) {
  const fl = P.flash, g = P.game, v = P.view, s = v.scale;
  if (!fl || !fl.jump || t < fl.t0 || s < LIFT_MIN_SCALE) return;
  const br = P.boardRect, cells = r.cells, pal = P.palF, dip = !reducedMotion(), rgb = new Float32Array(3);
  const x0 = Math.max(0, Math.floor((br.x - v.tx) / s)), x1 = Math.min(g.w - 1, Math.floor((br.x + br.w - v.tx) / s));
  const lh = liftHeight(), y0 = Math.max(0, Math.floor((br.y - v.ty) / s - lh)), y1 = Math.min(g.h - 1, Math.floor((br.y + br.h - v.ty) / s + lh));
  const R = fl.r, reach = fl.speed * jumpTime(), slack = fl.speed * 0.002; // slack: never leave a hole the shader emptied
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - fl.y;
    for (let x = x0, i = y * g.w + x0; x <= x1; x++, i++) {
      const dx = x + 0.5 - fl.x, ahead = R - Math.sqrt(dx * dx + dy * dy);
      if (ahead <= -slack || ahead >= reach + slack) continue;
      const c = cells[i * 4 + 2]! | (cells[i * 4 + 3]! << 8);
      if (!c || c !== (cells[i * 4]! | (cells[i * 4 + 1]! << 8)) || r.flags[i]) continue;
      const e = jumpCurve(ahead / fl.speed, dip), glow = 0.12 * Math.max(0, e);
      for (let k = 0; k < 3; k++) rgb[k] = Math.min(1, pal[c * 3 + k]! * (1 + glow) + glow * 0.3);
      r.setLift(i, e); // the board draws its shadow (renderer.ts liftShadow)
      // placed beads show no symbol, and keep their faded look (their shadow on the board is as soft)
      r.sprite(v.tx + (x + 0.5) * s, v.ty + (y + 0.5 - lh * e) * s, s / 2 * (1 + 0.08 * e), rgb, 0, 0, 1, NO_SYMBOL, 0, 0, 0, 1);
    }
  }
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
  $('winStats').textContent = `${g.w}×${g.h} · ${g.N.toLocaleString()} beads`;
  prepareWinPanel();
  $('winPanel').classList.add('show');
}
/** A tap during the win celebration skips to the panel. True when it did. */
export function skipWin() {
  if (!P.winPanelTimer) return false;
  showWinPanel();
  return true;
}

/** The picture is finished: the board eases out to fit and the top bar and tray fade away so the picture sits
 * alone; as the zoom settles, every bead jumps in a wave from the last one placed, with a warm glint; then the panel. */
export function celebrateWin(at: XY) {
  const g = P.game;
  const f = feel();
  startFlash(-1, at, f.winWaveAt, f.winCross, 0.35, true);
  P.winT = now(); P.winPanelAt = null;
  fitView(true, f.winFit);
  sfx.win(); haptic.win();
  P.meta.done = true; P.meta.progress = 1; saveNow();
  if (P.winPanelTimer) clearTimeout(P.winPanelTimer);
  window.setTimeout(() => { if (P.game === g && P.winPanelTimer) $('play').classList.add('presenting'); }, f.winPresentAt * 1000);
  const fl = P.flash && P.flash.jump ? P.flash : null; // the wave just started (none with reduced motion)
  const far = Math.max(Math.hypot(at.x, at.y), Math.hypot(g.w - at.x, at.y), Math.hypot(at.x, g.h - at.y), Math.hypot(g.w - at.x, g.h - at.y));
  const delay = winPanelDelay(fl ? far / fl.speed : null);
  P.winPanelTimer = window.setTimeout(() => { P.winPanelTimer = 0; if (P.game === g) showWinPanel(); }, delay * 1000);
}
