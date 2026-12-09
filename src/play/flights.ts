// Bead flights. Each committed move becomes a stream that launches its beads one at a time, in the selection's flight
// order, from their lifted spots (or tray slots) into their holes (or tray slots). A move made from the same selection
// while its stream is still launching joins that stream, and the beads alternate between the destinations.
// Also tracks tray beads still waiting to leave (outgoing) next to P.pending (tray beads still arriving).
import { P, renderer, now, reducedMotion } from './state.ts';
import type { Flight, FlightSrc, FlightDst, PlaySel } from './state.ts';
import type { Renderer } from '../render/renderer.ts';
import { SHADOW_DIR, REST_SHADOW } from '../render/renderer.ts';
import type { Game } from '../core/game.ts';
import type { MoveResult } from '../core/types.ts';
import { slotOf, slotPos, refreshTray } from './tray.ts';
import { holdCells, height, liftHeight, WAITING, LIFTED } from './lift.ts';
import { setArrival } from './loop.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { flightTime, flightArc, launchGap } from '../core/feel.ts';

const MAX_SPRITES = 2500; // longer streams only draw some of their flights; the rest land instantly

/** Where a stream's beads go: board cells (filled from `next`) or the tray; `left` still to launch there. */
type Dest = { kind: 'cell'; cells: Int32Array; next: number; left: number } | { kind: 'tray'; left: number };
/** One move's beads launching one at a time: from `cells` (or the tray, null), the next at time `at`. The gaps
 * follow core/feel.ts launchGap, by time since the stream's first launch (`t0`): slow at first, easing to a steady
 * pace that turns smoothly into a rate that doubles every second; so a few beads are easy to follow and quick
 * players can have several streams in the air at once. */
interface Stream {
  id: number | null | undefined; c: number; cells: Int32Array | null; n: number; next: number; dests: Dest[];
  rr: number; at: number; t0: number; sparse: number;
}
type Point = { x: number; y: number; r: number };

let game: Game | null = null, streams: Stream[] = [], outgoing: Uint32Array = null!, settle: { c: number; fn: () => void }[] = [], nextId = 1;
/** Per color: beads on their way into holes of their own color (counted by the game already, not yet landed). */
let incoming: Uint32Array = null!;
function ensure() {
  if (game === P.game) return;
  game = P.game; streams = []; settle = [];
  outgoing = new Uint32Array(game ? game.n + 1 : 1);
  incoming = new Uint32Array(game ? game.n + 1 : 1);
}

/** Tray beads of color c that a move has taken but that haven't taken off yet (still drawn in the tray). */
export function outgoingCount(c: number) { ensure(); return outgoing[c] || 0; }
/** A fresh id for a new selection; moves from selections with the same id share a stream. */
export function newSelId() { return nextId++; }

const flightDur = (dist: number) => flightTime(dist, reducedMotion());
const cellScreen = (i: number, lift = 0) => {
  const w = P.game.w, v = P.view, x = i % w, y = (i - x) / w;
  return { x: v.tx + (x + 0.5) * v.scale, y: v.ty + (y + 0.5 - liftHeight() * lift) * v.scale };
};

