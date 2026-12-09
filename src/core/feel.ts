// Game feel tuning: timings, motion curves and the landing melody, as pure functions the play screen, sound and
// haptics share. Routine motion stays short and eased out; spectacle is kept for finishing a color and the picture.
import { assertNever } from './result.ts';

/** Seconds. Lift: a short dip (anticipation), then a rise with a small overshoot. */
export const LIFT_TIME = 0.17;
/** Share of LIFT_TIME spent dipping before the rise. */
export const LIFT_DIP = 0.22;
/** Seconds for a deselected bead to fall back into its hole. */
export const FALL_TIME = 0.14;
/** A new selection rises in rings from the tapped bead: the first RING_STEP s apart, and from about RING_TURN s
 * (blended over RING_BLEND s) the ring rate doubles every RING_DOUBLE s. The same for every group size, so a small
 * group starts just like a big one, and no cap: a deeper group just keeps speeding up (ringTimes). */
export const RING_STEP = 0.02, RING_TURN = 0.08, RING_BLEND = 0.04, RING_DOUBLE = 0.06;
/** The rise's clicks and haptic ticks follow the rings, at least RING_CLICK_GAP s apart, at most RING_CLICKS. */
export const RING_CLICK_GAP = 0.03, RING_CLICKS = 8;
/** Launch pacing, in seconds between beads of one move: the first leave LAUNCH_START apart, easing (over about
 * LAUNCH_EASE s) toward a steady LAUNCH_STEADY, and from about LAUNCH_TURN s the launch rate doubles every
 * LAUNCH_DOUBLE s for as long as the move lasts, whatever its size (no cap). The turn into doubling is blended over
 * about LAUNCH_BLEND s, so the pace never changes with a corner. A steady start lets fast players have several
 * colors in the air at once. */
export const LAUNCH_START = 0.06, LAUNCH_STEADY = 0.03, LAUNCH_EASE = 0.2, LAUNCH_TURN = 1.3, LAUNCH_BLEND = 0.4;
export const LAUNCH_DOUBLE = 1;
/** Seconds a landing melody note rings (chords ring longer), and how long notes stay quiet after a chord. */
export const NOTE_RING = 0.4, CHORD_HUSH = 0.5;
/** Pause between the last bead of a color landing and its ripple, chord and haptic (a beat of stillness). */
export const COMPLETE_PAUSE = 0.08;
/** Tray slots a color unlocks open this long after its chord. */
export const UNLOCK_DELAY = 0.3;
/** The win: the board eases out to fit over WIN_FIT s while the top bar and tray fade away from WIN_PRESENT_AT s
 * (over WIN_FADE s) so the picture sits alone; as the zoom settles (WIN_WAVE_AT s) a wave runs through every bead,
 * each jumping up like a selected bead (jumpCurve) with a glint; the panel shows WIN_PANEL_BEAT s after the last
 * bead lands (winPanelDelay; or at the next
 * tap), when the bar and tray fade back. */
export const WIN_PRESENT_AT = 0.3, WIN_FADE = 0.5, WIN_FIT = 0.9, WIN_WAVE_AT = 0.75, WIN_PANEL_BEAT = 0.15;
/** The win wave's jump: seconds a bead hangs at the top between rising and falling, and the whole jump. */
export const JUMP_HANG = 0.05, JUMP_TIME = LIFT_TIME + JUMP_HANG + FALL_TIME;
/** Seconds from the win to its panel: a beat after the last bead's jump, which starts `cross` s into the wave (the
 * wave front's time to the farthest bead); null when there is no wave (reduced motion): a beat after the zoom. */
export function winPanelDelay(cross: number | null) {
  return (cross === null ? WIN_FIT : WIN_WAVE_AT + Math.max(0, cross) + JUMP_TIME) + WIN_PANEL_BEAT;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Height of a lifting bead, p = time since its lift started / LIFT_TIME: dips slightly below 0, then rises to 1
 * with a small overshoot. Without the dip (reduced motion) it only rises. */
export function liftCurve(p: number, dip = true): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (dip && p < LIFT_DIP) return -0.25 * Math.sin((p / LIFT_DIP) * Math.PI);
  const q = dip ? (p - LIFT_DIP) / (1 - LIFT_DIP) : p, c1 = 1.2, c3 = c1 + 1, u = q - 1;
  return 1 + c3 * u * u * u + c1 * u * u; // ease-out-back
}

/** Height of a falling bead, p = time since its fall started / FALL_TIME: accelerates like a dropped object. */
export const fallCurve = (p: number) => 1 - clamp01(p) ** 2;
/** Height of a bead a seconds after the win wave reached it: rises like a selected bead (liftCurve), hangs
 * JUMP_HANG s, then falls back like a deselected one (fallCurve); 0 before and after. */
