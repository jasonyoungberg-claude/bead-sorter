// Haptics: the game's effects, described as data and played by the native BeadHaptics bridge (Android APK only).
// The bridge (android/.../HapticsPlugin.java) plays the first effect in each list the phone supports, so effects can
// be retuned or added here in a web update without a new APK. The web Vibration API is never used.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { landingTick } from '../core/feel.ts';
import { feel } from '../core/feel-tuning.ts';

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
  const k = feel().hapticStrength; // developer menu → Game feel: every strength ×, capped at full
  if (k !== 1) effects = effects.map((e) => (e.type === 'primitives'
    ? { ...e, steps: e.steps.map((s) => ({ ...s, scale: Math.min(1, s.scale * k) })) } : e));
  try { const p = Native.play({ effects, usage }); if (p && p.catch) p.catch(() => {}); } catch {}
}

// Effect builders. prims(['click', 0.5], ['tick', 0.3, 80]): [primitive, scale 0-1, pause in ms before it].
const prims = (...steps: [string, number, number?][]): Effect =>
  ({ type: 'primitives', steps: steps.map(([p, scale, delay = 0]) => ({ p, scale, delay })) });
const predefined = (id: string): Effect => ({ type: 'predefined', id });

// Each effect lists the richest version first, then fallbacks for older phones. Routine effects have no one-shot
// vibration fallback on purpose: a buzzy haptic is worse than none, so phones without primitives stay quiet for them.
const FX = {
  tap: [prims(['tick', 0.65]), predefined('tick')],
  long: [prims(['tick', 0.8]), predefined('tick')],
  complete: [prims(['quickRise', 0.4], ['click', 0.95]), predefined('click')],
  win: [prims(['slowRise', 0.7], ['thud', 1, 40]), prims(['slowRise', 0.7], ['click', 1, 40]), predefined('heavyClick')],
} satisfies Record<string, Effect[]>;
/** Tray slots opening: the completion haptic, then a second click as the slots open (feel().unlockDelay later). */
function unlockFx(): Effect[] {
  const ms = Math.round(feel().unlockDelay * 1000);
  return [prims(['quickRise', 0.4], ['click', 0.95], ['click', 0.7, Math.max(0, ms - 150)]),
    prims(['click', 0.95], ['click', 0.7, ms]), predefined('doubleClick')];
}

/** Pulses at the given times (ms from now), each `len` ms long: [pause before each, ...]. */
function pauses(times: number[], len: number) {
  let end = 0;
  return times.map((at) => { const d = Math.max(0, at - end); end += d + len; return d; });
}

let lastBeat = 0, lastMistake = 0;
/** A soft tick for frequent events, at most one per 50 ms however many beads land. */
function beat(scale: number) {
  const t = performance.now();
  if (t - lastBeat < feel().hapticGap * 1000) return;
  lastBeat = t;
  play([prims(['lowTick', scale]), prims(['tick', scale * 0.5])], 'touch');
}

export const haptic = {
  tap() { const t = performance.now(); if (t - lastTap < 40) return; lastTap = t; play(FX.tap, 'touch'); },
  long() { play(FX.long, 'touch'); },
  /** Selection rising in rings (seconds from now): a tick for the tapped bead, then a soft tick per ring, fading. */
  rise(waves: number[]) {
    const ms = waves.map((d) => Math.round(d * 1000));
    const len = (p: string) => Math.max(0, hapticsInfo()?.primitives?.[p] ?? 10);
    const scale = (k: number) => (k ? 0.45 * Math.pow(0.82, k - 1) : 0.65);
    const rich = pauses(ms, len('lowTick')).map((d, k): [string, number, number] => [k ? 'lowTick' : 'tick', scale(k), d]);
    const plain = pauses(ms, len('tick')).map((d, k): [string, number, number] => ['tick', scale(k) * (k ? 0.5 : 1), d]);
    play([prims(...rich), prims(...plain), predefined('tick')], 'touch');
  },
  /** Putting a selection back down: a soft tick, like the click it pairs with. */
  deselect() { beat(0.4); },
  /** Undo or redo: beads picked back up. */
  undo() { play(FX.tap, 'touch'); },
  /** A tap that can't be used: one soft, low tick that matches the dull knock (never a buzz). */
  mistake() {
    const t = performance.now();
    if (t - lastMistake < 150) return;
    lastMistake = t;
    play([prims(['lowTick', 0.6]), prims(['tick', 0.3])], 'touch');
  },
  /** A bead landing: a soft tick that grows a little as its color nears done (progress 0..1). */
  land(progress: number, tray = false) { beat(tray ? 0.3 : landingTick(progress)); },
  /** A color is finished (after the same pause as its chord); unlocked adds the tray-slot click, in one effect so
   * neither cuts the other off. */
  complete(unlocked: boolean) {
    const fx = unlocked ? unlockFx() : FX.complete;
    window.setTimeout(() => play(fx, 'media'), feel().completePause * 1000);
  },
  win() { play(FX.win, 'media'); },
};
