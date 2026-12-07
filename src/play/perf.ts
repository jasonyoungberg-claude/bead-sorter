// Performance overlay (developer menu): frame rate, frame and gap times, render size, board size, tap and load times.
import { $ } from '../ui/dom.ts';
import { P, canvas } from './state.ts';

let on = false, timer = 0;
let frames = 0, cpuSum = 0, cpuMax = 0, gaps = 0, gapSum = 0, gapMax = 0, lastTs = 0, chained = false;
/** What perfNote() times: a tap's handling and opening a level. */
export type PerfNote = 'tap' | 'open';
const notes: Partial<Record<PerfNote, number>> = {}; // name → last duration in ms

export function setPerfOverlay(v: boolean) {
  on = !!v;
  $('perf').classList.toggle('show', on);
  clearInterval(timer); timer = 0;
  if (on) { timer = setInterval(update, 500); update(); }
}

/** loop.ts, once per drawn frame: its rAF timestamp, its JS time in ms, and whether it asked for the next frame. */
export function perfFrame(ts: number, cpuMs: number, more: boolean) {
  if (!on) return;
  frames++; cpuSum += cpuMs; cpuMax = Math.max(cpuMax, cpuMs);
  // Frame rate and gaps count only between frames of one animation, not across idle time.
  if (chained) { const d = ts - lastTs; gaps++; gapSum += d; gapMax = Math.max(gapMax, d); }
  lastTs = ts; chained = more;
}

/** Record how long something took, in ms. */
export function perfNote(name: PerfNote, ms: number) { if (on) notes[name] = ms; }

const ms = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ms';

function update() {
  const g = P.game, lines: string[] = [];
  const fps = gaps ? Math.round(1000 * gaps / gapSum) + ' fps' : '- fps';
  lines.push(frames ? `${fps} · frame ${ms(cpuSum / frames)} (max ${ms(cpuMax)})` : 'idle (nothing moving)');
  if (gaps) lines.push(`longest gap ${ms(gapMax)}`);
  lines.push(`canvas ${canvas.width}×${canvas.height}`);
  if (g) {
    lines.push(`board ${g.w}×${g.h} · ${g.N.toLocaleString()} beads · ${g.colorCount} colors`);
    lines.push(`tray ${g.trayCount.toLocaleString()} / ${g.trayCap === Infinity ? '∞' : g.trayCap} · flights ${P.flights.length}`);
  }
  const n: string[] = [];
  if (notes.tap != null) n.push(`tap ${ms(notes.tap)}`);
  if (notes.open != null) n.push(`open ${ms(notes.open)}`);
  if (n.length) lines.push(n.join(' · '));
  if (performance.memory) lines.push(`JS heap ${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB`);
  $('perf').textContent = lines.join('\n');
  frames = 0; cpuSum = 0; cpuMax = 0; gaps = 0; gapSum = 0; gapMax = 0;
}
