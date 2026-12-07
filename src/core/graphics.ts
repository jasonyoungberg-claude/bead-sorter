// Graphics quality: presets, frame-rate choices and the frame limiter, render pixel ratio. Pure math, no DOM.

/**
 * fps 0 means "as fast as the display refreshes". density is a target in device pixels per CSS pixel (0 = native),
 * so a preset looks and costs about the same on every phone: a 3x screen renders Low at 33% and Medium at 67%, a 2x
 * screen Low at 50%. Medium's 2x is about the finest detail an eye resolves at phone distance (~1 arcminute at 30 cm
 * is ~0.09 mm, about half a CSS pixel), so it looks nearly as sharp as High while drawing half the pixels on 3x screens.
 */
export const PRESETS = {
  low: { fps: 30, density: 1 },
  medium: { fps: 60, density: 2 },
  high: { fps: 0, density: 0 },
};
export type PresetName = keyof typeof PRESETS;
/** A preset name, or 'custom' when settings.fps and settings.res hold the values. */
export type GraphicsChoice = PresetName | 'custom';
export const isGraphicsChoice = (x: unknown): x is GraphicsChoice =>
  x === 'custom' || (typeof x === 'string' && Object.hasOwn(PRESETS, x));
export interface GraphicsSettings { gfx?: string; fps?: number; res?: number }
export const DEFAULT_PRESET: PresetName = 'medium';
export const RES_MIN = 0.25;
/** Resolution slider stops: every 5%, with exact thirds in place of 35% and 65%. */
export const RES_STEPS = [0.25, 0.3, 1 / 3, 0.4, 0.45, 0.5, 0.55, 0.6, 2 / 3, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
/** Index of the slider stop nearest to a resolution fraction. */
export function resStep(res: number) {
  let best = 0;
  for (let i = 1; i < RES_STEPS.length; i++) if (Math.abs(RES_STEPS[i] - res) < Math.abs(RES_STEPS[best] - res)) best = i;
  return best;
}

const COMMON_HZ = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];

/** Snap a measured frame interval (ms) to the nearest common display refresh rate. */
export function snapHz(intervalMs: number) {
  if (!(intervalMs > 0)) return 60;
  const hz = 1000 / intervalMs;
  let best = 60;
  for (const c of COMMON_HZ) if (Math.abs(c - hz) < Math.abs(best - hz)) best = c;
  return best;
}

/** Median of a list of frame timestamps' deltas (robust to the odd dropped frame). */
export function medianInterval(stamps: number[]) {
  const d: number[] = [];
  for (let i = 1; i < stamps.length; i++) d.push(stamps[i] - stamps[i - 1]);
  if (!d.length) return 0;
  d.sort((a, b) => a - b);
  return d[d.length >> 1];
}

/**
 * Frame-rate caps offered for a display: whole fractions of its refresh rate (every frame, every 2nd, 3rd, ...)
 * down to 30, highest first, so frames stay evenly paced. Always includes 30.
 */
export function fpsChoices(hz: number) {
  const out: number[] = [];
  for (let k = 1; hz / k >= 29.5; k++) out.push(Math.round(hz / k));
  if (!out.length || out[out.length - 1] > 30) out.push(30);
  return out;
}

/** The cap actually used for a saved setting: 0 stays uncapped, otherwise the nearest offered choice (ties go lower). */
export function effectiveFps(fps: number, hz: number) {
  if (!(fps > 0)) return 0;
  const ch = fpsChoices(hz);
  let best = ch[0];
  for (const c of ch) if (Math.abs(c - fps) <= Math.abs(best - fps)) best = c;
  return best >= hz ? 0 : best;
}

/** Device pixels per CSS pixel to render at: a fraction of native density, but never below 1 (or native, if lower). */
export function renderPixelRatio(native: number, res: unknown) {
  const d = native > 0 ? native : 1;
  const r = Math.min(1, Math.max(RES_MIN, Number(res) || 1));
  return Math.max(Math.min(1, d), d * r);
}

/** A preset's values on a screen with this native density: res is the fraction of native it renders at. */
export function presetValues(name: PresetName, native: number) {
  const p = PRESETS[name], d = native > 0 ? native : 1;
  return { fps: p.fps, res: p.density ? Math.min(1, p.density / d) : 1 };
}

// Before presets targeted a density, they were fixed fractions; saves holding exactly these mean that preset.
const LEGACY: Record<PresetName, [number, number]> = { low: [30, 0.5], medium: [60, 0.75], high: [0, 1] };

/**
 * The graphics settings in force: { preset, fps, res }. settings.gfx names a preset or 'custom' (then settings.fps
 * and settings.res hold the values). Older saves without gfx are mapped to their preset, else kept as custom.
 */
export function resolveGraphics(settings: GraphicsSettings, native: number):
  { preset: GraphicsChoice; fps: number; res: number } {
  let name = settings.gfx as string;
  const { fps, res } = settings as { fps: number; res: number };
  const valid = fps >= 0 && res > 0;
  if (!(name in PRESETS) && name !== 'custom') {
    name = DEFAULT_PRESET;
    if (valid) {
      name = 'custom';
      for (const k in LEGACY) {
        if (LEGACY[k as PresetName][0] === fps && Math.abs(LEGACY[k as PresetName][1] - res) < 1e-6) name = k;
      }

    }
  }
  if (name === 'custom' && !valid) name = DEFAULT_PRESET;
  if (name === 'custom') return { preset: name, fps, res: Math.min(1, Math.max(RES_MIN, res)) };
  return { preset: name as PresetName, ...presetValues(name as PresetName, native) };
}

/**
 * Frame limiter for requestAnimationFrame. ready(ts, fps) says whether to draw this frame. It learns the display's
 * frame time from consecutive calls and accepts a frame up to 40% of one display frame early, so jitter in the
 * timestamps never drops a frame that is due.
 */
export function frameLimiter() {
  let next = 0, last = 0, vsync = 1000 / 60;
  return function ready(ts: number, fps: number) {

    const d = ts - last;
    last = ts;
    if (d > 2 && d < 50) vsync += (d - vsync) * 0.2;
    if (!(fps > 0)) return true;
    const interval = 1000 / fps;
    if (ts < next - vsync * 0.4) return false;
    // keep the cadence when slightly late; restart it after an idle gap; never let it drift ahead of now
    next = ts - next > interval ? ts + interval : Math.min(next + interval, ts + interval);
    return true;
  };
}
