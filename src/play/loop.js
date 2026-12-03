// Frame loop: draws only while something is animating. Call kick() after any change that needs a redraw.
import { P, renderer, now } from './state.js';
import { clampView, boardToScreen } from './view.js';
import { slotOf, slotPos } from './tray.js';
import { fpsCap, pixelRatio } from '../ui/graphics.js';
import { frameLimiter } from '../core/graphics.js';

let lastFrame = 0;
let arrivalsUntil = 0; // board "pop" animations finish ~0.35s after their arrival time
const limiter = frameLimiter(); // frame-rate cap from the graphics settings

export function kick() { P.dirtyFrame = true; if (!P.raf && P.game) P.raf = requestAnimationFrame(frame); }
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

/** Set a board cell's arrival time (drives its pop animation) and keep the loop alive until it ends. */
export function setArrival(i, t) {
  if (t + 0.35 > arrivalsUntil) arrivalsUntil = t + 0.35;
  renderer.setArrival(i, t);
}
function hasPendingArrivals(t) { return t < arrivalsUntil; }

function frame(ts) {
  P.raf = 0;
  const g = P.game;
  if (!g) return;
  if (!limiter(ts, fpsCap())) { P.raf = requestAnimationFrame(frame); return; }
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
  const r = renderer, v = P.view, tr = P.tray, pal = P.palF;
  r.beginSprites();
  // tray slots + beads
  const selTray = P.sel && P.sel.src === 'tray' ? P.sel : null;
  const boardSel = P.sel && P.sel.src === 'board';
  const rad = tr.s / 2;
  let k = 0;
  for (const [c, cnt] of P.trayList) {
    const hiddenFrom = cnt - P.pending[c];
    for (let o = 0; o < cnt; o++, k++) {
      const p = slotPos(k);
      if (o >= hiddenFrom) { r.sprite(p.x, p.y, rad, [0, 0, 0], 1, boardSel ? 1 : 0); continue; }
      const sel = selTray && selTray.color === c && o < selTray.count ? 1 : 0;
      r.sprite(p.x, p.y, rad, pal.subarray(c * 3, c * 3 + 3), 0, sel);
    }
  }
  for (; k < tr.shown; k++) {
    const p = slotPos(k);
    r.sprite(p.x, p.y, rad, [0, 0, 0], k < g.capacity ? 1 : 2, boardSel && k < g.capacity ? 1 : 0);
  }
  // flights
  const keep = [];
  for (const f of P.flights) {
    const p = (t - f.t0) / f.dur;
    if (p >= 1) { if (f.dst.kind === 't') P.pending[f.c] = Math.max(0, P.pending[f.c] - 1); continue; }
    keep.push(f);
    const sp = f.src.kind === 'b' ? boardToScreen(f.src.x, f.src.y) : f.src;
    const sr = f.src.kind === 'b' ? v.scale / 2 : rad;
    const dp = f.dst.kind === 'b' ? boardToScreen(f.dst.x, f.dst.y) : slotPos(slotOf(P.trayList, f.c, f.dst.ord));
    const dr = f.dst.kind === 'b' ? v.scale / 2 : rad;
    const q = Math.max(0, p), e = ease(q);
    const dist = Math.hypot(dp.x - sp.x, dp.y - sp.y);
    const lift = Math.sin(Math.PI * q) * Math.min(70, dist * 0.22);
    const rr = Math.max(2.5, sr + (dr - sr) * e) * (1 + 0.28 * Math.sin(Math.PI * q));
    r.sprite(sp.x + (dp.x - sp.x) * e, sp.y + (dp.y - sp.y) * e - lift, rr, pal.subarray(f.c * 3, f.c * 3 + 3), 0, 0);
  }
  P.flights = keep;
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
  r.draw({ dpr: pixelRatio(), view: v, boardRect: P.boardRect, trayRect: tr, time: t, selColor: P.sel ? P.sel.color : 0, flash: P.flash });
  P.dirtyFrame = false;
  // keep animating while something moves
  const anim = P.flights.length || P.sparkles.length || P.flash || P.sel || P.viewAnim || P.vel || hasPendingArrivals(t) || boardSel;
  if (anim || P.dirtyFrame) kick();
}
