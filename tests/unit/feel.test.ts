// Game feel curves and the landing melody (core/feel.ts).
import { describe, it, expect } from 'vitest';
import {
  liftCurve, fallCurve, fallStart, flightTime, flightArc, launchGaps, nextGap, landScale, noteSemitones, landingNote,
  landingTick, flattenAt, PENTATONIC, NOTE_COUNT, FLIGHT_TOTAL, WIN_FLATTEN_AT, WIN_FLATTEN,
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
  it('launch gaps speed up and a whole stream launches within FLIGHT_TOTAL', () => {
    for (const n of [1, 3, 10, 40, 500, 4_000_000]) {
      let { gap, min } = launchGaps(n), total = 0;
      for (let k = 1; k < n && k < 100_000; k++) { total += gap; const g2 = nextGap(gap, min); expect(g2).toBeLessThanOrEqual(gap); gap = g2; }
      expect(total).toBeLessThanOrEqual(FLIGHT_TOTAL + 1e-9);
    }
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
  it('a run climbs, and starts higher the fuller its color is', () => {
    expect(landingNote(0, 1)).toBeGreaterThan(landingNote(0, 0));
    expect(landingNote(0.9, 0)).toBeGreaterThan(landingNote(0.1, 0));
    expect(landingNote(1, 100)).toBe(NOTE_COUNT - 1);
    expect(landingNote(-1, -1)).toBe(0);
  });
  it('haptic ticks stay soft', () => {
    expect(landingTick(0)).toBeCloseTo(0.2);
    expect(landingTick(1)).toBeCloseTo(0.35);
  });
});

describe('win', () => {
  it('flattens from 0 to 1 over WIN_FLATTEN s after WIN_FLATTEN_AT', () => {
    expect(flattenAt(0)).toBe(0);
    expect(flattenAt(WIN_FLATTEN_AT + WIN_FLATTEN / 2)).toBeCloseTo(0.5);
    expect(flattenAt(WIN_FLATTEN_AT + WIN_FLATTEN)).toBe(1);
    expect(flattenAt(1e9)).toBe(1);
  });
});
