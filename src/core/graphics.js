// Graphics quality: presets, frame-rate choices and the frame limiter, render pixel ratio. Pure math, no DOM.

/** fps 0 means "as fast as the display refreshes"; res is the fraction of the screen's native pixel density. */
export const PRESETS = {
  low: { fps: 30, res: 0.5 },
  medium: { fps: 60, res: 0.75 },
  high: { fps: 0, res: 1 },
};
export const DEFAULT_PRESET = 'medium';
export const RES_MIN = 0.25;

const COMMON_HZ = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];

/** Snap a measured frame interval (ms) to the nearest common display refresh rate. */
export function snapHz(intervalMs) {
  if (!(intervalMs > 0)) return 60;
  const hz = 1000 / intervalMs;
  let best = 60;
  for (const c of COMMON_HZ) if (Math.abs(c - hz) < Math.abs(best - hz)) best = c;
  return best;
}

/** Median of a list of frame timestamps' deltas (robust to the odd dropped frame). */
export function medianInterval(stamps) {
  const d = [];
  for (let i = 1; i < stamps.length; i++) d.push(stamps[i] - stamps[i - 1]);
  if (!d.length) return 0;
  d.sort((a, b) => a - b);
  return d[d.length >> 1];
}

/**
 * Frame-rate caps offered for a display: whole fractions of its refresh rate (every frame, every 2nd, 3rd, ...)
 * down to 30, highest first, so frames stay evenly paced. Always includes 30.
 */
export function fpsChoices(hz) {
  const out = [];
  for (let k = 1; hz / k >= 29.5; k++) out.push(Math.round(hz / k));
  if (!out.length || out[out.length - 1] > 30) out.push(30);
  return out;
}

/** The cap actually used for a saved setting: 0 stays uncapped, otherwise the nearest offered choice (ties go lower). */
export function effectiveFps(fps, hz) {
  if (!(fps > 0)) return 0;
  const ch = fpsChoices(hz);
  let best = ch[0];
  for (const c of ch) if (Math.abs(c - fps) <= Math.abs(best - fps)) best = c;
  return best >= hz ? 0 : best;
}

/** Device pixels per CSS pixel to render at: a fraction of native density, but never below 1 (or native, if lower). */
export function renderPixelRatio(native, res) {
  const d = native > 0 ? native : 1;
  const r = Math.min(1, Math.max(RES_MIN, Number(res) || 1));
  return Math.max(Math.min(1, d), d * r);
}

/** Name of the preset matching these values, or 'custom'. */
export function presetOf(fps, res) {
  for (const k in PRESETS) if (PRESETS[k].fps === fps && Math.abs(PRESETS[k].res - res) < 1e-6) return k;
  return 'custom';
}

/**
 * Frame limiter for requestAnimationFrame. ready(ts, fps) says whether to draw this frame. It learns the display's
 * frame time from consecutive calls and accepts a frame up to 40% of one display frame early, so jitter in the
 * timestamps never drops a frame that is due.
 */
export function frameLimiter() {
  let next = 0, last = 0, vsync = 1000 / 60;
  return function ready(ts, fps) {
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
