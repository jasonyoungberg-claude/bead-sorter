// Sound: dry plastic bead clicks made by modal synthesis (no audio files), landings that play a soft rising
// pentatonic melody ending on the home note when a color is finished, and completion chords. Quiet and low-passed.
import {
  noteSemitones, landingNote, clickGain, CHORD_NOTES, NOTE_RING, CHORD_HUSH,
} from '../core/feel.ts';
import { feel } from '../core/feel-tuning.ts';

let ctx: AudioContext | null = null, enabled = true;
/** Output buses at fixed stereo positions (PANS), so a click needs no panner node of its own. */
let buses: GainNode[] = [];
/** Pre-rendered sounds: variants of each click, a short pluck for the melody and a longer bell for chords. */
let bank: { pick: AudioBuffer[]; land: AudioBuffer[]; tray: AudioBuffer[]; knock: AudioBuffer[]; pluck: AudioBuffer;
  bell: AudioBuffer } | null = null;
let voices = 0, lastVariant = -1, lastClick = -1, lastNote = -1, run = 0, hushUntil = 0, lastMistake = 0;
/** Landings per second lately: a count that decays with RATE_TIME (O(1) per landing, however many land). */
let landCount = 0, landCountAt = 0, offCount = 0, offCountAt = 0, lastOff = -1;

const PANS = [-0.3, -0.15, 0, 0.15, 0.3];
const MAX_VOICES = 48;   // clicks are skipped past this many sounds at once (notes and chords always play)
// Levels, the click rate cap and the melody's note spacing are live tuning (feel(): developer menu → Game feel).
const clickGap = () => 1 / feel().maxClickRate; // denser than this many clicks a second sounds the same
const RUN_RESET = 0.35;  // a pause this long starts a new run of notes
const TONE_MIDI = 72, ROOT = 67; // the pluck and bell are rendered at C5; the melody's root is G4
const RATE_TIME = 0.25;  // seconds the landing rate looks back over
/** Landing sounds play this long after the bead lands, minus how late the frame noticed it, so they keep their real
 * spacing when frames are slow or uneven instead of bunching up on frame boundaries. */
const LOOKAHEAD = 0.04;

export function setSoundEnabled(v: boolean) { enabled = v; }
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // buses → gentle low-pass (no harsh highs) → soft compressor → destination
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9500; lp.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 3; comp.knee.value = 10;
    const master = ctx.createGain(); master.gain.value = 0.7;
    master.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
    buses = PANS.map((p) => {
      const g = ctx!.createGain();
      if (p) { const s = ctx!.createStereoPanner(); s.pan.value = p; g.connect(s); s.connect(master); }
      else g.connect(master);
      return g;
    });
    bank = render(ctx.sampleRate);
  }
  if (ctx.state === 'suspended') ctx.resume();
}
const ok = () => enabled && !!ctx && ctx.state === 'running' && !!bank;

// ---- Synthesis (once, at unlock) ----

/** A small seeded RNG, so the variants sound the same every launch. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A hard plastic bead striking something: a burst of noise (most of the sound) shaped by a few inharmonic modes
 * that die out within a few milliseconds, so it clicks instead of ringing (long, pure modes sound like drips).
 * modes: [frequency Hz, amplitude, decay s]; bright: 0 dull .. 1 bright noise. */
function modal(sr: number, dur: number, modes: [number, number, number][], noise: number, noiseDecay: number, bright: number,
  rand: () => number) {
  const n = Math.ceil(sr * dur), d = new Float32Array(n);
  for (const [f, a, dec] of modes) {
    const w = (2 * Math.PI * f) / sr, ph = rand() * Math.PI * 2;
    for (let i = 0; i < n; i++) d[i]! += a * Math.exp(-i / (sr * dec)) * Math.sin(w * i + ph);
  }
  let lp = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    lp += (0.25 + 0.5 * (1 - bright)) * (w - lp);              // duller noise: more low-pass
    const x = bright * (w - prev) + (1 - bright) * lp; prev = w; // brighter noise: more high-pass
    d[i]! += noise * x * Math.exp(-i / (sr * noiseDecay));
  }
  for (let i = 0; i < Math.min(n, 8); i++) d[i]! *= i / 8; // no click from a hard digital start
  return normalize(d);
}
function normalize(d: Float32Array) {
  let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]!));
  if (peak > 0) for (let i = 0; i < d.length; i++) d[i]! /= peak;
  return d;
}
/** A soft glassy tone at TONE_MIDI: a sine with a few quiet overtones that rings for about `ring` seconds. */
function tone(sr: number, ring: number) {
  const f = 440 * Math.pow(2, (TONE_MIDI - 69) / 12), n = Math.ceil(sr * ring * 2), d = new Float32Array(n);
  const partials: [number, number, number][] = [[1, 1, 0.5], [2, 0.18, 0.25], [3, 0.06, 0.14], [5.4, 0.03, 0.05]];
  for (const [m, a, dec] of partials) {
    const w = (2 * Math.PI * f * m) / sr, k = dec * ring;
    for (let i = 0; i < n; i++) d[i]! += a * Math.exp(-i / (sr * k)) * Math.sin(w * i);
  }
  const att = Math.floor(sr * 0.004), rel = Math.floor(sr * 0.05);
  for (let i = 0; i < Math.min(n, att); i++) d[i]! *= i / att;
  for (let i = 0; i < rel; i++) d[n - 1 - i]! *= i / rel;
  return normalize(d);
}
function buffer(sr: number, data: Float32Array) {
  const b = ctx!.createBuffer(1, data.length, sr);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}
