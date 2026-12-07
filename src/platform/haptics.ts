// Haptics: the game's effects, described as data and played by the native BeadHaptics bridge (Android APK only).
// The bridge (android/.../HapticsPlugin.java) plays the first effect in each list the phone supports, so effects can
// be retuned or added here in a web update without a new APK. The web Vibration API is never used.
import { Capacitor, registerPlugin } from '@capacitor/core';

/** One effect for the bridge to try; it plays the first in a list that the phone supports. */
type Effect =
  | { type: 'primitives'; steps: { p: string; scale: number; delay: number }[] }
  | { type: 'predefined'; id: string }
  | { type: 'oneShot'; ms: number; amplitude: number }
  | { type: 'envelope'; sharpness: number; points: number[][] }
  | { type: 'waveform'; timings: number[]; amplitudes: number[] };
/** What the phone supports (HapticsPlugin.info): durations of the primitives it has, in ms, among others. */
interface HapticsInfo { primitives?: Record<string, number>; [k: string]: unknown }
interface HapticsPlugin {
  viewHaptics(o: { enabled: boolean }): Promise<void>;
  info(): Promise<HapticsInfo>;
  play(o: { effects: Effect[]; usage: string }): Promise<void>;
}

const Native = registerPlugin<HapticsPlugin>('BeadHaptics');
/** True only inside the Android app with the native bridge. */
export const hapticsAvailable = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BeadHaptics');
let enabled = true, lastTap = 0, info: HapticsInfo | null = null, infoAsked = false, viewHapticsOn = false;
/** Game haptics on or off (settings). The system's own long-press haptic is left alone everywhere: only the board
 * cancels the browser's long-press gesture (play/input.ts), where the game plays its own. Older builds muted the
 * WebView's haptics as a whole, and the setting outlives a switch to this build, so turn them back on once. */
export function setHapticsEnabled(v: boolean) {
  enabled = v;
  if (hapticsAvailable && !viewHapticsOn) {
    viewHapticsOn = true;
    try { Native.viewHaptics({ enabled: true }).catch(() => {}); } catch {}
  }
}
/** Does the game play its own touch haptics right now (Android app with Haptics on)? */
export const gameHaptics = () => enabled && hapticsAvailable;

/** What the phone supports (see HapticsPlugin.info); fetched once, null until it arrives. */
export function hapticsInfo() {
  if (!infoAsked && hapticsAvailable) { infoAsked = true; Native.info().then((r) => { info = r; }, () => {}); }
  return info;
}
function play(effects: Effect[], usage: string) {
  if (!enabled || !hapticsAvailable) return;
  hapticsInfo();
  try { const p = Native.play({ effects, usage }); if (p && p.catch) p.catch(() => {}); } catch {}
}

// Effect builders. prims(['click', 0.5], ['tick', 0.3, 80]): [primitive, scale 0-1, pause in ms before it].
const prims = (...steps: [string, number, number?][]): Effect =>
  ({ type: 'primitives', steps: steps.map(([p, scale, delay = 0]) => ({ p, scale, delay })) });
const predefined = (id: string): Effect => ({ type: 'predefined', id });
const oneShot = (ms: number, amplitude: number): Effect => ({ type: 'oneShot', ms, amplitude });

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
} satisfies Record<string, Effect[]>;

/** Pulses at the given times (ms from now), each `len` ms long: [pause before each, ...]. */
function pauses(times: number[], len: number) {
  let end = 0;
  return times.map((at) => { const d = Math.max(0, at - end); end += d + len; return d; });
}

let lastBeat = 0;
function beat(scale: number, amp: number) {
  const t = performance.now();
  if (t - lastBeat < 60) return;
  lastBeat = t;
  play([prims(['tick', scale]), oneShot(6, amp)], 'media');
}

export const haptic = {
  tap() { const t = performance.now(); if (t - lastTap < 40) return; lastTap = t; play(FX.tap, 'touch'); },
  long() { play(FX.long, 'touch'); },
  /** Selection rising in waves (seconds from now): a tick per wave, fading after the first few. */
  rise(waves: number[]) {
    const ms = waves.slice(0, 8).map((d) => Math.round(d * 1000));
    const tick = Math.max(0, hapticsInfo()?.primitives?.['tick'] ?? 10);
    const scale = (k: number) => (k < 2 ? 0.45 : 0.45 * Math.pow(0.65, k - 1));
    const steps = pauses(ms, tick).map((d, k): [string, number, number] => ['tick', scale(k), d]);
    const wave = pauses(ms, 6), timings: number[] = [], amplitudes: number[] = [];
    wave.forEach((d, k) => { timings.push(d, 6); amplitudes.push(0, Math.round(80 * scale(k) / 0.45)); });
    play([prims(...steps), { type: 'waveform', timings, amplitudes }], 'touch');
  },
  /** A bead taking off or landing: a very light tick, throttled so long runs stay a gentle patter. */
  lift() { beat(0.06, 10); },
  drop() { beat(0.1, 16); },
  /** A color is finished; unlocked adds the tray-slot flourish (one effect, so neither cuts the other off). */
  complete(unlocked: number | boolean) {
 play(unlocked ? FX.unlock : FX.complete, 'media'); },
  error() { play(FX.error, 'touch'); },
  win() { play(FX.win, 'media'); },
};
