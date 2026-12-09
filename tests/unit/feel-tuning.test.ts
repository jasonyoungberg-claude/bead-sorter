// Live game feel tuning (core/feel-tuning.ts): parsing stored values, what counts as changed, and that feel.ts
// follows the tuning in use.
import { describe, it, expect, afterEach } from 'vitest';
import { FEEL_DEFAULTS, FEEL_NUMBERS, FEEL_RANGES, changedFeel, feel, parseFeelTuning, setFeel } from '../../src/core/feel-tuning.ts';
import { launchGap, ringGap, jumpTime, winPanelDelay, outlineSpan, landingTick, flightTime, LAUNCH_STEADY, LIFT_TIME }
  from '../../src/core/feel.ts';

afterEach(() => setFeel(FEEL_DEFAULTS));

describe('feel tuning', () => {
  it('defaults are what the game used before tuning, and sit inside their ranges', () => {
    expect(FEEL_DEFAULTS.launchSteady).toBe(LAUNCH_STEADY);
    expect(FEEL_DEFAULTS.liftTime).toBe(LIFT_TIME);
    for (const k of FEEL_NUMBERS) {
      const [min, max] = FEEL_RANGES[k];
      expect(FEEL_DEFAULTS[k], k).toBeGreaterThanOrEqual(min);
      expect(FEEL_DEFAULTS[k], k).toBeLessThanOrEqual(max);
    }
    expect(feel()).toBe(FEEL_DEFAULTS);
  });
  it('parses stored values: junk gets defaults, numbers are clamped to their range', () => {
    expect(parseFeelTuning(null)).toEqual(FEEL_DEFAULTS);
    expect(parseFeelTuning('x')).toEqual(FEEL_DEFAULTS);
    const t = parseFeelTuning({ launchSteady: 0.05, liftTime: 99, volume: 'loud', outlineTiming: 'never', ringClicks: NaN });
    expect(t.launchSteady).toBe(0.05);
    expect(t.liftTime).toBe(FEEL_RANGES.liftTime[1]);
    expect(t.volume).toBe(FEEL_DEFAULTS.volume);
    expect(t.ringClicks).toBe(FEEL_DEFAULTS.ringClicks);
    expect(t.outlineTiming).toBe(FEEL_DEFAULTS.outlineTiming);
    expect(parseFeelTuning({ outlineTiming: 'middle' }).outlineTiming).toBe('middle');
  });
  it('lists only what changed, and round-trips through the parser', () => {
    expect(changedFeel(FEEL_DEFAULTS)).toEqual({});
    const t = parseFeelTuning({ launchDouble: 2, outlineTiming: 'end' });
    expect(changedFeel(t)).toEqual({ launchDouble: 2, outlineTiming: 'end' });
    expect(parseFeelTuning(JSON.parse(JSON.stringify(changedFeel(t))))).toEqual(t);
  });
  it('the curves follow the tuning in use', () => {
    const before = [launchGap(0), launchGap(3), ringGap(0), jumpTime(), winPanelDelay(1), flightTime(0), landingTick(0)];
    setFeel(parseFeelTuning({ launchStart: 0.1, launchDouble: 2, ringStep: 0.04, jumpHang: 0.2, winPanelBeat: 1,
      flightBase: 0.3, hapticLandBase: 0.6 }));
    expect(launchGap(0)).toBeCloseTo(0.1);
    expect(launchGap(3)).toBeGreaterThan(before[1]!); // slower doubling: a longer gap later on
    expect(ringGap(0)).toBeCloseTo(0.04);
    expect(jumpTime()).toBeCloseTo(before[3]! + 0.15);
    expect(winPanelDelay(1)).toBeCloseTo(before[4]! + 0.15 + 0.85);
    expect(flightTime(0)).toBeCloseTo(0.3);
    expect(landingTick(0)).toBeCloseTo(0.6);
    setFeel(parseFeelTuning({ outlineTiming: 'end' }));
    expect(outlineSpan(0.5).from).toBeGreaterThan(0.5);
  });
});
