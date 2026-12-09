// Lifted board beads: a new selection rises cell by cell from the tapped bead, beads waiting to fly stay up, and
// deselected beads fall back. Drawn as sprites over the board so a lifted bead is never clipped by its cell.
import { P, renderer, now, reducedMotion } from './state.ts';
import type { PlaySel } from './state.ts';
import type { Renderer } from '../render/renderer.ts';
import type { Game } from '../core/game.ts';
import { sfx } from '../platform/audio.ts';
import { haptic } from '../platform/haptics.ts';
import { liftCurve, fallCurve, fallStart, ringTimes, ringClicks, outlineAmount, outlineSpan } from '../core/feel.ts';
import { feel } from '../core/feel-tuning.ts';

// Renderer flag values per cell (the board shader leaves lifted cells as empty holes when zoomed in).
export const LIFTED = 1, WAITING = 2, FALLING = 3;
const KEEP = 4; // temporary while a selection changes
/** Below this cell size (CSS px) beads are too small to lift; the board shader draws selections flat. */
export const LIFT_MIN_SCALE = 5;
/** How far a lifted bead rises, in cells (developer menu: Game feel). */
export const liftHeight = () => feel().liftHeight;
const RISE = () => feel().liftTime, FALL = () => feel().fallTime; // seconds
const WIGGLE = 0.16; // seconds of the side-to-side wiggle when a tap can't use the selection

/** Per cell: when its selection's outline starts fading in and is fully on (outlineSpan), as times like now(). */
let outlineFrom: Float32Array = null!, outlineTo: Float32Array = null!;
let rings = new Float64Array(64); // ring start times (core/feel.ts ringTimes), grown as deeper groups need
let game: Game | null = null, liftAt: Float32Array = null!, falling: number[] | null = null, fallEnd = 0, riseEnd = 0, wiggleAt = -1;
function ensure() {
  if (game === P.game) return;
  game = P.game; falling = null; fallEnd = riseEnd = 0;
  liftAt = game ? new Float32Array(game.w * game.h) : null!;
  outlineFrom = game ? new Float32Array(game.w * game.h) : null!;
  outlineTo = game ? new Float32Array(game.w * game.h) : null!;
}

/** Switch the lifted selection from old to sel (either may be null or a tray selection). New cells rise in rings
 * from the tapped bead, slowly at first and then faster (core/feel.ts ringTimes, the same for any group size), with
 * clicks and ticks that follow the rings and fade; cells that leave the selection fall. */
export function changeLift(old: PlaySel | null, sel: PlaySel | null) {
  ensure();
  const r = renderer, f = r.flags, t = now();
  const board = sel && sel.src === 'board';
  let maxD = 0;
  if (board) for (let k = 0; k < sel.cells.length; k++) {
    const j = sel.cells[k]!;
    if (f[j] !== LIFTED) { const d = sel.depth ? sel.depth[k]! : 0; if (d > maxD) maxD = d; }
  }
  if (rings.length <= maxD) rings = new Float64Array(Math.max(maxD + 1, rings.length * 2));
  const at = ringTimes(maxD, rings), span = outlineSpan(at[maxD]!);
  let fresh = 0;
  if (board) for (let k = 0; k < sel.cells.length; k++) {
    const j = sel.cells[k]!;
    if (f[j] !== LIFTED) { liftAt[j] = t + at[sel.depth ? sel.depth[k]! : 0]!; outlineFrom[j] = t + span.from; outlineTo[j] = t + span.to; fresh++; }
    r.setFlag(j, KEEP);
  }
  if (old && old.src === 'board') {
    const drop: number[] = [];
    for (const j of old.cells) if (f[j] === LIFTED) drop.push(j);
    if (drop.length) dropCells(drop, t);
  }
  if (board) for (const j of sel.cells) r.setFlag(j, LIFTED);
  if (fresh) {
    riseEnd = Math.max(riseEnd, t + at[maxD]! + RISE());
    const waves = ringClicks(at, maxD);
    sfx.rise(waves);
    if (!sel!.single) haptic.rise(waves);
  }
}

