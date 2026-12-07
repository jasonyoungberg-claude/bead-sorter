// Sound: physical bead clicks made by modal synthesis (no audio files), landings that play a soft rising pentatonic
// melody as a color fills, chords for completions, and a "pour" texture for big moves. Low-passed and quiet.
import { noteSemitones, landingNote, NOTE_COUNT, UNLOCK_DELAY, COMPLETE_PAUSE } from '../core/feel.ts';

let ctx: AudioContext | null = null, bus: GainNode | null = null, enabled = true;
/** Pre-rendered sounds: variants of each click, one bell tone (pitched by playback rate), the pour loop. */
let bank: { pick: AudioBuffer[]; land: AudioBuffer[]; tray: AudioBuffer[]; bell: AudioBuffer; pour: AudioBuffer } | null = null;
let voices = 0, lastVariant = -1, lastClick = 0, lastNote = -1, run = 0;
let pour: { src: AudioBufferSourceNode; gain: GainNode } | null = null, pourTimer = 0;
const landTimes: number[] = []; // recent landing times, for the pour texture's level

const MAX_VOICES = 12;   // clicks are skipped past this many sounds at once (chords always play)
const CLICK_GAP = 0.035; // at most one landing click per this many seconds...
const NOTE_GAP = 0.07;   // ...and one melody note per this many
const RUN_RESET = 0.35;  // a pause this long starts a new run of notes
const BELL_MIDI = 72, ROOT = 67; // the bell is rendered at C5; the melody starts at G4
const POUR_RATE = 30;    // landings per second above which the pour texture fades in

export function setSoundEnabled(v: boolean) { enabled = v; if (!v) stopPour(); }
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // bus → gentle low-pass (no harsh highs) → soft compressor → destination
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9500; lp.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 3; comp.knee.value = 10;
    bus = ctx.createGain(); bus.gain.value = 0.7;
    bus.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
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
/** A hard plastic bead striking something: a few inharmonic modes that ring briefly, plus a tiny noise transient.
 * modes: [frequency Hz, amplitude, decay s]. */
function modal(sr: number, dur: number, modes: [number, number, number][], noise: number, noiseDecay: number, rand: () => number) {
  const n = Math.ceil(sr * dur), d = new Float32Array(n);
  for (const [f, a, dec] of modes) {
    const w = (2 * Math.PI * f) / sr, ph = rand() * Math.PI * 2;
    for (let i = 0; i < n; i++) d[i]! += a * Math.exp(-i / (sr * dec)) * Math.sin(w * i + ph);
  }
  let lp = 0;
  for (let i = 0; i < n; i++) { lp += 0.5 * ((rand() * 2 - 1) - lp); d[i]! += noise * lp * Math.exp(-i / (sr * noiseDecay)); }
  for (let i = 0; i < Math.min(n, 24); i++) d[i]! *= i / 24; // no click from a hard start
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) d[i]! /= peak;
  return d;
}
function buffer(sr: number, data: Float32Array) {
  const b = ctx!.createBuffer(1, data.length, sr);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}
