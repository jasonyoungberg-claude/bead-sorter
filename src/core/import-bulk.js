// Bulk imports: one set of shared settings for many pictures, applied per picture, and warnings for pictures that
// don't look like the rest (so they can be tuned separately). Works on autoSettings() results.
import { PIXELS } from './import-pipeline.js';
import { colorDistance } from './palette-reduce.js';

/** Most common value in a list. */
function majority(list) {
  const n = new Map();
  for (const v of list) n.set(v, (n.get(v) || 0) + 1);
  let best, bn = -1;
  for (const [v, k] of n) if (k > bn) { best = v; bn = k; }
  return best;
}

/**
 * Shared settings for a set of pictures: {grid: 'auto'|'pixels', bg: {mode, tol}, colors}. Color cleanup follows
 * what most pictures need (compressed pictures get merge/rare cleanup, clean ones keep every color).
 */
export function sharedDefaults(autos) {
  const how = majority(autos.map((a) => a.detect.how));
  const pick = autos.find((a) => a.detect.how === how) || autos[0];
  return { grid: 'auto', bg: { mode: 'off', tol: 6 }, colors: { ...pick.settings.colors } };
}

/** One picture's settings under the shared ones: its own detected grid and background color. */
export function applyShared(auto, shared) {
  return {
    grid: shared.grid === 'pixels' ? { ...PIXELS } : { ...auto.detect.grid },
    bg: { mode: shared.bg.mode, tol: shared.bg.tol, colors: [...auto.bgGuess] },
    colors: { ...shared.colors },
  };
}

const KIND = { exact: 'Looks like a clean upscale', fit: 'Looks blurry or compressed', pixels: 'Not upscaled' };

/**
 * Why each picture may need its own settings ('' when it fits in): a different kind of picture than most (clean
 * upscale, blurry/compressed, or 1:1), no plain background to remove, or a background color unlike the others.
 */
export function bulkWarnings(autos, shared) {
  const how = majority(autos.map((a) => a.detect.how));
  const bgOn = shared.bg.mode !== 'off';
  const firstBg = autos.map((a) => (a.bgGuess.length ? a.bgGuess[0] : -1)).filter((c) => c >= 0);
  const mainBg = firstBg.length ? majority(firstBg) : -1;
  return autos.map((a) => {
    const out = [];
    if (shared.grid === 'auto' && a.detect.how !== how && autos.length > 2) out.push(`${KIND[a.detect.how]}, unlike most`);
    if (bgOn && !a.bgGuess.length) out.push('No plain background found');
    else if (bgOn && mainBg >= 0 && colorDistance(a.bgGuess[0], mainBg) > 15 && autos.length > 2) out.push('Different background color');
    return out.join(' · ');
  });
}
