// Game feel tuning: timings, motion curves and the landing melody, as pure functions the play screen, sound and
// haptics share. Routine motion stays short and eased out; spectacle is kept for finishing a color and the picture.

/** Seconds. Lift: a short dip (anticipation), then a rise with a small overshoot. */
export const LIFT_TIME = 0.17;
/** Share of LIFT_TIME spent dipping before the rise. */
export const LIFT_DIP = 0.22;
/** Seconds for a deselected bead to fall back into its hole. */
export const FALL_TIME = 0.14;
/** Seconds between rings of a rising selection, and the cap on the whole wave. */
export const RING_STEP = 0.02, RING_SPREAD = 0.3;
/** Launch pacing, in seconds between beads of one move: the first leave LAUNCH_START apart, easing smoothly to a
 * steady LAUNCH_STEADY. A move that would take longer than LAUNCH_CAP s at that pace speeds up after LAUNCH_HOLD
 * beads, only as much as it needs to finish in LAUNCH_CAP s (launchRamp). A steady pace lets fast players have
 * several colors in the air at once. */
export const LAUNCH_START = 0.06, LAUNCH_STEADY = 0.03, LAUNCH_EASE = 4, LAUNCH_HOLD = 40, LAUNCH_CAP = 5;
/** Seconds a landing melody note rings (chords ring longer), and how long notes stay quiet after a chord. */
export const NOTE_RING = 0.4, CHORD_HUSH = 0.5;
/** Pause between the last bead of a color landing and its ripple, chord and haptic (a beat of stillness). */
export const COMPLETE_PAUSE = 0.08;
/** Tray slots a color unlocks open this long after its chord. */
export const UNLOCK_DELAY = 0.3;
/** The win: a wave of hops and a glint run through every bead while the board eases out to fit, the top bar and
 * tray fade away from WIN_PRESENT_AT s (over WIN_FADE s) so the picture sits alone, and the panel shows at
 * WIN_PANEL_AT s (or at the next tap), when they fade back. */
export const WIN_PRESENT_AT = 0.3, WIN_FADE = 0.5, WIN_PANEL_AT = 2.6;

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
/** Inverse of fallCurve: where in the fall a bead at height h is (to start a fall from a bead's current height). */
export const fallStart = (h: number) => Math.sqrt(1 - clamp01(h));

/** Seconds a bead flies over dist CSS px: grows with the square root of the distance. */
export function flightTime(dist: number, reduced = false) {
  const t = 0.2 + 0.2 * Math.min(1, Math.sqrt(Math.max(0, dist) / 700));
  return reduced ? t * 0.6 : t;
}
/** Height of a flight's arc at its middle, in CSS px: a shallow throw. */
export const flightArc = (dist: number, reduced = false) => (reduced ? 0 : Math.min(44, Math.max(0, dist) * 0.16));

const easeGap = (k: number) => LAUNCH_STEADY + (LAUNCH_START - LAUNCH_STEADY) * Math.exp(-Math.max(0, k) / LAUNCH_EASE);
/** How much faster than the steady pace a move launches x = (k - LAUNCH_HOLD) / ramp beads into its speed-up:
 * 1 + x² / (1 + x). It starts with zero slope (no visible step) and then grows in proportion to x, which in time
 * is a steady exponential speed-up: the launch rate keeps doubling at an even pace instead of exploding at the
 * end (a 1 + x² curve sends most of a big move off in the last instant). */
const speedUp = (x: number) => 1 + (x * x) / (1 + x);
/** Its integral, for summing a move's gaps in closed form: ∫ dx / speedUp(x) = ∫ (1 + x) / (x² + x + 1) dx. */
const speedUpInt = (x: number) => 0.5 * Math.log(x * x + x + 1) + Math.atan((2 * x + 1) / Math.sqrt(3)) / Math.sqrt(3);
/** Seconds between the launch of bead k of a move and bead k + 1. One smooth curve: slow at first, easing to a
 * steady pace, then, for a move with a finite `ramp` (launchRamp), speeding up gradually past LAUNCH_HOLD beads. */
export function launchGap(k: number, ramp = Infinity) {
  return ramp === Infinity ? easeGap(k) : easeGap(k) / speedUp(Math.max(0, k - LAUNCH_HOLD) / ramp);
}
/** The ramp for launchGap that lets beads `from` .. n - 1 of a move all launch within `budget` s: Infinity when the
 * steady pace already fits, else the gentlest speed-up that does (smaller ramp: faster). Sums the speed-up in
 * closed form (speedUpInt), so it costs the same for any move size. */
export function launchRamp(from: number, n: number, budget = LAUNCH_CAP) {
  const last = n - 1; // gaps run from bead `from` to bead n - 1
  let head = 0;
  for (let k = Math.max(0, from); k < Math.min(LAUNCH_HOLD, last); k++) head += easeGap(k);
  const a = Math.max(from, LAUNCH_HOLD) - LAUNCH_HOLD, b = last - LAUNCH_HOLD;
  if (b <= a) return Infinity;
  const left = budget - head;
  if (head + LAUNCH_STEADY * (b - a) <= budget) return Infinity;
  if (left <= 0) return 1e-3;
  const tail = (r: number) => LAUNCH_STEADY * r * (speedUpInt(b / r) - speedUpInt(a / r));
  let lo = Math.log(1e-3), hi = Math.log(1e8);
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (tail(Math.exp(m)) > left) hi = m; else lo = m; }
  return Math.exp(lo);
}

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
