// Tray size formula tuning: the numbers the developer menu's Tray size screen can change, their defaults and ranges,
// a parser for stored values, and the tuning in use now. Outside developer mode it is always TRAY_DEFAULTS.
// core/level.ts trayPlan reads trayTuning().

/** start = coef × N^exp rounded to a multiple of `round` (at least minStart); step = stepShare × start (at least
 * minStep). N is the board's bead count. */
export const TRAY_NUMBERS = ['coef', 'exp', 'round', 'minStart', 'stepShare', 'minStep'] as const;
export type TrayNumber = (typeof TRAY_NUMBERS)[number];
export type TrayTuning = Record<TrayNumber, number>;

export const TRAY_DEFAULTS: Readonly<TrayTuning> = { coef: 0.33, exp: 0.6, round: 4, minStart: 8, stepShare: 0.25, minStep: 2 };

/** [min, max, step] for each number (the developer menu's sliders use the same ranges). */
export const TRAY_RANGES: Readonly<Record<TrayNumber, readonly [min: number, max: number, step: number]>> = {
  coef: [0.01, 2, 0.01], exp: [0.3, 1, 0.01], round: [1, 16, 1], minStart: [1, 64, 1],
  stepShare: [0, 1, 0.01], minStep: [0, 16, 1],
};

/** Tuning from stored JSON: a missing or invalid value gets its default, numbers are clamped to their range. */
export function parseTrayTuning(raw: unknown): TrayTuning {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const t: TrayTuning = { ...TRAY_DEFAULTS };
  for (const k of TRAY_NUMBERS) {
    const v = o[k], [min, max] = TRAY_RANGES[k];
    if (typeof v === 'number' && Number.isFinite(v)) t[k] = Math.min(max, Math.max(min, v));
  }
  return t;
}

/** Only the values that differ from the defaults (what Copy values in the developer menu shares). */
export function changedTray(t: Readonly<TrayTuning>): Partial<TrayTuning> {
  const out: Partial<TrayTuning> = {};
  for (const k of TRAY_NUMBERS) if (t[k] !== TRAY_DEFAULTS[k]) out[k] = t[k];
  return out;
}

let active: Readonly<TrayTuning> = TRAY_DEFAULTS;
/** The tuning in use now (the developer menu's while developer mode is on, else TRAY_DEFAULTS). */
export const trayTuning = (): Readonly<TrayTuning> => active;
/** Use this tuning from now on (ui/dev-tray.ts). */
export function setTrayTuning(t: Readonly<TrayTuning>) { active = t; }
