// Game feel tuning: timings, motion curves and the landing melody, as pure functions the play screen, sound and
// haptics share. Routine motion stays short and eased out; spectacle is kept for finishing a color and the picture.
import { assertNever } from './result.ts';
import { feel, FEEL_DEFAULTS, OUTLINE_TIMINGS } from './feel-tuning.ts';
import type { OutlineTiming } from './feel-tuning.ts';
export { OUTLINE_TIMINGS };
export type { OutlineTiming };

// The constants below are the defaults (core/feel-tuning.ts FEEL_DEFAULTS); code that times or plays something reads
// the live value from feel(), which the developer menu's Game feel screen can change while the game runs.
const D = FEEL_DEFAULTS;
/** Seconds. Lift: a short dip (anticipation), then a rise with a small overshoot. */
export const LIFT_TIME = D.liftTime;
/** Share of LIFT_TIME spent dipping before the rise. */
export const LIFT_DIP = D.liftDip;
/** Seconds for a deselected bead to fall back into its hole. */
export const FALL_TIME = D.fallTime;
/** A new selection rises in rings from the tapped bead: the first RING_STEP s apart, and from about RING_TURN s
 * (blended over RING_BLEND s) the ring rate doubles every RING_DOUBLE s. The same for every group size, so a small
 * group starts just like a big one, and no cap: a deeper group just keeps speeding up (ringTimes). */
export const RING_STEP = D.ringStep, RING_TURN = D.ringTurn, RING_BLEND = D.ringBlend, RING_DOUBLE = D.ringDouble;
/** The rise's clicks and haptic ticks follow the rings, at least RING_CLICK_GAP s apart, at most RING_CLICKS. */
export const RING_CLICK_GAP = D.ringClickGap, RING_CLICKS = D.ringClicks;
/** Launch pacing, in seconds between beads of one move: the first leave LAUNCH_START apart, easing (over about
 * LAUNCH_EASE s) toward a steady LAUNCH_STEADY, and from about LAUNCH_TURN s the launch rate doubles every
 * LAUNCH_DOUBLE s for as long as the move lasts, whatever its size (no cap). The turn into doubling is blended over
 * about LAUNCH_BLEND s, so the pace never changes with a corner. A steady start lets fast players have several
 * colors in the air at once. */
export const LAUNCH_START = D.launchStart, LAUNCH_STEADY = D.launchSteady, LAUNCH_EASE = D.launchEase;
export const LAUNCH_TURN = D.launchTurn, LAUNCH_BLEND = D.launchBlend, LAUNCH_DOUBLE = D.launchDouble;
/** Seconds a landing melody note rings (chords ring longer), and how long notes stay quiet after a chord. */
export const NOTE_RING = 0.4, CHORD_HUSH = 0.5;
/** Pause between the last bead of a color landing and its ripple, chord and haptic (a beat of stillness). */
export const COMPLETE_PAUSE = D.completePause;
/** Tray slots a color unlocks open this long after its chord. */
export const UNLOCK_DELAY = D.unlockDelay;
/** The win: the board eases out to fit over WIN_FIT s while the top bar and tray fade away from WIN_PRESENT_AT s
 * (over WIN_FADE s) so the picture sits alone; as the zoom settles (WIN_WAVE_AT s) a wave runs through every bead,
 * each jumping up like a selected bead (jumpCurve) with a glint; the panel shows WIN_PANEL_BEAT s after the last
 * bead lands (winPanelDelay; or at the next tap), when the bar and tray fade back. */
export const WIN_PRESENT_AT = D.winPresentAt, WIN_FADE = D.winFade, WIN_FIT = D.winFit, WIN_WAVE_AT = D.winWaveAt;
export const WIN_PANEL_BEAT = D.winPanelBeat;
/** The win wave's jump: seconds a bead hangs at the top between rising and falling, and the whole jump. */
export const JUMP_HANG = D.jumpHang, JUMP_TIME = LIFT_TIME + JUMP_HANG + FALL_TIME;
/** The whole jump with the live tuning: rise, hang and fall. */
export const jumpTime = () => { const f = feel(); return f.liftTime + f.jumpHang + f.fallTime; };
/** Seconds from the win to its panel: a beat after the last bead's jump, which starts `cross` s into the wave (the
 * wave front's time to the farthest bead); null when there is no wave (reduced motion): a beat after the zoom. */