function render(sr: number) {
  const r = rng(7);
  const jit = (x: number, by: number) => x * (1 + (r() * 2 - 1) * by);
  const set = (count: number, make: () => Float32Array) => Array.from({ length: count }, () => buffer(sr, make()));
  // Picking a bead up: light and bright. Landing in a hole: a fuller tick with a little body. Tray: softer and
  // lower. Knock (a tap that can't be used): dull and muffled.
  const pick = set(5, () => modal(sr, 0.04, [[jit(3200, 0.06), 0.5, 0.0035], [jit(3200 * 2.3, 0.05), 0.25, 0.002]],
    1, 0.0025, 0.8, r));
  const land = set(6, () => modal(sr, 0.05, [[jit(1900, 0.07), 0.6, 0.005], [jit(1900 * 2.45, 0.05), 0.3, 0.003],
    [jit(1900 * 3.7, 0.05), 0.15, 0.002], [jit(480, 0.1), 0.35, 0.006]], 1, 0.003, 0.6, r));
  const tray = set(4, () => modal(sr, 0.05, [[jit(1200, 0.07), 0.5, 0.005], [jit(1200 * 2.6, 0.05), 0.2, 0.003],
    [jit(320, 0.1), 0.4, 0.007]], 1, 0.004, 0.35, r));
  const knock = set(3, () => modal(sr, 0.08, [[jit(520, 0.05), 0.8, 0.012], [jit(520 * 2.2, 0.05), 0.2, 0.006],
    [jit(170, 0.05), 0.6, 0.016]], 0.6, 0.006, 0.05, r));
  return { pick, land, tray, knock, pluck: buffer(sr, tone(sr, NOTE_RING)), bell: buffer(sr, tone(sr, 1.6)) };
}

// ---- Playback ----

const cents = (c: number) => Math.pow(2, c / 1200);
const db = (d: number) => Math.pow(10, d / 20);
const jitter = (by: number) => (Math.random() * 2 - 1) * by;
/** The bus nearest to stereo position pan (-1..1). */
function busFor(pan: number) {
  let best = 0;
  for (let k = 1; k < PANS.length; k++) if (Math.abs(PANS[k]! - pan) < Math.abs(PANS[best]! - pan)) best = k;
  return buses[best]!;
}

/** Play a buffer at time t. rate: playback rate (pitch), gain, pan -1..1, attack: seconds of fade-in. */
function play(buf: AudioBuffer, t: number, rate: number, gain: number, pan = 0, attack = 0, force = false) {
  if (!force && voices >= MAX_VOICES) return;
  gain *= feel().volume;
  const c = ctx!, s = c.createBufferSource(), g = c.createGain();
  s.buffer = buf; s.playbackRate.value = rate;
  if (attack > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); } else g.gain.value = gain;
  s.connect(g); g.connect(busFor(pan));
  voices++;
  s.onended = () => { voices--; };
  s.start(t);
}
/** A random variant, never the same one twice in a row. */
function pickVariant(list: AudioBuffer[]) {
  let k = Math.floor(Math.random() * list.length);
  if (k === lastVariant && list.length > 1) k = (k + 1) % list.length;
  lastVariant = k;
  return list[k]!;
}
/** One click with small random pitch (±40 cents) and level (±2 dB) changes, so repeats never sound identical. */
function click(list: AudioBuffer[], t: number, rate: number, gain: number, pan = 0) {
  play(pickVariant(list), t, rate * cents(jitter(40)), gain * db(jitter(2)), pan);
}
/** A pitched tone `semis` above the melody's root. */
function note(buf: AudioBuffer, t: number, semis: number, gain: number, pan = 0, attack = 0) {
  play(buf, t, Math.pow(2, (ROOT + semis - TONE_MIDI) / 12), gain, pan, attack, true);
}

/** A landing, for its sound: into the tray or a hole of its own color, how full that color is now (0..1), where it
 * is in the stereo field (-1..1), and how many seconds ago it landed (the frame loop sees it a little late). */
export interface Landing { tray: boolean; own: boolean; progress: number; pan: number; ago: number }

