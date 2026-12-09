// Game feel curves and the landing melody (core/feel.ts).
import { describe, it, expect } from 'vitest';
import {
  liftCurve, fallCurve, fallStart, jumpCurve, ringGap, ringTimes, ringClicks, outlineAmount, RING_STEP,
  RING_DOUBLE, RING_CLICK_GAP, RING_CLICKS, OUTLINE_MIN_FADE, OUTLINE_START_FADE, OUTLINE_TIMINGS, outlineSpan, JUMP_TIME, LIFT_TIME, WIN_FIT, WIN_WAVE_AT, winPanelDelay, flightTime, flightArc, launchGap, landScale, noteSemitones, landingNote, clickGain,
  landingTick, presentAt, PENTATONIC, NOTE_COUNT, HOME_NOTE, CHORD_NOTES, LAUNCH_START, LAUNCH_STEADY, LAUNCH_TURN,
  LAUNCH_DOUBLE, WIN_PRESENT_AT, WIN_FADE,
} from '../../src/core/feel.ts';

describe('lift and fall', () => {
  it('lift dips first, then rises to 1 with a small overshoot', () => {
    expect(liftCurve(0)).toBe(0);
    expect(liftCurve(0.1)).toBeLessThan(0);
    expect(liftCurve(1)).toBe(1);
    let max = 0;
    for (let p = 0; p <= 1; p += 0.01) max = Math.max(max, liftCurve(p));
    expect(max).toBeGreaterThan(1);
    expect(max).toBeLessThan(1.15);
  });
  it('lift without the dip never goes below 0', () => {
    for (let p = 0; p <= 1; p += 0.01) expect(liftCurve(p, false)).toBeGreaterThanOrEqual(0);
  });
  it('fall goes from 1 to 0, and fallStart inverts it', () => {
    expect(fallCurve(0)).toBe(1);
    expect(fallCurve(1)).toBe(0);
    for (const h of [0, 0.3, 0.7, 1]) expect(fallCurve(fallStart(h))).toBeCloseTo(h, 9);
    for (const soft of [0.5, 1]) for (const h of [0, 0.3, 0.7, 1]) expect(fallCurve(fallStart(h, soft), soft)).toBeCloseTo(h, 6);
  });
  it('a soft fall settles with almost no speed left; the default lands at full speed', () => {
    const speed = (p: number, soft: number) => (fallCurve(p - 0.005, soft) - fallCurve(p + 0.005, soft)) / 0.01;
    expect(speed(0.995, 1)).toBeLessThan(0.1 * speed(0.5, 1));
    expect(speed(0.995, 0)).toBeGreaterThan(1.9);
  });
});

describe('flights', () => {
  it('take longer over longer distances, within 0.2-0.4 s, and shorter with reduced motion', () => {
    expect(flightTime(0)).toBeCloseTo(0.2);
    expect(flightTime(100)).toBeLessThan(flightTime(400));
    expect(flightTime(5000)).toBeCloseTo(0.4);
    expect(flightTime(400, true)).toBeLessThan(flightTime(400));
    expect(flightArc(400, true)).toBe(0);
    expect(flightArc(1e4)).toBeLessThanOrEqual(44);
  });
  /** Launch times of beads 0 .. n - 1 of a move. */
  const times = (n: number) => {
    const at = new Float64Array(n);
    for (let k = 1; k < n; k++) at[k] = at[k - 1]! + launchGap(at[k - 1]!);
    return at;
  };
  it('launches start slow and ease to about the steady pace before speeding up', () => {
    expect(launchGap(0)).toBeCloseTo(LAUNCH_START);
    expect(launchGap(0.8)).toBeGreaterThan(LAUNCH_STEADY * 0.85);
    expect(launchGap(0.8)).toBeLessThan(LAUNCH_STEADY * 1.15);
    for (let t = 0.01; t < 20; t += 0.01) expect(launchGap(t)).toBeLessThan(launchGap(t - 0.01));
    const ten = times(10)[9]!;
    expect(ten).toBeGreaterThan(9 * LAUNCH_STEADY); // a small move starts slower than the steady pace
    expect(ten).toBeLessThan(9 * LAUNCH_START);
  });
  it('the pace never turns a corner: the slope of log(gap) changes smoothly', () => {
    const dt = 0.01, slope = (t: number) => (Math.log(launchGap(t + dt)) - Math.log(launchGap(t))) / dt;
    for (let t = 0; t < 6; t += dt) expect(Math.abs(slope(t + dt) - slope(t))).toBeLessThan(0.1);
  });
  it('well after the turn, the launch rate doubles every LAUNCH_DOUBLE s, whatever the move size', () => {
    for (const t of [LAUNCH_TURN + 2.5, 6, 10, 15]) {
      expect(launchGap(t) / launchGap(t + LAUNCH_DOUBLE)).toBeCloseTo(2, 2);
    }
  });
  it('has no cap: more beads take longer, a little longer for each tenfold', () => {
    const big = times(1_000_000), t = (n: number) => big[n - 1]!;
    expect(t(1000)).toBeGreaterThan(5);
    expect(t(1000)).toBeLessThan(7);
    expect(t(1_000_000)).toBeGreaterThan(t(100_000) + 3 * LAUNCH_DOUBLE);
    expect(t(1_000_000)).toBeLessThan(t(100_000) + 4 * LAUNCH_DOUBLE);
  });
});

