// Haptics: named effects played by the app's native BeadHaptics plugin (Android APK only; the web gets none).
// The effects themselves are composed natively in android/.../HapticsPlugin.java from VibrationEffect primitives.
import { Capacitor, registerPlugin } from '@capacitor/core';

const Native = registerPlugin('BeadHaptics');
/** True only inside the Android app with the native plugin (the web Vibration API is never used). */
export const hapticsAvailable = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BeadHaptics');
let enabled = true, lastTap = 0;
export function setHapticsEnabled(v) { enabled = v; }
function play(effect, extra) {
  if (!enabled || !hapticsAvailable) return;
  try { const p = Native.play({ effect, ...extra }); if (p && p.catch) p.catch(() => {}); } catch {}
}

export const haptic = {
  tap() { const t = performance.now(); if (t - lastTap < 40) return; lastTap = t; play('tap'); },
  long() { play('long'); },
  /** Soft ticks as beads land; delays in seconds from now. One native call schedules the whole run. */
  land(delays) {
    if (!delays.length) return;
    const last = delays.length - 1, n = Math.min(delays.length, 6), times = [];
    for (let k = 0; k < n; k++) times.push(Math.round(delays[n > 1 ? Math.round(k * last / (n - 1)) : last] * 1000));
    play('land', { times });
  },
  /** A color is finished; unlocked adds the tray-slot flourish (one effect, so neither cuts the other off). */
  complete(unlocked) { play(unlocked ? 'unlock' : 'complete'); },
  error() { play('error'); },
  win() { play('win'); },
};
