// Haptics: the game's effects, described as data and played by the native BeadHaptics bridge (Android APK only).
// The bridge (android/.../HapticsPlugin.java) plays the first effect in each list the phone supports, so effects can
// be retuned or added here in a web update without a new APK. The web Vibration API is never used.
import { Capacitor, registerPlugin } from '@capacitor/core';

const Native = registerPlugin('BeadHaptics');
/** True only inside the Android app with the native bridge. */
export const hapticsAvailable = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BeadHaptics');
let enabled = true, lastTap = 0, info = null, infoAsked = false;
export function setHapticsEnabled(v) { enabled = v; }

/** What the phone supports (see HapticsPlugin.info); fetched once, null until it arrives. */
export function hapticsInfo() {
  if (!infoAsked && hapticsAvailable) { infoAsked = true; Native.info().then((r) => { info = r; }, () => {}); }
  return info;
}
function play(effects, usage) {
  if (!enabled || !hapticsAvailable) return;
  hapticsInfo();
  try { const p = Native.play({ effects, usage }); if (p && p.catch) p.catch(() => {}); } catch {}
}

// Effect builders. prims(['click', 0.5], ['tick', 0.3, 80]): [primitive, scale 0-1, pause in ms before it].
const prims = (...steps) => ({ type: 'primitives', steps: steps.map(([p, scale, delay = 0]) => ({ p, scale, delay })) });
const predefined = (id) => ({ type: 'predefined', id });
const oneShot = (ms, amplitude) => ({ type: 'oneShot', ms, amplitude });

// Each effect lists the richest version first, then fallbacks for older phones.
const FX = {
  tap: [prims(['click', 0.45]), predefined('tick'), oneShot(12, 70)],
  long: [prims(['click', 0.8]), predefined('click'), oneShot(18, 130)],
  complete: [prims(['quickRise', 0.3], ['click', 0.6]), predefined('click'), oneShot(20, 140)],
  unlock: [prims(['quickRise', 0.3], ['click', 0.6], ['tick', 0.5, 90], ['tick', 0.7, 70]), predefined('doubleClick'),
    oneShot(20, 140)],
  error: [prims(['thud', 0.5]), prims(['click', 0.5], ['click', 0.4, 60]), predefined('doubleClick'), oneShot(25, 110)],
  win: [
    { type: 'envelope', sharpness: 0.2, points: [[0.5, 0.3, 280], [0.8, 0.7, 120], [0.3, 0.5, 120], [0, 0.4, 260]] },
    prims(['slowRise', 0.4], ['click', 0.8], ['tick', 0.5, 110], ['tick', 0.3, 110]),
    predefined('heavyClick'),
    { type: 'waveform', timings: [0, 30, 90, 15], amplitudes: [0, 160, 0, 80] },
  ],
};

/** Pulses at the given times (ms from now), each `len` ms long: [pause before each, ...]. */
function pauses(times, len) {
  let end = 0;
  return times.map((at) => { const d = Math.max(0, at - end); end += d + len; return d; });
}

export const haptic = {
  tap() { const t = performance.now(); if (t - lastTap < 40) return; lastTap = t; play(FX.tap, 'touch'); },
  long() { play(FX.long, 'touch'); },
  /** Soft ticks as beads land; delays in seconds from now. One native call schedules the whole run. */
  land(delays) {
    if (!delays.length) return;
    const last = delays.length - 1, n = Math.min(delays.length, 6), times = [];
    for (let k = 0; k < n; k++) times.push(Math.round(delays[n > 1 ? Math.round(k * last / (n - 1)) : last] * 1000));
    // Primitive pauses count from the end of the previous primitive, so they need the tick's own length.
    const tick = Math.max(0, hapticsInfo()?.primitives?.tick ?? 10);
    const steps = pauses(times, tick).map((d, k) => ['tick', k === n - 1 ? 0.5 : 0.3, d]);
    const wave = pauses(times, 8), timings = [], amplitudes = [];
    for (const d of wave) { timings.push(d, 8); amplitudes.push(0, 60); }
    play([prims(...steps), { type: 'waveform', timings, amplitudes }], 'media');
  },
  /** A color is finished; unlocked adds the tray-slot flourish (one effect, so neither cuts the other off). */
  complete(unlocked) { play(unlocked ? FX.unlock : FX.complete, 'media'); },
  error() { play(FX.error, 'touch'); },
  win() { play(FX.win, 'media'); },
};