export const sfx = {
  /** Picking up beads from the tray. */
  select() { if (!ok()) return; click(bank!.pick, ctx!.currentTime, 1, feel().pickVolume); },
  /** Putting a selection back down. */
  deselect() { if (!ok()) return; click(bank!.land, ctx!.currentTime, 0.85, 0.24); },
  /** A board selection rising in rings (seconds from now, core/feel.ts ringClicks): a pickup click each, rising and
   * fading, so a big group sounds like a ripple that speeds up. */
  rise(waves: number[]) {
    if (!ok()) return;
    const now = ctx!.currentTime;
    waves.forEach((d, k) => click(bank!.pick, now + d, cents(k * 40), feel().pickVolume * Math.pow(0.8, k)));
  },
  /** A bead landing in a hole or the tray: one click each (up to 60 a second), at its real landing time, quieter the
   * more clicks play so a big move sounds denser rather than louder. Landings in their own color also play the next
   * melody note. */
  land(l: Landing) {
    if (!ok()) return;
    const now = ctx!.currentTime, t = now + Math.max(0, LOOKAHEAD - Math.max(0, l.ago));
    landCount = landCount * Math.exp(-Math.max(0, now - landCountAt) / RATE_TIME) + 1; landCountAt = now;
    // Loudness follows the clicks actually heard: past 60 a second the extra landings are skipped, not heard.
    const heard = clickGain(Math.min(landCount / RATE_TIME, 1 / clickGap()));
    if (t - lastClick >= clickGap()) {
      lastClick = t;
      // Half as loud as a lone click: every bead also gets a takeoff click (takeoff), and the pair is the bead's sound.
      const v = feel().landVolume;
      if (l.tray) click(bank!.tray, t, 1, 0.75 * v * heard, l.pan);
      else click(bank!.land, t, l.own ? 1 : 0.92, v * heard, l.pan);
    }
    const last = l.progress >= 1; // the bead that finishes its color always gets its note: the home note
    if (l.own && !l.tray && (last || (t - lastNote >= feel().noteGap && t >= hushUntil))) {
      if (t - lastNote > RUN_RESET) run = 0;
      lastNote = t;
      const k = landingNote(l.progress, run++);
      const busy = Math.min(1, heard * 1.4); // softer in a long, fast run
      note(bank!.pluck, t, noteSemitones(k), feel().melodyVolume * (last ? 0.08 : (0.05 + 0.025 * l.progress) * busy), l.pan * 0.6);
    }
  },
  /** A bead leaving for its flight: a light pickup click at half volume, the start of the bead's start-and-stop
   * pair (the landing is the stop). Same rules as landings: at its real time, at most 60 a second, softer when dense.
   * ago: seconds since it left. */
  takeoff(pan: number, ago: number) {
    if (!ok()) return;
    const now = ctx!.currentTime, t = now + Math.max(0, LOOKAHEAD - Math.max(0, ago));
    offCount = offCount * Math.exp(-Math.max(0, now - offCountAt) / RATE_TIME) + 1; offCountAt = now;
    if (t - lastOff < clickGap()) return;
    lastOff = t;
    click(bank!.pick, t, 0.9, feel().takeoffVolume * clickGain(Math.min(offCount / RATE_TIME, 1 / clickGap())), pan);
  },
  /** A tap that can't be used (wrong hole, full tray): a soft, dull knock, not a scolding. */
  mistake() {
    if (!ok()) return;
    const t = ctx!.currentTime;
    if (t - lastMistake < 0.15) return;
    lastMistake = t;
    click(bank!.knock, t, 1, 0.3);
  },
  /** A color finished: after a beat of stillness, a chord built up to the home note its last bead just played.
   * Melody notes stay quiet while it sounds. */
  complete() {
    if (!ok()) return;
    const t = ctx!.currentTime + feel().completePause, cv = feel().chordVolume;
    hushUntil = t + CHORD_HUSH;
    CHORD_NOTES.forEach((k, i) => note(bank!.bell, t + i * 0.03, noteSemitones(k), cv * (i === CHORD_NOTES.length - 1 ? 0.06 : 0.075)));
  },
  /** New tray slots opening, a moment after the chord. */
  unlock() {
    if (!ok()) return;
    const t = ctx!.currentTime + feel().completePause + feel().unlockDelay;
    click(bank!.pick, t, 0.9, 0.25); note(bank!.pluck, t, noteSemitones(11), 0.045);
  },
  /** The picture is finished: the melody runs up to the home note and resolves into a swelling chord. */
  win() {
    if (!ok()) return;
    const t = ctx!.currentTime + 0.1;
    hushUntil = t + 2;
    for (let k = 0; k <= 10; k++) note(bank!.pluck, t + k * 0.07, noteSemitones(k), 0.06);
    const at = t + 0.8;
    [-12, 0, 4, 7, 12].forEach((s, i) => note(bank!.bell, at + i * 0.02, s, i ? 0.07 : 0.09, 0, 0.12));
  },
  /** Undo or redo: beads picked back up. */
  undo() { if (!ok()) return; click(bank!.pick, ctx!.currentTime, 0.8, 0.3); },
};
