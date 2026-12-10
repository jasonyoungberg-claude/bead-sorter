// Frame loop: draws only while something is animating. Call kick() after any change that needs a redraw.
import { P, renderer, now } from './state.ts';
import { clampView } from './view.ts';
import { slotPos } from './tray.ts';
import { protoDraw } from './tray-proto.ts';
import { updateFlights, drawFlights, flightsBusy, outgoingCount } from './flights.ts';
import { drawLifted, liftBusy, liftHeight, LIFT_MIN_SCALE } from './lift.ts';
import { presenting, drawJumps } from './effects.ts';
import { fpsCap, pixelRatio } from '../ui/graphics.ts';
import { frameLimiter } from '../core/graphics.ts';
import { perfFrame } from './perf.ts';
import { applyBeadLook } from '../ui/beads.ts';

let lastFrame = 0;
let arrivalsUntil = 0; // board landing animations (squash, sheen) finish ~0.35s after their arrival time
const limiter = frameLimiter(); // frame-rate cap from the graphics settings

export function kick() { P.dirtyFrame = true; if (!P.raf && P.game) P.raf = requestAnimationFrame(frame); }
const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

/** Set a board cell's arrival time (drives its pop animation) and keep the loop alive until it ends. */
export function setArrival(i: number, t: number) {
  if (t + 0.35 > arrivalsUntil) arrivalsUntil = t + 0.35;
  renderer.setArrival(i, t);
}
function hasPendingArrivals(t: number) { return t < arrivalsUntil; }

function frame(ts: number) {
  P.raf = 0;
  const g = P.game;
  if (!g) return;
  if (!limiter(ts, fpsCap())) { P.raf = requestAnimationFrame(frame); return; }
  const cpu0 = performance.now();
  const t = now();
  const dt = Math.min(0.05, lastFrame ? (ts - lastFrame) / 1000 : 0.016);
  lastFrame = ts;
  // view animation / inertia
  if (P.viewAnim) {
    const a = P.viewAnim, p = Math.min(1, (t - a.t0) / a.dur), e = ease(p);
    P.view = { scale: a.from.scale + (a.to.scale - a.from.scale) * e, tx: a.from.tx + (a.to.tx - a.from.tx) * e, ty: a.from.ty + (a.to.ty - a.from.ty) * e };
    if (p >= 1) { P.viewAnim = null; clampView(); }
  } else if (P.vel) {
    P.view.tx += P.vel.vx * dt; P.view.ty += P.vel.vy * dt; clampView();
    const f = Math.exp(-dt * 5); P.vel.vx *= f; P.vel.vy *= f;
    if (Math.hypot(P.vel.vx, P.vel.vy) < 10) P.vel = null;
  }
  if (P.flash) {
    P.flash.r = (t - P.flash.t0) * P.flash.speed;
    if (P.flash.r > P.flash.end + P.flash.w * 3) P.flash = null;
  }
  updateFlights(t); // launches and landings first, so this frame already shows their result
  const r = renderer, v = P.view, tr = P.tray, pal = P.palF;
  applyBeadLook(r);
  r.beginSprites();
  // Board beads in the air first: the renderer draws the tray panel over them, and the tray and flights over that.
  drawLifted(r, t);
  drawJumps(r, t);
  r.endBoardSprites();
  const pr = presenting(t), ta = 1 - pr; // the tray fades away while the finished picture is presented
  // tray slots + beads
  const selTray = P.sel && P.sel.src === 'tray' ? P.sel : null;
  const boardSel = P.sel && P.sel.src === 'board';
  const rad = tr.s / 2;
  const vis = Math.min(tr.shown, tr.cols * tr.rows); // an infinite tray can hold more beads than it shows
  let k = 0;
  let ex = 0;
  if (g.doneColors < g.colorCount && g.capacity < g.maxCap) ex = Math.min(g.step, g.maxCap - g.capacity);
  const drawn = protoDraw(r, ta, ex);
  if (!drawn)
  slots: for (const [c, cnt] of P.trayList) {
    // a color's slots: beads about to take off (lifted), beads sitting, then empty slots for beads still arriving
    const hiddenFrom = cnt - P.pending[c]!, out = outgoingCount(c);
    for (let o = 0; o < cnt; o++, k++) {
      if (k >= vis) break slots;
      const p = slotPos(k);
      if (o >= hiddenFrom) { r.sprite(p.x, p.y, rad, [0, 0, 0], 1, boardSel ? 1 : 0, ta); continue; }
      const sel = o < out || (selTray && selTray.color === c && o - out < selTray.count) ? 1 : 0;
      r.sprite(p.x, p.y, rad, pal.subarray(c * 3, c * 3 + 3), 0, sel, ta, r.symbols[c]);
    }
  }
  if (!drawn) for (; k < vis; k++) {
    const p = slotPos(k);
    r.sprite(p.x, p.y, rad, [0, 0, 0], k < g.trayCap ? 1 : 2, boardSel && k < g.trayCap ? 1 : 0, ta);
  }
  drawFlights(r, t);
  // sparkles
  const sk = [];
  for (const s of P.sparkles) {
    const a = (t - s.t0) / s.life;
    if (a >= 1) continue;
    sk.push(s);
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt;
    r.sprite(s.x, s.y, s.r * (1 - a * 0.5), s.rgb, 3, 0, 1 - a);
  }
  P.sparkles = sk;
  r.draw({ dpr: pixelRatio(), view: v, boardRect: P.boardRect, trayRect: tr, time: t, selColor: P.sel ? P.sel.color : 0,
    flash: P.flash && t >= P.flash.t0 ? P.flash : null, liftMin: LIFT_MIN_SCALE, liftHeight: liftHeight() });
  P.dirtyFrame = false;
  // keep animating while something moves
  const anim = flightsBusy() || liftBusy(t) || P.sparkles.length || P.flash || P.sel || P.viewAnim || P.vel || hasPendingArrivals(t) ||
    (P.winT !== null && (P.winPanelAt === null || t - P.winPanelAt < 0.5));
  const more = !!(anim || P.dirtyFrame);
  if (more) kick();
  perfFrame(ts, performance.now() - cpu0, more);
}