export function winPanelDelay(cross: number | null) {
  const f = feel();
  return (cross === null ? f.winFit : f.winWaveAt + Math.max(0, cross) + jumpTime()) + f.winPanelBeat;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Height of a lifting bead, p = time since its lift started / LIFT_TIME: dips slightly below 0, then rises to 1
 * with a small overshoot. Without the dip (reduced motion) it only rises. */
export function liftCurve(p: number, dip = true): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const dp = feel().liftDip;
  if (dip && p < dp) return -0.25 * Math.sin((p / dp) * Math.PI);
  const q = dip && dp > 0 ? (p - dp) / (1 - dp) : p, c1 = 1.2, c3 = c1 + 1, u = q - 1;
  return 1 + c3 * u * u * u + c1 * u * u; // ease-out-back
}

/** Height of a falling bead, p = time since its fall started / FALL_TIME: accelerates like a dropped object, or with
 * feel().fallSoft (0..1) blends toward easing into its hole (smoothstep), which lands with no speed left. */
export function fallCurve(p: number, soft = feel().fallSoft) {
  const q = clamp01(p);
  return 1 - ((1 - soft) * q * q + soft * q * q * (3 - 2 * q));
}
/** Height of a bead a seconds after the win wave reached it: rises like a selected bead (liftCurve), hangs
 * JUMP_HANG s, then falls back like a deselected one (fallCurve); 0 before and after. */