/** Start presenting a committed move. res: { rec, from, to } from Game; sel: the selection it came from (or null). */
export function startMove(res: MoveResult, sel: PlaySel | null) {
  ensure();
  const c = res.rec.c, k = res.rec.k, from = res.from, to = res.to, t = now();
  // Finish everything first when the screen is behind the game for this move: a destination still holds a bead
  // waiting to leave, or a source bead hasn't arrived yet (e.g. moving beads an undo is still putting back).
  if (to) launchWaiting(to, k, t); // a destination still holds a bead waiting to leave: send it now
  if (clash(from, to, c, k, t)) flushAll();
  const dest: Dest = to ? { kind: 'cell', cells: to, next: 0, left: k } : { kind: 'tray', left: k };
  if (to) { const tg = P.game.target; let own = 0; for (let n = 0; n < k; n++) if (tg[to[n]!] === c) own++; incoming[c]! += own; }
  if (!to) P.pending[c]! += k;
  let n = k;
  if (res.from) holdCells(res.from);
  else {
    const to = res.to; // from the tray, so to the board
    // Tray beads: take ones sitting in the tray first; beads still on their way there change course instead.
    // (the game's tray count before this move = beads sitting there + beads still on their way)
    const before = P.game.tray[c]! + k, sitting = Math.max(0, before - P.pending[c]!);
    n = Math.min(k, sitting);
    if (n < k) redirect(c, k - n, to.subarray(n), t);
    outgoing[c]! += n;
    refreshTray();
    if (n < k && dest.kind === 'cell') { dest.cells = to.subarray(0, n); dest.left = n; }
  }
  if (!n) return;
  const id = sel && sel.id;
  const joined = from && id && streams.find((s) => s.id === id && s.c === c && s.cells && s.next < s.n);
  if (joined) {
    // Same selection, still launching: append the new beads and alternate destinations from here on.
    joined.cells = concat(joined.cells!, from, joined.n);
    joined.n += k;
    joined.dests.push(dest);
    return;
  }
  streams.push({ id, c, cells: from ? from.slice(0) : null, n, next: 0, dests: [dest], rr: 0, at: t, t0: t,
    sparse: Math.max(1, Math.ceil(n / MAX_SPRITES)) });
}

function clash(from: Int32Array | null, to: Int32Array | null, c: number, k: number, t: number) {
  const r = renderer;
  if (to) for (let n = 0; n < k; n++) if (r.flags[to[n]!] === WAITING) return true;
  if (from) for (let n = 0; n < k; n++) {
    const i = from[n]!;
    if ((r.cells[i * 4 + 2]! | (r.cells[i * 4 + 3]! << 8)) !== c || r.anim[i]! > t) return true;
  }
  return false;
}

/** Launch, out of turn, any bead still waiting to leave one of the k cells in `to`, so a new move can land there
 * while slower streams are still going (instead of landing everything at once). */
function launchWaiting(to: Int32Array, k: number, t: number) {
  const f = renderer.flags;
  let any = false;
  for (let n = 0; n < k && !any; n++) any = f[to[n]!] === WAITING;
  if (!any) return;
  const want = new Set<number>();
  for (let n = 0; n < k; n++) if (f[to[n]!] === WAITING) want.add(to[n]!);
  for (const s of streams) {
    if (!s.cells) continue;
    for (let j = s.next; j < s.n && want.size; j++) {
      const i = s.cells[j]!;
      if (!want.has(i)) continue;
      want.delete(i);
      s.cells[j] = s.cells[s.next]!; s.cells[s.next] = i; // swap it to the front, then launch it
      launch(s, t);
    }
  }
}

function concat(a: Int32Array, b: Int32Array, len: number) { const out = new Int32Array(len + b.length); out.set(a.subarray(0, len)); out.set(b, len); return out; }

/** Send r beads of color c that are headed for the tray to board cells instead (a tray move took them). */
function redirect(c: number, r: number, cells: Int32Array, t: number) {
  let k = 0;
  // In the air: turn around from where they are now, newest first.
  const air = P.flights.filter((f) => f.c === c && f.dst.kind === 'tray').sort((a, b) => b.t0 - a.t0);
  for (const f of air) {
    if (k >= r) break;
    const p = flightPos(f, t), i = cells[k++]!, d = cellScreen(i);
    Object.assign(f, { src: { kind: 'point', x: p.x, y: p.y, r: p.r }, dst: { kind: 'cell', i }, t0: t, dur: flightDur(Math.hypot(d.x - p.x, d.y - p.y)) });
    renderer.setBead(i, c); setArrival(i, t + f.dur);
    P.pending[c]!--;
  }
  // Not launched yet: those stream slots now go straight to the board.
  for (const s of streams) {
    if (k >= r) break;
    if (s.c !== c) continue;
    for (const d of s.dests) {
      if (d.kind !== 'tray' || !d.left || k >= r) continue;
      const m = Math.min(d.left, r - k);
      d.left -= m; P.pending[c]! -= m;
      s.dests.push({ kind: 'cell', cells: cells.subarray(k, k + m), next: 0, left: m });
      k += m;
    }
  }
}