describe('selection rise', () => {
  it('starts with rings RING_STEP apart, whatever the group size, then speeds up smoothly', () => {
    expect(ringGap(0)).toBeCloseTo(RING_STEP, 4);
    expect(ringGap(0.04)).toBeGreaterThan(RING_STEP * 0.85); // a calm start
    for (let t = 0.005; t < 1; t += 0.005) expect(ringGap(t)).toBeLessThanOrEqual(ringGap(t - 0.005));
    expect(ringGap(0.6) / ringGap(0.6 + RING_DOUBLE)).toBeCloseTo(2, 2); // then the ring rate doubles every RING_DOUBLE s
    const small = ringTimes(10), big = ringTimes(2048);
    for (let d = 0; d <= 10; d++) expect(big[d]).toBe(small[d]); // a big group starts exactly like a small one
  });
  it('keeps even a huge group short, with no cap', () => {
    const at = ringTimes(100_000);
    expect(at[10]!).toBeGreaterThan(0.12);
    expect(at[10]!).toBeLessThan(0.18);
    expect(at[1000]!).toBeLessThan(0.65);
    expect(at[100_000]!).toBeGreaterThan(at[1000]!);
    expect(at[100_000]!).toBeLessThan(1.1);
  });
  it('reuses a long enough buffer', () => {
    const buf = new Float64Array(100);
    expect(ringTimes(50, buf)).toBe(buf);
    expect(ringTimes(200, buf)).not.toBe(buf);
  });
  it('clicks follow the rings, never closer than RING_CLICK_GAP and at most RING_CLICKS', () => {
    expect(ringClicks(ringTimes(0), 0)).toEqual([0]);
    for (const n of [3, 30, 3000]) {
      const at = ringTimes(n), c = ringClicks(at, n);
      expect(c[0]).toBe(0);
      expect(c.length).toBeLessThanOrEqual(RING_CLICKS);
      for (let k = 1; k < c.length; k++) {
        expect(c[k]! - c[k - 1]!).toBeGreaterThanOrEqual(RING_CLICK_GAP);
        expect(Array.from(at)).toContain(c[k]); // each click is a ring starting
      }
    }
    expect(ringClicks(ringTimes(3000), 3000).length).toBe(RING_CLICKS); // a big group gets a full ripple, not one click
  });
  it('fades the outlines in together: at the tap by default, or mid-wave, or at the end', () => {
    const now = outlineSpan(0.6);
    expect(now.from).toBe(0); // the default: right at the tap, whatever the group
    expect(now.to).toBeCloseTo(OUTLINE_START_FADE);
    expect(outlineSpan(0.01)).toEqual(now);
    const mid = outlineSpan(0.6, 'middle');
    expect(mid.to).toBeCloseTo(0.6 + LIFT_TIME); // fully on when the last ring is up
    expect(mid.from).toBeCloseTo((0.6 + LIFT_TIME) / 2); // starting halfway through the wave
    expect(outlineSpan(0.6, 'end').from).toBeGreaterThan(0.6 + LIFT_TIME);
    for (const w of OUTLINE_TIMINGS) {
      const one = outlineSpan(0, w); // a single bead: never a pop
      expect(one.to - one.from).toBeGreaterThanOrEqual(OUTLINE_MIN_FADE - 1e-9);
    }
    expect(outlineAmount(mid.from - 0.01, mid)).toBe(0);
    expect(outlineAmount((mid.from + mid.to) / 2, mid)).toBeCloseTo(0.5);
    expect(outlineAmount(mid.to, mid)).toBeCloseTo(1, 6);
    expect(outlineAmount(10, mid)).toBe(1);
    for (let a = 0.01; a <= 1; a += 0.01) expect(outlineAmount(a, mid)).toBeGreaterThanOrEqual(outlineAmount(a - 0.01, mid));
  });
});

