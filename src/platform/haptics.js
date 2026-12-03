// Haptics through Capacitor on Android; falls back to navigator.vibrate on the web.
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

const native = Capacitor.isNativePlatform();
let enabled = true, last = 0;
export function setHapticsEnabled(v) { enabled = v; }
const vib = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };
const safe = (p) => { if (p && p.catch) p.catch(() => {}); };

export const haptic = {
  tap() { if (!enabled) return; native ? safe(Haptics.impact({ style: ImpactStyle.Light })) : vib(6); },
  long() { if (!enabled) return; native ? safe(Haptics.impact({ style: ImpactStyle.Medium })) : vib(14); },
  tick() {
    if (!enabled) return;
    const now = performance.now();
    if (now - last < 45) return;
    last = now;
    native ? safe(Haptics.selectionChanged()) : null;
  },
  ticks(delays) {
    if (!enabled || !native) return;
    const n = Math.min(delays.length, 10), stride = Math.max(1, Math.floor(delays.length / n));
    for (let i = 0; i < delays.length; i += stride) setTimeout(() => safe(Haptics.impact({ style: ImpactStyle.Light })), delays[i] * 1000);
  },
  success() { if (!enabled) return; native ? safe(Haptics.notification({ type: NotificationType.Success })) : vib([12, 60, 18]); },
  error() { if (!enabled) return; native ? safe(Haptics.notification({ type: NotificationType.Warning })) : vib(20); },
};