function dropCells(cells: number[], t: number) {
  finishFall();
  const r = renderer;
  for (const j of cells) {
    const h = height(j, t, LIFTED);
    liftAt[j] = t - fallStart(h) * FALL(); // start the fall from the bead's current height
    r.setFlag(j, FALLING);
  }
  falling = cells; fallEnd = t + FALL();
}
function finishFall() {
  if (!falling) return;
  const r = renderer;
  for (const j of falling) if (r.flags[j] === FALLING) r.setFlag(j, 0);
  falling = null;
}

/** Mark board cells as committed to a move but not launched yet: they stay (or quickly get) lifted. */
export function holdCells(cells: Int32Array) {
  ensure();
  const r = renderer, t = now();
  for (const j of cells) {
    const fl = r.flags[j];
    if (fl !== LIFTED && fl !== WAITING) { liftAt[j] = fl === FALLING ? t - height(j, t, FALLING) * RISE() : t; riseEnd = Math.max(riseEnd, t + RISE()); }
    r.setFlag(j, WAITING);
  }
}

/** 0 (resting) .. 1 (fully lifted) for cell j with flag fl at time t. */
export function height(j: number, t: number, fl = renderer.flags[j]) {
  if (fl === FALLING) return fallCurve((t - liftAt[j]!) / FALL());
  if (fl === LIFTED || fl === WAITING || fl === KEEP) return liftCurve((t - liftAt[j]!) / RISE(), !reducedMotion());
  return 0;
}

/** The lifted selection shakes its head once (a tap it can't be used for); no sound, no haptic. */
export function wiggle() { ensure(); wiggleAt = now(); }
/** Sideways offset of lifted beads at time t, in CSS px. */
function wiggleX(t: number) {
  const a = t - wiggleAt;
  return a >= 0 && a < WIGGLE && !reducedMotion() ? 2.5 * Math.sin(a * 2 * Math.PI / 0.075) * (1 - a / WIGGLE) : 0;
}

/** Is anything lifted or moving up or down (keeps the frame loop running)? */
export function liftBusy(t: number) { ensure(); return t < riseEnd || !!falling || t - wiggleAt < WIGGLE; }

/** Per frame: end finished falls, then draw lifted beads that are on screen. */
export function drawLifted(r: Renderer, t: number) {
  ensure();
  if (falling && t >= fallEnd) finishFall();
  const g = P.game, v = P.view, s = v.scale;
  if (s < LIFT_MIN_SCALE) return;
  const br = P.boardRect, fl = r.flags, cells = r.cells, pal = P.palF, wx = wiggleX(t);
  const x0 = Math.max(0, Math.floor((br.x - v.tx) / s)), x1 = Math.min(g.w - 1, Math.floor((br.x + br.w - v.tx) / s));
  const lh = liftHeight(), y0 = Math.max(0, Math.floor((br.y - v.ty) / s - lh)), y1 = Math.min(g.h - 1, Math.floor((br.y + br.h - v.ty) / s + lh));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0, i = y * g.w + x0; x <= x1; x++, i++) {
      const f = fl[i];
      if (!f) continue;
      const c = cells[i * 4 + 2]! | (cells[i * 4 + 3]! << 8);
      if (!c) continue;
      const e = height(i, t, f), rad = s / 2 * (1 + 0.08 * e);
      // Outlines fade in on every bead together (outlineSpan: at the tap, mid-wave or at the end). The sprite shader lifts
      // an outlined bead by 0.06 of its size; that nudge follows the height instead, so the bead doesn't step up again.
      // The drop shadow grows with the height too, so it fades in on the way up and out on the way down.
      const up = Math.min(1, Math.max(0, e));
      r.setLift(i, up); // the hole under it opens as it rises (render/bead-styles.ts styledCell)
      // A falling bead's outline fades out with its height, and its nudge with it, so it doesn't step down when let go.
      const sel = f === LIFTED ? outlineAmount(t, { from: outlineFrom[i]!, to: outlineTo[i]! }) : f === FALLING ? up : 0;
      const nudge = f === LIFTED || f === FALLING ? up : 0;
      r.sprite(v.tx + (x + 0.5) * s + (f === LIFTED ? wx : 0), v.ty + (y + 0.5 - lh * e) * s - (nudge - sel) * 0.12 * rad, rad,
        pal.subarray(c * 3, c * 3 + 3), 0, sel, 1, r.symbols[c], up);
    }
  }
}
