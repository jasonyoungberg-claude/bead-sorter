import { describe, it, expect } from 'vitest';
import { snapHz, medianInterval, fpsChoices, effectiveFps, renderPixelRatio, presetValues, resolveGraphics, frameLimiter,
  RES_STEPS, resStep }
  from '../../src/core/graphics.js';

// Feed the limiter a display's vsync timestamps for `seconds` and count the frames it lets through.
function drawn(displayHz, fps, seconds = 2, jitter = 0) {
  const ready = frameLimiter();
  let n = 0, seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const frames = Math.round(displayHz * seconds);
  for (let i = 0; i < frames; i++) if (ready(1000 + i * 1000 / displayHz + rand() * jitter, fps)) n++;
  return n / seconds;
}

describe('refresh rate', () => {
  it('snaps measured intervals to common display rates', () => {
    expect(snapHz(16.7)).toBe(60);
    expect(snapHz(8.4)).toBe(120);
    expect(snapHz(11.2)).toBe(90);
    expect(snapHz(6.9)).toBe(144);
    expect(snapHz(0)).toBe(60);
  });
  it('takes the median frame interval', () => {
    expect(medianInterval([0, 16, 33, 50, 100, 116])).toBe(17);
    expect(medianInterval([5])).toBe(0);
  });
});

describe('fps choices', () => {
  it('offers whole fractions of the refresh rate down to 30', () => {
    expect(fpsChoices(60)).toEqual([60, 30]);
    expect(fpsChoices(120)).toEqual([120, 60, 40, 30]);
    expect(fpsChoices(90)).toEqual([90, 45, 30]);
    expect(fpsChoices(144)).toEqual([144, 72, 48, 36, 30]);
  });
  it('maps a saved cap to the nearest choice, and the full rate to uncapped', () => {
    expect(effectiveFps(0, 120)).toBe(0);
    expect(effectiveFps(60, 120)).toBe(60);
    expect(effectiveFps(60, 60)).toBe(0);
    expect(effectiveFps(30, 60)).toBe(30);
    expect(effectiveFps(60, 90)).toBe(45);
    expect(effectiveFps(120, 60)).toBe(0);
  });
});

describe('render pixel ratio', () => {
  it('scales native density but never drops below one pixel per CSS pixel', () => {
    expect(renderPixelRatio(3, 1)).toBe(3);
    expect(renderPixelRatio(3, 0.5)).toBe(1.5);
    expect(renderPixelRatio(2, 0.25)).toBe(1);
    expect(renderPixelRatio(1, 0.5)).toBe(1);
    expect(renderPixelRatio(0.8, 0.5)).toBe(0.8);
    expect(renderPixelRatio(3, 'junk')).toBe(3);
  });
});

describe('resolution slider', () => {
  it('stops at exact thirds and every other 5%', () => {
    expect(RES_STEPS[resStep(1 / 3)]).toBe(1 / 3);
    expect(RES_STEPS[resStep(2 / 3)]).toBe(2 / 3);
    expect(RES_STEPS[resStep(0.8)]).toBe(0.8);
    expect(RES_STEPS[resStep(0.36)]).toBe(1 / 3);
    expect(resStep(0)).toBe(0);
    expect(resStep(2)).toBe(RES_STEPS.length - 1);
  });
  it('lands every preset on a stop on 1x, 1.5x, 2x and 3x screens', () => {
    for (const native of [1, 1.5, 2, 3]) for (const name of ['low', 'medium', 'high']) {
      const res = presetValues(name, native).res;
      expect(RES_STEPS[resStep(res)]).toBeCloseTo(res, 9);
    }
  });
});

describe('presets', () => {
  const pct = (name, native) => Math.round(presetValues(name, native).res * 100);
  it('target a pixel density, so sharper screens render a smaller fraction', () => {
    expect([pct('low', 3), pct('medium', 3), pct('high', 3)]).toEqual([33, 67, 100]); // Pixel 8 Pro at max resolution
    expect([pct('low', 2), pct('medium', 2), pct('high', 2)]).toEqual([50, 100, 100]);
    expect([pct('low', 2.625), pct('medium', 2.625)]).toEqual([38, 76]); // a common Android density
    expect([pct('low', 1.5), pct('medium', 1.5)]).toEqual([67, 100]);
    expect([pct('low', 1), pct('medium', 1)]).toEqual([100, 100]);
    expect(presetValues('low', 3).fps).toBe(30);
  });
  it('resolves saved settings, migrating old fixed-fraction saves', () => {
    expect(resolveGraphics({}, 3)).toEqual({ preset: 'medium', fps: 60, res: 2 / 3, smooth: true });
    expect(resolveGraphics({ gfx: 'low', fps: 90, res: 0.9 }, 3)).toEqual({ preset: 'low', fps: 30, res: 1 / 3, smooth: false });
    expect(resolveGraphics({ gfx: 'custom', fps: 40, res: 0.8 }, 3)).toEqual({ preset: 'custom', fps: 40, res: 0.8, smooth: true });
    expect(resolveGraphics({ gfx: 'custom', fps: 40, res: 0.8, smooth: false }, 3).smooth).toBe(false);
    expect(resolveGraphics({ gfx: 'custom', fps: 40, res: 0.01 }, 3).res).toBe(0.25);
    expect(resolveGraphics({ gfx: 'custom' }, 2).preset).toBe('medium');
    expect(resolveGraphics({ fps: 30, res: 0.5 }, 3).preset).toBe('low'); // saved by the first version
    expect(resolveGraphics({ fps: 0, res: 1 }, 3).preset).toBe('high');
    expect(resolveGraphics({ fps: 60, res: 0.6 }, 3)).toEqual({ preset: 'custom', fps: 60, res: 0.6, smooth: true });
    expect(resolveGraphics({ gfx: 'ultra' }, 2).preset).toBe('medium');
  });
});

describe('frame limiter', () => {
  it('lets every frame through when uncapped', () => {
    expect(drawn(120, 0)).toBe(120);
  });
  it('holds an even fraction of the display rate', () => {
    expect(drawn(60, 60)).toBe(60);
    expect(drawn(60, 30)).toBe(30);
    expect(drawn(120, 60)).toBe(60);
    expect(drawn(120, 30)).toBe(30);
    expect(drawn(144, 72)).toBe(72);
  });
  it('tolerates timestamp jitter without dropping due frames', () => {
    expect(drawn(120, 60, 2, 1.5)).toBe(60);
    expect(drawn(60, 30, 2, 2)).toBe(30);
    expect(drawn(60.3, 60)).toBeCloseTo(60.3, 0);
  });
  it('restarts its cadence after an idle gap', () => {
    const ready = frameLimiter();
    expect(ready(1000, 30)).toBe(true);
    expect(ready(1016, 30)).toBe(false);
    expect(ready(5000, 30)).toBe(true);
    expect(ready(5016, 30)).toBe(false);
    expect(ready(5033, 30)).toBe(true);
  });
});