function render(sr: number) {
  const r = rng(7);
  const jit = (x: number, by: number) => x * (1 + (r() * 2 - 1) * by);
  // Picking a bead up: light and bright. Landing in a hole: a fuller "tock" with a low body. Tray: softer, lower.
  const pick = Array.from({ length: 5 }, () => buffer(sr, modal(sr, 0.07, [
    [jit(2900, 0.06), 1, 0.012], [jit(2900 * 2.31, 0.05), 0.35, 0.007], [jit(2900 * 3.9, 0.05), 0.15, 0.004]], 0.25, 0.003, r)));
  const land = Array.from({ length: 6 }, () => buffer(sr, modal(sr, 0.12, [
    [jit(1650, 0.07), 1, 0.018], [jit(1650 * 2.45, 0.05), 0.4, 0.01], [jit(1650 * 4.1, 0.05), 0.18, 0.005],
    [jit(420, 0.1), 0.55, 0.022]], 0.3, 0.004, r)));
  const tray = Array.from({ length: 4 }, () => buffer(sr, modal(sr, 0.12, [
    [jit(1100, 0.07), 1, 0.016], [jit(1100 * 2.6, 0.05), 0.3, 0.008], [jit(300, 0.1), 0.6, 0.025]], 0.15, 0.004, r)));
  // A soft glassy bell for the melody and chords: a sine with a few quiet overtones, decaying over ~1.5 s.
  const bf = 440 * Math.pow(2, (BELL_MIDI - 69) / 12), bn = Math.ceil(sr * 1.8), bd = new Float32Array(bn);
  const partials: [number, number, number][] = [[1, 1, 0.9], [2, 0.18, 0.45], [3, 0.06, 0.25], [5.4, 0.03, 0.08]];
  for (const [m, a, dec] of partials) {
    const w = (2 * Math.PI * bf * m) / sr;
    for (let i = 0; i < bn; i++) bd[i]! += a * Math.exp(-i / (sr * dec)) * Math.sin(w * i);
  }
  for (let i = 0; i < Math.min(bn, sr * 0.004); i++) bd[i]! *= i / (sr * 0.004);
  // The pour: a 2 s loop of many tiny, quiet clicks at random pitches, like beads poured into a tray.
  const pn = sr * 2, pd = new Float32Array(pn);
  for (let k = 0; k < 260; k++) {
    const at = Math.floor(r() * pn), f = 1200 + r() * 2600, a = 0.2 + r() * 0.8, dec = 0.004 + r() * 0.008, w = (2 * Math.PI * f) / sr;
    for (let i = 0; i < sr * 0.05; i++) pd[(at + i) % pn]! += a * Math.exp(-i / (sr * dec)) * Math.sin(w * i);
  }
  let peak = 0; for (let i = 0; i < pn; i++) peak = Math.max(peak, Math.abs(pd[i]!));
  for (let i = 0; i < pn; i++) pd[i]! /= peak;
  return { pick, land, tray, bell: buffer(sr, bd), pour: buffer(sr, pd) };
}

// ---- Playback ----

const cents = (c: number) => Math.pow(2, c / 1200);
const db = (d: number) => Math.pow(10, d / 20);
const jitter = (by: number) => (Math.random() * 2 - 1) * by;

/** Play a buffer at time t. rate: playback rate (pitch), gain, pan -1..1, attack: seconds of fade-in. */
function play(buf: AudioBuffer, t: number, rate: number, gain: number, pan = 0, attack = 0, force = false) {
  if (!force && voices >= MAX_VOICES) return;
  const c = ctx!, s = c.createBufferSource(), g = c.createGain();
  s.buffer = buf; s.playbackRate.value = rate;
  if (attack > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); } else g.gain.value = gain;
  s.connect(g);
  if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(bus!); }
  else g.connect(bus!);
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
/** The bell at melody note k (or at semitones above the root with semis). */
function bell(t: number, semis: number, gain: number, pan = 0, attack = 0) {
  play(bank!.bell, t, Math.pow(2, (ROOT + semis - BELL_MIDI) / 12), gain, pan, attack, true);
}

/** Fade the pour texture toward the current landing rate; it stops itself once landings stop. */
function updatePour(t: number) {
  while (landTimes.length && landTimes[0]! < t - 0.25) landTimes.shift();
  const rate = landTimes.length / 0.25;
  const level = rate > POUR_RATE ? Math.min(1, (rate - POUR_RATE) / 120) * 0.16 : 0;
  if (level > 0 && !pour) {
    const c = ctx!, src = c.createBufferSource(), gain = c.createGain();
    src.buffer = bank!.pour; src.loop = true; src.playbackRate.value = 0.9 + Math.random() * 0.2;
    gain.gain.value = 0; src.connect(gain); gain.connect(bus!); src.start(t, Math.random() * 2);
    pour = { src, gain };
    pourTimer = window.setInterval(() => { if (ctx && ctx.state === 'running') updatePour(ctx.currentTime); else stopPour(); }, 100);
  }
  if (!pour) return;
  pour.gain.gain.setTargetAtTime(level, t, level > 0 ? 0.04 : 0.12);
  if (level === 0 && !landTimes.length) stopPour(0.6);
}
function stopPour(after = 0) {
  if (!pour) return;
  window.clearInterval(pourTimer);
  const p = pour; pour = null;
  try { p.gain.gain.setTargetAtTime(0, ctx!.currentTime, 0.1); p.src.stop(ctx!.currentTime + after); } catch {}
}