export function jumpCurve(a: number, dip = true) {
  const f = feel();
  if (a <= 0 || a >= jumpTime()) return 0;
  if (a < f.liftTime) return liftCurve(a / f.liftTime, dip);
  if (a < f.liftTime + f.jumpHang) return 1;
  return fallCurve((a - f.liftTime - f.jumpHang) / f.fallTime);
}
/** Inverse of fallCurve: where in the fall a bead at height h is (to start a fall from a bead's current height). */
export function fallStart(h: number, soft = feel().fallSoft) {
  const d = 1 - clamp01(h); // how far it has dropped: the blend of q² and smoothstep(q), both rising, so bisect
  if (soft <= 0) return Math.sqrt(d);
  let lo = 0, hi = 1;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (1 - fallCurve(m, soft) < d) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** Seconds a bead flies over dist CSS px: grows with the square root of the distance. */
export function flightTime(dist: number, reduced = false) {
  const f = feel(), t = f.flightBase + f.flightExtra * Math.min(1, Math.sqrt(Math.max(0, dist) / 700));
  return reduced ? t * 0.6 : t;
}
/** Height of a flight's arc at its middle, in CSS px: a shallow throw. */
export const flightArc = (dist: number, reduced = false) => (reduced ? 0 : Math.min(feel().flightArc, Math.max(0, dist) * 0.16));

/** Smooth ramp: 0 well before x = 0, x well after, blended over about w (softplus). */
const softRamp = (x: number, w: number) => Math.max(x, 0) + w * Math.log1p(Math.exp(-Math.abs(x) / w));
/** Seconds until the next launch, for a bead launched t s after its move's first. One smooth curve in time:
 * gap(t) = S · (1 + (A/S − 1) e^(−t/E)) · 2^(−(softRamp(t − T) − softRamp(−T)) / D). The first factor eases from A to
 * S; the second is 1 at the start and halves the gap every D s once t is well past T (the rate doubles). Both
 * have smooth slopes, so the pace never turns a corner, and it depends only on time, never on the move's size. */
export function launchGap(t: number) {
  const f = feel(), u = Math.max(0, t), S = f.launchSteady, ease = 1 + (f.launchStart / S - 1) * Math.exp(-u / f.launchEase);
  const ramp = softRamp(u - f.launchTurn, f.launchBlend) - softRamp(-f.launchTurn, f.launchBlend);
  return S * ease * 2 ** (-ramp / f.launchDouble);
}

/** Seconds between ring k and ring k + 1 of a rising selection, for a ring that starts t s after the tap. */
export function ringGap(t: number) {
  const f = feel(), u = Math.max(0, t), ramp = softRamp(u - f.ringTurn, f.ringBlend) - softRamp(-f.ringTurn, f.ringBlend);
  return f.ringStep * 2 ** (-ramp / f.ringDouble);
}
/** Seconds from the tap until rings 0 .. n start to rise (into `out` when it is long enough, to reuse it). */
export function ringTimes(n: number, out?: Float64Array) {
  const a = out && out.length > n ? out : new Float64Array(n + 1);
  a[0] = 0;
  for (let d = 1; d <= n; d++) a[d] = a[d - 1]! + ringGap(a[d - 1]!);
  return a;
}
/** When the rise's clicks play (s from the tap): with the rings 0 .. n (times from ringTimes), skipping rings that
 * come sooner than RING_CLICK_GAP after the last click, at most RING_CLICKS. */
export function ringClicks(times: ArrayLike<number>, n: number) {
  const f = feel(), out = [0];
  for (let d = 1; d <= n && out.length < f.ringClicks; d++) {
    const t = times[d]!;
    if (t - out[out.length - 1]! >= f.ringClickGap) out.push(t);
  }
  return out;
}
/** When a new selection's outlines fade in, on every bead at once (feel().outlineTiming): right at the tap, over the
 * second half of the lift wave, or once the last ring is up; over feel().outlineFade s (at least that, mid-wave). */
export const OUTLINE_TIMING: OutlineTiming = D.outlineTiming;
export const OUTLINE_MIN_FADE = 0.1, OUTLINE_START_FADE = D.outlineFade;
/** When a selection's outline fade starts and ends, in s from the tap, for a wave whose last ring starts at `last`. */
export function outlineSpan(last: number, when: OutlineTiming = feel().outlineTiming) {
  const f = feel(), end = Math.max(0, last) + f.liftTime, fade = Math.max(0.02, f.outlineFade);
  switch (when) {
    case 'start': return { from: 0, to: fade };
    case 'middle': return { from: Math.min(end / 2, end - Math.max(OUTLINE_MIN_FADE, fade)), to: end };
    case 'end': return { from: end + 0.04, to: end + 0.04 + fade };
    default: return assertNever(when);
  }
}
/** How strongly the beads of a selection show their outline `a` s after the tap (0 .. 1, eased), for its span. */
export const outlineAmount = (a: number, span: { from: number; to: number }) => {
  const x = clamp01((a - span.from) / (span.to - span.from));
  return x * x * (3 - 2 * x);
};

/** Scale of a bead that landed tau s ago: squashes to 0.92 on contact, overshoots a little, rests at 1. */
export function landScale(tau: number) {
  if (tau < 0 || tau > 0.3) return 1;
  return 1 - 0.08 * Math.exp(-tau * 14) * Math.cos(tau * 38);
}

/** Major pentatonic: any two notes sound well together, so overlapping landings never clash. */
export const PENTATONIC = [0, 2, 4, 7, 9] as const;
/** Notes in the landing melody (two and a half octaves). */
export const NOTE_COUNT = 12;
/** Semitones above the melody's root for note k (0 .. NOTE_COUNT - 1). */
export function noteSemitones(k: number) {
  const j = Math.min(NOTE_COUNT - 1, Math.max(0, Math.floor(k)));
  return 12 * Math.floor(j / 5) + PENTATONIC[j % 5]!;
}
/** The home note: a color's last bead lands on it, and its completion chord is built up to it. */
export const HOME_NOTE = 10;
/** The completion chord (major triad below the home note, then the home note on top). */
export const CHORD_NOTES = [5, 7, 8, HOME_NOTE] as const;
/** Which note a landing plays: it starts higher the fuller its color already is (progress 0..1) and climbs one note
 * per landing within a run, rolling back down after five like a harp (a long run never sticks on one note), staying
 * below the home note; the bead that finishes the color lands on the home note. */
export function landingNote(progress: number, run: number) {
  if (progress >= 1) return HOME_NOTE;
  const base = Math.floor(clamp01(progress) * 6);
  return Math.min(HOME_NOTE - 1, base + (Math.max(0, Math.floor(run)) % 5));
}
/** Gain for one landing click when `rate` landings a second are playing: stacked clicks add up roughly with the
 * square root of their number, so a big move sounds denser, not louder. */
export const clickGain = (rate: number) => 1 / Math.sqrt(Math.max(1, rate / 8));

/** Haptic strength (primitive scale) for a landing: light, a little stronger as the color nears done. */
export const landingTick = (progress: number) => { const f = feel(); return f.hapticLandBase + f.hapticLandTop * clamp01(progress); };

/** How far the top bar and tray have faded away for the win, t s after it started; panelT s after the panel
 * showed (negative: not yet). 0: all there, 1: gone. */
export function presentAt(t: number, panelT: number) {
  const smooth = (p: number) => { const q = clamp01(p); return q * q * (3 - 2 * q); };
  const f = feel();
  return smooth((t - f.winPresentAt) / f.winFade) * (1 - smooth(panelT / f.winFade * 1.5));
}
