// Live game feel tuning: every number the developer menu's Game feel screen can change (timings, pacing, levels,
// haptic strengths), their defaults and ranges, a parser for stored values, and the tuning in use now. Outside
// developer mode the tuning is always FEEL_DEFAULTS. core/feel.ts and the play screen, sound and haptics read feel().

/** When a new selection's outlines fade in, on every bead at once: right at the tap, over the second half of the
 * lift wave, or once the last ring is up. */
export const OUTLINE_TIMINGS = ['start', 'middle', 'end'] as const;
export type OutlineTiming = (typeof OUTLINE_TIMINGS)[number];
export const isOutlineTiming = (v: unknown): v is OutlineTiming => OUTLINE_TIMINGS.some((x) => x === v);

/** The tunable numbers, in the order the developer menu lists them. Times are seconds. */
export const FEEL_NUMBERS = [
  // Launch pacing (flights.ts): launchStart easing to launchSteady over about launchEase, then from about launchTurn
  // (blended over launchBlend) the launch rate doubles every launchDouble.
  'launchStart', 'launchSteady', 'launchEase', 'launchTurn', 'launchBlend', 'launchDouble',
  // Flights: flightBase + flightExtra · √(distance / 700 px) long, arcing at most flightArc px.
  'flightBase', 'flightExtra', 'flightArc',
  // Selection lift (lift.ts): rise time, share spent dipping first, height in cells, fall time and how softly the fall
  // lands (0: speeds up like a dropped object, 1: eases into the hole); rings ringStep apart,
  // speeding up from ringTurn (blended over ringBlend) so the ring rate doubles every ringDouble; outline fade time.
  'liftTime', 'liftDip', 'liftHeight', 'fallTime', 'fallSoft', 'ringStep', 'ringTurn', 'ringBlend', 'ringDouble', 'outlineFade',
  // Color complete (moves.ts, effects.ts): pause before the ripple and chord, tray slots opening after it, the
  // ripple's time across the board and each bead's hop.
  'completePause', 'unlockDelay', 'rippleCross', 'rippleHop',
  // Win (effects.ts): zoom out, wave start and its time across the board, the jump's hang at the top, the panel's
  // beat after the wave; the top bar and tray fade out from winPresentAt over winFade.
  'winFit', 'winWaveAt', 'winCross', 'jumpHang', 'winPanelBeat', 'winPresentAt', 'winFade',
  // Sound (audio.ts): overall volume; landing, takeoff and pickup click levels; melody and chord levels (×); at most
  // maxClickRate clicks a second; at most one melody note per noteGap; the rise's clicks ringClickGap apart, at most
  // ringClicks.
  'volume', 'landVolume', 'takeoffVolume', 'pickVolume', 'melodyVolume', 'chordVolume', 'maxClickRate', 'noteGap',
  'ringClickGap', 'ringClicks',
  // Haptics (haptics.ts): every strength ×, a landing's tick (base, plus top as the color fills), at most one
  // routine tick per hapticGap.
  'hapticStrength', 'hapticLandBase', 'hapticLandTop', 'hapticGap',
] as const;
export type FeelNumber = (typeof FEEL_NUMBERS)[number];

export type FeelTuning = Record<FeelNumber, number> & { outlineTiming: OutlineTiming };

export const FEEL_DEFAULTS: Readonly<FeelTuning> = {
  launchStart: 0.06, launchSteady: 0.03, launchEase: 0.2, launchTurn: 1.3, launchBlend: 0.4, launchDouble: 1,
  flightBase: 0.2, flightExtra: 0.2, flightArc: 44,
  liftTime: 0.17, liftDip: 0.22, liftHeight: 0.14, fallTime: 0.14, fallSoft: 0,
  ringStep: 0.02, ringTurn: 0.08, ringBlend: 0.04, ringDouble: 0.06, outlineFade: 0.12, outlineTiming: 'start',
  completePause: 0.08, unlockDelay: 0.3, rippleCross: 1, rippleHop: 0.25,
  winFit: 0.9, winWaveAt: 0.75, winCross: 1.4, jumpHang: 0.05, winPanelBeat: 0.15, winPresentAt: 0.3, winFade: 0.5,
  volume: 1, landVolume: 0.225, takeoffVolume: 0.16, pickVolume: 0.32, melodyVolume: 1, chordVolume: 1,
  maxClickRate: 60, noteGap: 0.09, ringClickGap: 0.03, ringClicks: 8,
  hapticStrength: 1, hapticLandBase: 0.4, hapticLandTop: 0.25, hapticGap: 0.05,
};

