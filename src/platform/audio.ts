// Small synthesized sound kit (no audio files). Soft, short, pentatonic; the frequent sounds are kept quiet.
let ctx: AudioContext | null = null, master: GainNode | null = null, enabled = true;
let noiseBuf: AudioBuffer | null = null, lastLift = 0, lastDrop = 0;

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function setSoundEnabled(v: boolean) { enabled = v; }
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = 0.55;
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
const ok = () => enabled && ctx && ctx.state === 'running';

function tone(freq: number, t: number, dur: number, vol: number, type: OscillatorType = 'sine', attack = 0.004) {
  const o = ctx!.createOscillator(), g = ctx!.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master!);
  o.start(t); o.stop(t + dur + 0.02);
  return o;
}
function noise(t: number, dur: number, vol: number, freq: number, q = 1.5, type: BiquadFilterType = 'bandpass') {
  const s = ctx!.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx!.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx!.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master!);
  s.start(t); s.stop(t + dur + 0.02);
}
// plastic bead click
function click(t: number, pitch = 1, vol = 1) {
  noise(t, 0.035, 0.22 * vol, 3200 * pitch, 2.5);
  tone(1250 * pitch, t, 0.05, 0.07 * vol, 'triangle', 0.001);
}

export const sfx = {
  select(n = 1) {
    if (!ok()) return;
    const t = ctx!.currentTime;
    click(t, 1.0, 0.32);
    if (n > 1) click(t + 0.03, 1.12, 0.18);
  },
  deselect() { if (!ok()) return; click(ctx!.currentTime, 0.8, 0.24); },
  /** Selection rising in waves: a click per wave (seconds from now), loud for the first few, then fading out. */
  rise(waves: number[]) {
    if (!ok()) return;
    const now = ctx!.currentTime;
    waves.forEach((d, k) => click(now + d, 1.0 + k * 0.025, (k < 3 ? 0.32 : 0.32 * Math.pow(0.6, k - 2)) * (k ? 0.8 : 1)));
  },
  /** A bead taking off (weak), throttled so long runs don't pile up. */
  lift() { if (!ok() || ctx!.currentTime - lastLift < 0.03) return; lastLift = ctx!.currentTime; click(lastLift, 1.15, 0.09); },
  /** A bead landing (weak), throttled. toTray lands lower. */
  drop(toTray = false) {
    if (!ok() || ctx!.currentTime - lastDrop < 0.03) return;
    const t = lastDrop = ctx!.currentTime;
    click(t, toTray ? 0.75 : 0.9, 0.13);
    tone(midi(toTray ? 67 : 72), t, 0.08, 0.005, 'sine', 0.003);
  },
  error() {
    if (!ok()) return;
    const t = ctx!.currentTime;
    const o = tone(180, t, 0.14, 0.06, 'sine', 0.005);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.13);
    noise(t, 0.04, 0.027, 500, 1);
  },
  complete() {
    if (!ok()) return;
    const t = ctx!.currentTime + 0.05;
    [0, 4, 7, 12, 16].forEach((s, i) => {
      tone(midi(72 + s), t + i * 0.07, 0.9, 0.07, 'sine');
      tone(midi(72 + s) * 2.76, t + i * 0.07, 0.35, 0.015, 'sine');
    });
  },
  unlock() {
    if (!ok()) return;
    const t = ctx!.currentTime + 0.45;
    tone(midi(84), t, 0.3, 0.05, 'triangle'); tone(midi(91), t + 0.08, 0.4, 0.05, 'triangle');
  },
  win() {
    if (!ok()) return;
    const t = ctx!.currentTime + 0.1;
    [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => {
      tone(midi(m), t + i * 0.09, 1.6, 0.06, 'sine');
      tone(midi(m) * 2, t + i * 0.09, 0.6, 0.02, 'triangle');
    });
    [72, 76, 79].forEach((m) => tone(midi(m), t + 0.8, 2.2, 0.05, 'sine', 0.05));
  },
  undo() { if (!ok()) return; const t = ctx!.currentTime; click(t, 0.7, 0.38); tone(midi(65), t, 0.1, 0.02); },
};
