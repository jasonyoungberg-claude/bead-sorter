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
/** A move's beads all take off within FLIGHT_TOTAL s; the first leave FLIGHT_GAP apart, then speed up. */
export const FLIGHT_TOTAL = 1.4, FLIGHT_GAP = 0.045, FLIGHT_ACCEL = 0.93, FLIGHT_MIN_GAP = 0.012;
/** Pause between the last bead of a color landing and its ripple, chord and haptic (a beat of stillness). */
export const COMPLETE_PAUSE = 0.08;
/** Tray slots a color unlocks open this long after its chord. */
export const UNLOCK_DELAY = 0.3;
/** The win: the board starts flattening into pixel art after WIN_FLATTEN_AT s, over WIN_FLATTEN s; the panel
 * shows at WIN_PANEL_AT s (or at the next tap). */
export const WIN_FLATTEN_AT = 0.5, WIN_FLATTEN = 1.2, WIN_PANEL_AT = 2.0;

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

/** The first gap between launches for a stream of n beads, and the floor it speeds up to. */
export function launchGaps(n: number) {
  const fit = FLIGHT_TOTAL / Math.max(1, n);
  return { gap: Math.min(FLIGHT_GAP, fit), min: Math.min(FLIGHT_MIN_GAP, fit) };
}
/** The gap after one launch: each is a little shorter than the last, down to min. */
export const nextGap = (gap: number, min: number) => Math.max(min, gap * FLIGHT_ACCEL);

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
/** Which note a landing plays: it starts higher the fuller its color already is (progress 0..1), and climbs one
 * note per landing within a run, so the last beads of a color sound near the top. */
export function landingNote(progress: number, run: number) {
  const base = Math.floor(clamp01(progress) * 7);
  return Math.min(NOTE_COUNT - 1, base + Math.min(Math.max(0, Math.floor(run)), 4));
}

/** Haptic strength (primitive scale) for a landing: soft, a little stronger as the color nears done. */
export const landingTick = (progress: number) => 0.2 + 0.15 * clamp01(progress);

/** How far the finished board has flattened into plain pixel art, t s after the win (0 before, 1 when done). */
export function flattenAt(t: number) {
  const p = clamp01((t - WIN_FLATTEN_AT) / WIN_FLATTEN);
  return p * p * (3 - 2 * p);
}