/** [min, max, step] for each number (the developer menu's sliders use the same ranges). */
export const FEEL_RANGES: Readonly<Record<FeelNumber, readonly [min: number, max: number, step: number]>> = {
  launchStart: [0.005, 0.2, 0.005], launchSteady: [0.0025, 0.1, 0.0025], launchEase: [0.02, 1, 0.02],
  launchTurn: [0, 5, 0.1], launchBlend: [0.05, 1.5, 0.05], launchDouble: [0.2, 5, 0.1],
  flightBase: [0.05, 0.8, 0.01], flightExtra: [0, 0.8, 0.01], flightArc: [0, 120, 2],
  liftTime: [0.05, 0.5, 0.01], liftDip: [0, 0.5, 0.02], liftHeight: [0, 0.4, 0.01], fallTime: [0.04, 0.5, 0.01],
  fallSoft: [0, 1, 0.05],
  ringStep: [0.002, 0.08, 0.002], ringTurn: [0, 0.5, 0.01], ringBlend: [0.01, 0.3, 0.01], ringDouble: [0.01, 0.5, 0.01],
  outlineFade: [0.02, 0.5, 0.01],
  completePause: [0, 0.5, 0.01], unlockDelay: [0, 1, 0.05], rippleCross: [0.2, 3, 0.1], rippleHop: [0, 1, 0.05],
  winFit: [0.1, 3, 0.05], winWaveAt: [0, 3, 0.05], winCross: [0.3, 4, 0.1], jumpHang: [0, 0.5, 0.01],
  winPanelBeat: [0, 2, 0.05], winPresentAt: [0, 2, 0.05], winFade: [0.05, 2, 0.05],
  volume: [0, 2, 0.05], landVolume: [0, 0.6, 0.005], takeoffVolume: [0, 0.6, 0.005], pickVolume: [0, 0.6, 0.01],
  melodyVolume: [0, 3, 0.05], chordVolume: [0, 3, 0.05], maxClickRate: [10, 240, 5], noteGap: [0.02, 0.4, 0.01],
  ringClickGap: [0.01, 0.15, 0.005], ringClicks: [1, 20, 1],
  hapticStrength: [0, 2, 0.05], hapticLandBase: [0, 1, 0.05], hapticLandTop: [0, 1, 0.05], hapticGap: [0.02, 0.3, 0.01],
};

/** Tuning from stored JSON: a missing or invalid value gets its default, numbers are clamped to their range. */
export function parseFeelTuning(raw: unknown): FeelTuning {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const t: FeelTuning = { ...FEEL_DEFAULTS };
  for (const k of FEEL_NUMBERS) {
    const v = o[k], [min, max] = FEEL_RANGES[k];
    if (typeof v === 'number' && Number.isFinite(v)) t[k] = Math.min(max, Math.max(min, v));
  }
  const ot = o['outlineTiming'];
  if (isOutlineTiming(ot)) t.outlineTiming = ot;
  return t;
}

/** Only the values that differ from the defaults (what Copy values in the developer menu shares). */
export function changedFeel(t: Readonly<FeelTuning>): Partial<FeelTuning> {
  const out: Partial<FeelTuning> = {};
  for (const k of FEEL_NUMBERS) if (t[k] !== FEEL_DEFAULTS[k]) out[k] = t[k];
  if (t.outlineTiming !== FEEL_DEFAULTS.outlineTiming) out.outlineTiming = t.outlineTiming;
  return out;
}

let active: Readonly<FeelTuning> = FEEL_DEFAULTS;
/** The tuning in use now (the developer menu's while developer mode is on, else FEEL_DEFAULTS). */
export const feel = (): Readonly<FeelTuning> => active;
/** Use this tuning from now on (ui/dev-feel.ts). */
export function setFeel(t: Readonly<FeelTuning>) { active = t; }
