// Game feel curves and the landing melody (core/feel.ts).
import { describe, it, expect } from 'vitest';
import {
  liftCurve, fallCurve, fallStart, flightTime, flightArc, launchGap, launchRamp, landScale, noteSemitones, landingNote, clickGain,
  landingTick, presentAt, PENTATONIC, NOTE_COUNT, HOME_NOTE, CHORD_NOTES, LAUNCH_START, LAUNCH_STEADY, LAUNCH_HOLD,
  LAUNCH_CAP, WIN_PRESENT_AT, WIN_FADE,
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
  /** Seconds for beads from .. n - 1 to launch, with the ramp launchRamp picks. */
  const duration = (n: number, from = 0) => {
    const r = launchRamp(from, n);
    let t = 0;
    for (let k = from; k < n - 1; k++) t += launchGap(k, r);
    return t;
  };
  it('launches start slow and ease to a steady pace, without steps', () => {
    expect(launchGap(0)).toBeCloseTo(LAUNCH_START);
    expect(launchGap(LAUNCH_HOLD)).toBeCloseTo(LAUNCH_STEADY, 2);
    const r = launchRamp(0, 100_000);
    for (let k = 1; k < 5000; k++) {
      expect(launchGap(k, r)).toBeLessThanOrEqual(launchGap(k - 1, r));
      expect(launchGap(k - 1, r) - launchGap(k, r)).toBeLessThan(0.015); // no visible jump in pace
    }
  });
  it('a move that fits in LAUNCH_CAP s keeps the steady pace', () => {
    expect(launchRamp(0, 10)).toBe(Infinity);
    expect(launchRamp(0, 120)).toBe(Infinity);
    const ten = duration(10);
    expect(ten).toBeGreaterThan(9 * LAUNCH_STEADY); // a small move starts slower than the steady pace
    expect(ten).toBeLessThan(9 * LAUNCH_START);
  });
  it('a bigger move speeds up only as much as it needs to finish in about LAUNCH_CAP s', () => {
    for (const n of [200, 1000, 20_000, 4_200_000]) {
      const t = duration(n);
      expect(t).toBeLessThan(LAUNCH_CAP + 0.05);
      expect(t).toBeGreaterThan(LAUNCH_CAP - 0.2);
    }
    expect(launchRamp(0, 1000)).toBeGreaterThan(launchRamp(0, 100_000)); // more beads: a stronger speed-up
  });
  it('a big move speeds up gradually: the launch rate never more than doubles in a quarter second', () => {
    for (const n of [300, 2000, 100_000]) {
      const r = launchRamp(0, n), at: number[] = [0];
      for (let k = 0; k < n - 1; k++) at.push(at[k]! + launchGap(k, r));
      let j = 0;
      for (let k = 0; k < n - 1; k++) {
        while (j < n - 2 && at[j]! - at[k]! < 0.25) j++;
        if (at[j]! - at[k]! < 0.25) break;
        expect(launchGap(k, r) / launchGap(j, r)).toBeLessThan(2.2);
      }
    }
    expect(duration(1000, 300)).toBeLessThan(LAUNCH_CAP + 0.05); // beads joining later get their own 5 s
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
