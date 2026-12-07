// Celebration effects: color-complete ripple, sparkle bursts, and the win sequence.
import { $ } from '../ui/dom.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { P, canvas, now } from './state.ts';
import { saveNow, prepareWinPanel } from './session.ts';

type XY = { x: number; y: number };

export function startFlash(color: number, at: XY) {
  const g = P.game, D = Math.max(g.w, g.h);
  P.flash = { color, x: at.x, y: at.y, r: 0, w: Math.max(1.5, D * 0.07), t0: now(), speed: Math.max(14, D * 1.5), end: D * 1.5 };
}
export function burst(p: XY, rgb: ArrayLike<number>, n: number) {
  const t = now();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 120;
    P.sparkles.push({ x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, t0: t, life: 0.6 + Math.random() * 0.4,
      r: 4 + Math.random() * 5, rgb: [rgb[0]!, rgb[1]!, rgb[2]!] });
  }
}
export function celebrateWin(at: XY) {
  const g = P.game;
  startFlash(-1, at);
  P.flash!.speed *= 0.8;
  sfx.win(); haptic.win();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  for (let i = 0; i < 70; i++) {
    const c = 1 + Math.floor(Math.random() * g.n);
    burst({ x: Math.random() * W, y: H * (0.15 + Math.random() * 0.5) }, P.palF.subarray(c * 3, c * 3 + 3), 1);
  }
  P.meta.done = true; P.meta.progress = 1; saveNow();
  setTimeout(() => {
    if (P.game !== g) return;
    $('winStats').textContent = `${g.w}×${g.h} · ${g.N.toLocaleString()} beads · ${g.moves.toLocaleString()} moves`;
    prepareWinPanel();
    $('winPanel').classList.add('show');
  }, 1400);
}