/** Where a landing happened, for the sound's place in the stereo field and its note. */
export interface Landing { tray: boolean; own: boolean; progress: number; pan: number }

export const sfx = {
  /** Picking up beads from the tray. */
  select() { if (!ok()) return; click(bank!.pick, ctx!.currentTime, 1, 0.32); },
  /** Putting a selection back down. */
  deselect() { if (!ok()) return; click(bank!.land, ctx!.currentTime, 0.85, 0.2); },
  /** A board selection rising in rings (seconds from now): a pickup click per ring, rising and fading. */
  rise(waves: number[]) {
    if (!ok()) return;
    const now = ctx!.currentTime;
    waves.slice(0, 6).forEach((d, k) => click(bank!.pick, now + d, cents(k * 50), 0.32 * Math.pow(0.72, k)));
  },
  /** A bead landing in a hole or the tray. Clicks are thinned to one per CLICK_GAP; above POUR_RATE landings a
   * second they blend into the pour. Landings in their own color also play the next melody note. */
  land(l: Landing) {
    if (!ok()) return;
    const t = ctx!.currentTime;
    landTimes.push(t); updatePour(t);
    if (t - lastClick >= CLICK_GAP) {
      lastClick = t;
      const thin = pour ? 0.6 : 1;
      if (l.tray) click(bank!.tray, t, 1, 0.3 * thin, l.pan);
      else click(bank!.land, t, l.own ? 1 : 0.92, 0.42 * thin, l.pan);
    }
    if (l.own && !l.tray && t - lastNote >= NOTE_GAP) {
      if (t - lastNote > RUN_RESET) run = 0;
      lastNote = t;
      const k = landingNote(l.progress, run++);
      bell(t, noteSemitones(k), 0.05 + 0.03 * (k / (NOTE_COUNT - 1)), l.pan * 0.6);
    }
  },
  /** Tapping the tray when it's full: a soft, low knock (information, not a scolding). */
  blocked() { if (!ok()) return; click(bank!.tray, ctx!.currentTime, 0.7, 0.22); },
  /** A color finished: after a beat of stillness, a chord in the melody's key. */
  complete() {
    if (!ok()) return;
    const t = ctx!.currentTime + COMPLETE_PAUSE;
    [5, 7, 9, 10].forEach((k, i) => bell(t + i * 0.045, noteSemitones(k), 0.085 - i * 0.01));
    bell(t + 0.2, noteSemitones(NOTE_COUNT - 1) + 12, 0.02);
  },
  /** New tray slots opening, a moment after the chord. */
  unlock() {
    if (!ok()) return;
    const t = ctx!.currentTime + COMPLETE_PAUSE + UNLOCK_DELAY;
    click(bank!.pick, t, 0.9, 0.25); bell(t, noteSemitones(10), 0.05); bell(t + 0.08, noteSemitones(11), 0.045);
  },
  /** The picture is finished: the melody runs up and resolves into a swelling chord. */
  win() {
    if (!ok()) return;
    const t = ctx!.currentTime + 0.1;
    for (let k = 0; k < 11; k++) bell(t + k * 0.07, noteSemitones(k), 0.06);
    const at = t + 0.85;
    [-12, 0, 4, 7, 12].forEach((s, i) => bell(at + i * 0.02, s, i ? 0.07 : 0.09, 0, 0.12));
  },
  /** Undo or redo: beads picked back up. */
  undo() { if (!ok()) return; click(bank!.pick, ctx!.currentTime, 0.8, 0.3); },
};
