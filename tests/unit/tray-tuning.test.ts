// core/tray-tuning.ts: the tray formula's tunable numbers, their parser, and the tuning in use.
import { describe, it, expect, afterEach } from 'vitest';
import { TRAY_DEFAULTS, TRAY_NUMBERS, TRAY_RANGES, changedTray, parseTrayTuning, setTrayTuning, trayTuning }
  from '../../src/core/tray-tuning.ts';
import { trayPlan } from '../../src/core/level.ts';

describe('tray tuning', () => {
  afterEach(() => setTrayTuning(TRAY_DEFAULTS));

  it('has defaults inside their ranges', () => {
    for (const k of TRAY_NUMBERS) {
      const [min, max] = TRAY_RANGES[k];
      expect(TRAY_DEFAULTS[k]).toBeGreaterThanOrEqual(min);
      expect(TRAY_DEFAULTS[k]).toBeLessThanOrEqual(max);
    }
  });

  it('parses stored values: defaults for missing or broken ones, clamped to the range', () => {
    expect(parseTrayTuning(null)).toEqual(TRAY_DEFAULTS);
    expect(parseTrayTuning({ coef: 'x', exp: NaN })).toEqual(TRAY_DEFAULTS);
    expect(parseTrayTuning({ exp: 5, round: 0, minStep: 3 })).toMatchObject({ exp: 1, round: 1, minStep: 3 });
  });

  it('keeps only the changed values', () => {
    expect(changedTray(TRAY_DEFAULTS)).toEqual({});
    expect(changedTray({ ...TRAY_DEFAULTS, coef: 0.5 })).toEqual({ coef: 0.5 });
  });

  it('is what trayPlan uses by default', () => {
    const before = trayPlan(1000, 10);
    setTrayTuning({ ...TRAY_DEFAULTS, minStart: 64 });
    expect(trayTuning().minStart).toBe(64);
    expect(trayPlan(1000, 10)).toEqual({ base: 64, step: 16, maxCap: 224 });
    setTrayTuning(TRAY_DEFAULTS);
    expect(trayPlan(1000, 10)).toEqual(before);
  });
});