describe('win wave', () => {
  it('each bead jumps like a selected one: rises, hangs at the top, falls back, and rests before and after', () => {
    expect(jumpCurve(0)).toBe(0);
    expect(jumpCurve(-0.1)).toBe(0);
    expect(jumpCurve(JUMP_TIME)).toBe(0);
    expect(jumpCurve(LIFT_TIME * 0.1)).toBeLessThan(0); // the little dip before the rise
    expect(jumpCurve(LIFT_TIME * 0.1, false)).toBeGreaterThan(0);
    expect(jumpCurve(LIFT_TIME + 0.01)).toBe(1);
    expect(jumpCurve(JUMP_TIME - 0.01)).toBeLessThan(0.3);
    expect(jumpCurve(JUMP_TIME - 0.01)).toBeGreaterThan(0);
  });
  it('starts about when the zoom out settles and is over before the panel', () => {
    expect(WIN_WAVE_AT).toBeGreaterThan(WIN_FIT * 0.7);
    expect(WIN_WAVE_AT).toBeLessThanOrEqual(WIN_FIT);
    // the panel comes a beat after the last bead's jump ends, not at a fixed time
    expect(winPanelDelay(1)).toBeGreaterThan(WIN_WAVE_AT + 1 + JUMP_TIME);
    expect(winPanelDelay(1)).toBeLessThan(WIN_WAVE_AT + 1 + JUMP_TIME + 0.3);
    expect(winPanelDelay(0.5)).toBeLessThan(winPanelDelay(1.2));
    expect(winPanelDelay(null)).toBeGreaterThan(WIN_FIT); // no wave: right after the zoom
  });
});

describe('landing', () => {
  it('squashes on contact, overshoots a little and rests at 1', () => {
    expect(landScale(0)).toBeCloseTo(0.92);
    let max = 0;
    for (let t = 0; t <= 0.3; t += 0.005) max = Math.max(max, landScale(t));
    expect(max).toBeGreaterThan(1.01);
    expect(max).toBeLessThan(1.05);
    expect(landScale(0.5)).toBe(1);
    expect(landScale(-1)).toBe(1);
  });
  it('notes stay on the pentatonic scale and in range', () => {
    for (let k = 0; k < NOTE_COUNT; k++) expect(PENTATONIC).toContain(noteSemitones(k) % 12 as (typeof PENTATONIC)[number]);
    expect(noteSemitones(-3)).toBe(0);
    expect(noteSemitones(99)).toBe(noteSemitones(NOTE_COUNT - 1));
  });
  it('a run climbs below the home note, starts higher the fuller its color is, and ends on the home note', () => {
    expect(landingNote(0, 1)).toBeGreaterThan(landingNote(0, 0));
    expect(landingNote(0.9, 0)).toBeGreaterThan(landingNote(0.1, 0));
    for (let r = 0; r < 50; r++) expect(landingNote(0.99, r)).toBeLessThan(HOME_NOTE);
    expect(landingNote(0.3, 5)).toBe(landingNote(0.3, 0)); // a long run rolls back down instead of sticking
    expect(landingNote(1, 0)).toBe(HOME_NOTE);
    expect(landingNote(-1, -1)).toBe(0);
    expect(CHORD_NOTES[CHORD_NOTES.length - 1]).toBe(HOME_NOTE); // the chord is built up to the last bead's note
    expect(HOME_NOTE).toBeLessThan(NOTE_COUNT);
  });
  it('clicks get quieter as more land at once', () => {
    expect(clickGain(1)).toBe(1);
    expect(clickGain(200)).toBeLessThan(clickGain(20));
    expect(clickGain(200) * 200).toBeGreaterThan(clickGain(20) * 20); // denser, though not louder per click
  });
  it('haptic ticks stay soft', () => {
    expect(landingTick(0)).toBeCloseTo(0.4);
    expect(landingTick(1)).toBeCloseTo(0.65);
  });
});

describe('win', () => {
  it('fades the top bar and tray away, then back once the panel shows', () => {
    expect(presentAt(0, -1)).toBe(0);
    expect(presentAt(WIN_PRESENT_AT + WIN_FADE, -1)).toBe(1);
    expect(presentAt(5, 0)).toBe(1);
    expect(presentAt(10, WIN_FADE)).toBe(0);
  });
});