export function jumpCurve(a: number, dip = true) {
  if (a <= 0 || a >= JUMP_TIME) return 0;
  if (a < LIFT_TIME) return liftCurve(a / LIFT_TIME, dip);
  if (a < LIFT_TIME + JUMP_HANG) return 1;
  return fallCurve((a - LIFT_TIME - JUMP_HANG) / FALL_TIME);
}
/** Inverse of fallCurve: where in the fall a bead at height h is (to start a fall from a bead's current height). */
export const fallStart = (h: number) => Math.sqrt(1 - clamp01(h));

/** Seconds a bead flies over dist CSS px: grows with the square root of the distance. */
export function flightTime(dist: number, reduced = false) {
  const t = 0.2 + 0.2 * Math.min(1, Math.sqrt(Math.max(0, dist) / 700));
  return reduced ? t * 0.6 : t;
}
/** Height of a flight's arc at its middle, in CSS px: a shallow throw. */
export const flightArc = (dist: number, reduced = false) => (reduced ? 0 : Math.min(44, Math.max(0, dist) * 0.16));

/** Smooth ramp: 0 well before x = 0, x well after, blended over about w (softplus). */
const softRamp = (x: number, w: number) => Math.max(x, 0) + w * Math.log1p(Math.exp(-Math.abs(x) / w));
/** Seconds until the next launch, for a bead launched t s after its move's first. One smooth curve in time:
 * gap(t) = S · (1 + (A/S − 1) e^(−t/E)) · 2^(−(softRamp(t − T) − softRamp(−T)) / D). The first factor eases from A to
 * S; the second is 1 at the start and halves the gap every D s once t is well past T (the rate doubles). Both
 * have smooth slopes, so the pace never turns a corner, and it depends only on time, never on the move's size. */
export function launchGap(t: number) {
  const u = Math.max(0, t), S = LAUNCH_STEADY, ease = 1 + (LAUNCH_START / S - 1) * Math.exp(-u / LAUNCH_EASE);
  const ramp = softRamp(u - LAUNCH_TURN, LAUNCH_BLEND) - softRamp(-LAUNCH_TURN, LAUNCH_BLEND);
  return S * ease * 2 ** (-ramp / LAUNCH_DOUBLE);
}

/** Seconds between ring k and ring k + 1 of a rising selection, for a ring that starts t s after the tap. */
export function ringGap(t: number) {
  const u = Math.max(0, t), ramp = softRamp(u - RING_TURN, RING_BLEND) - softRamp(-RING_TURN, RING_BLEND);
  return RING_STEP * 2 ** (-ramp / RING_DOUBLE);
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
  const out = [0];
  for (let d = 1; d <= n && out.length < RING_CLICKS; d++) {
    const t = times[d]!;
    if (t - out[out.length - 1]! >= RING_CLICK_GAP) out.push(t);
  }
  return out;
}
/** When a new selection's outlines fade in, on every bead at once: right at the tap (over OUTLINE_START_FADE s),
 * over the second half of the lift wave, or once the last ring is up. Never faster than OUTLINE_MIN_FADE s. */
export const OUTLINE_TIMINGS = ['start', 'middle', 'end'] as const;
export type OutlineTiming = (typeof OUTLINE_TIMINGS)[number];
export const OUTLINE_TIMING: OutlineTiming = 'start';
export const OUTLINE_MIN_FADE = 0.1, OUTLINE_START_FADE = 0.12;
/** When a selection's outline fade starts and ends, in s from the tap, for a wave whose last ring starts at `last`. */
export function outlineSpan(last: number, when: OutlineTiming = OUTLINE_TIMING) {
  const end = Math.max(0, last) + LIFT_TIME;
  switch (when) {
    case 'start': return { from: 0, to: OUTLINE_START_FADE };
    case 'middle': return { from: Math.min(end / 2, end - OUTLINE_MIN_FADE), to: end };
    case 'end': return { from: end + 0.04, to: end + 0.04 + OUTLINE_MIN_FADE };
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
export const landingTick = (progress: number) => 0.4 + 0.25 * clamp01(progress);

/** How far the top bar and tray have faded away for the win, t s after it started; panelT s after the panel
 * showed (negative: not yet). 0: all there, 1: gone. */
export function presentAt(t: number, panelT: number) {
  const smooth = (p: number) => { const q = clamp01(p); return q * q * (3 - 2 * q); };
  return smooth((t - WIN_PRESENT_AT) / WIN_FADE) * (1 - smooth(panelT / WIN_FADE * 1.5));
}