/** Is anything of color c (any color: c < 0) still waiting to launch or in the air? */
function busy(c: number) {
  if (c < 0) return streams.some((s) => s.next < s.n) || P.flights.length > 0;
  return streams.some((s) => s.c === c && s.next < s.n) || P.flights.some((f) => f.c === c);
}
/** Run fn once every bead of color c (every bead at all: c < 0) has landed (color-complete and win effects). */
export function onSettled(c: number, fn: () => void) { ensure(); settle.push({ c, fn }); }

/** Land everything at once, without animation (before undo/redo, so the board matches the game again). */
export function flushAll() {
  ensure();
  const t = now();
  for (const s of streams) while (s.next < s.n) launch(s, t, true);
  streams = [];
  for (const f of P.flights) land(f, t, true);
  P.flights = [];
  refreshTray();
}

function launch(s: Stream, t0: number, instant = false) {
  const c = s.c, k = s.next++;
  // source
  let src: FlightSrc;
  if (s.cells) {
    const i = s.cells[k]!;
    const h = height(i, t0);
    if (renderer.flags[i] === WAITING || renderer.flags[i] === LIFTED) renderer.setFlag(i, 0);
    renderer.setBead(i, 0);
    src = { kind: 'cell', i, h };
  } else {
    const list = P.trayList, p = slotPos(slotOf(list, c, 0));
    src = { kind: 'point', x: p.x, y: p.y, r: P.tray.s / 2 };
    outgoing[c]!--;
    refreshTray();
  }
  // destination: round-robin over this stream's destinations that still have room
  let d: Dest | null = null;
  for (let tries = 0; tries < s.dests.length && !d; tries++) {
    const cand = s.dests[s.rr++ % s.dests.length]!;
    if (cand.left > 0) d = cand;
  }
  if (!d) return; // can't happen: sources and destination slots match
  d.left--;
  const dst: FlightDst = d.kind === 'cell' ? { kind: 'cell', i: d.cells[d.next++]! } : { kind: 'tray' };
  const sp = srcPos(src), dp = dst.kind === 'cell' ? cellScreen(dst.i) : trayTarget(c, 0);
  const f: Flight = { c, src, dst, t0, dur: flightDur(Math.hypot(dp.x - sp.x, dp.y - sp.y)) };
  if (dst.kind === 'cell') { renderer.setBead(dst.i, c); setArrival(dst.i, instant ? 0 : t0 + f.dur); }
  if (instant || k % s.sparse) { land(f, t0, true); return; }
  P.flights.push(f);
  sfx.takeoff(((sp.x - P.boardRect.x) / Math.max(1, P.boardRect.w) * 2 - 1) * 0.35, now() - t0); // half-volume start click
}

function land(f: Flight, t: number, silent = false) {
  const c = f.c, g = P.game;
  let own = false;
  if (f.dst.kind === 'tray') P.pending[c] = Math.max(0, P.pending[c]! - 1);
  else {
    own = g.target[f.dst.i] === c;
    if (own && incoming[c]) incoming[c]!--;
    if (silent) setArrival(f.dst.i, Math.min(t, f.t0 + f.dur));
  }
  if (silent) return;
  // How full the color looks once this bead is in: the game's count minus the beads still on their way.
  const progress = g.total[c] ? Math.max(0, g.correct[c]! - incoming[c]!) / g.total[c]! : 0;
  const x = f.dst.kind === 'cell' ? cellScreen(f.dst.i).x : trayTarget(c, 0).x, w = Math.max(1, P.boardRect.w);
  const tray = f.dst.kind === 'tray';
  sfx.land({ tray, own, progress, pan: ((x - P.boardRect.x) / w * 2 - 1) * 0.35, ago: t - (f.t0 + f.dur) });
  haptic.land(progress, tray);
}

/** Screen spot of the j-th still-arriving tray bead of color c (arrivals fill the color's last slots in order). */
function trayTarget(c: number, j: number): Point {
  const e = P.trayList.find((x) => x[0] === c), cnt = e ? e[1] : 0;
  const p = slotPos(slotOf(P.trayList, c, Math.max(0, cnt - P.pending[c]! + j)));
  return { x: p.x, y: p.y, r: P.tray.s / 2 };
}

/** Screen spot and radius of a flight's start: a lifted board cell (follows panning) or a fixed screen point. */
function srcPos(s: FlightSrc): Point {
  if (s.kind !== 'cell') return s;
  const p = cellScreen(s.i, s.h);
  return { x: p.x, y: p.y, r: P.view.scale / 2 * (1 + 0.05 * s.h) };
}

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
/** A flight's spot at time t: eased along a shallow arc, a little larger at the top of it (closer to the eye). Its
 * drop shadow (renderer sprite()) blends from its start's to its end's, and is full while high in the arc: sh is
 * how strong, sx, sy where. A cell's is where the board drew it while the bead waited (renderer.ts liftShadow: on
 * the board, moved away from the light by the bead's height); a placed bead has none; the tray's rests below right. */
function flightPos(f: Flight, t: number, arriving: Point | null = null) {
  const q = Math.min(1, Math.max(0, (t - f.t0) / f.dur)), e = ease(q), s = srcPos(f.src), up = Math.sin(Math.PI * q);
  const d = f.dst.kind === 'cell' ? { ...cellScreen(f.dst.i), r: P.view.scale / 2 } : arriving || trayTarget(f.c, 0);
  const dist = Math.hypot(d.x - s.x, d.y - s.y), arc = up * flightArc(dist, reducedMotion());
  let sh0 = 1, sx0: number = REST_SHADOW[0], sy0: number = REST_SHADOW[1];
  if (f.src.kind === 'cell') {
    const h = Math.min(1, Math.max(0, f.src.h)), lh = liftHeight() * h, k = P.view.scale / (2 * s.r); // cells → bead units
    sh0 = h; sx0 = SHADOW_DIR[0] * lh * k; sy0 = (SHADOW_DIR[1] * lh + lh) * k; // the bead is lh above its hole
  }
  const cell = f.dst.kind === 'cell', sh1 = cell ? 0 : 1, sx1 = cell ? 0 : REST_SHADOW[0], sy1 = cell ? 0 : REST_SHADOW[1];
  return { x: s.x + (d.x - s.x) * e, y: s.y + (d.y - s.y) * e - arc, r: Math.max(2.5, s.r + (d.r - s.r) * e) * (1 + 0.12 * up),
    sh: Math.max(up, sh0 + (sh1 - sh0) * e), sx: sx0 + (sx1 - sx0) * e, sy: sy0 + (sy1 - sy0) * e };
}

/** Per frame, before anything is drawn: launch beads that are due, land finished flights, run settled callbacks.
 * (Landing before the tray is drawn matters: the frame loop may stop after this frame, and a bead that landed
 * after the tray was drawn would stay invisible until something else redraws.) */
export function updateFlights(t: number) {
  ensure();
  for (const s of streams) while (s.next < s.n && s.at <= t) { launch(s, s.at); s.at += launchGap(s.at - s.t0); }
  streams = streams.filter((s) => s.next < s.n);
  const keep = [];
  for (const f of P.flights) {
    if (t >= f.t0 + f.dur) { land(f, t); continue; }
    keep.push(f);
  }
  P.flights = keep;
  if (settle.length) {
    const due = settle.filter((e) => !busy(e.c));
    if (due.length) { settle = settle.filter((e) => busy(e.c)); for (const e of due) e.fn(); }
  }
}

/** Per frame: draw the beads in the air. */
export function drawFlights(r: Renderer, t: number) {
  const seen = new Map<number, number>(); // per color: arriving tray flights drawn so far
  for (const f of P.flights) {
    let arriving = null;
    if (f.dst.kind === 'tray') { const j = seen.get(f.c) || 0; seen.set(f.c, j + 1); arriving = trayTarget(f.c, j); }
    const p = flightPos(f, t, arriving);
    r.sprite(p.x, p.y, p.r, P.palF.subarray(f.c * 3, f.c * 3 + 3), 0, 0, 1, r.symbols[f.c], p.sh, p.sx, p.sy);
  }
}

/** Is a stream still launching, a bead in the air, or an effect waiting for one? */
export function flightsBusy() { ensure(); return streams.length > 0 || P.flights.length > 0 || settle.length > 0; }
