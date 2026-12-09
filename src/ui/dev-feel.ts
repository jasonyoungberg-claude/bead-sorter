// Developer menu → Game feel: sliders for core/feel-tuning.ts (launch pacing, flights, the selection lift, color
// complete, the win, sound levels and haptic strengths), applied live. Kept for the session (sessionStorage
// 'bs-dev-feel') like the rest of the developer menu; outside developer mode the game uses FEEL_DEFAULTS. Copy values
// puts the changed numbers on the clipboard as JSON, to share a tuning.
import { $, toast } from './dom.ts';
import { devActive, closeDev } from './dev.ts';
import { FEEL_DEFAULTS, FEEL_NUMBERS, FEEL_RANGES, OUTLINE_TIMINGS, changedFeel, isOutlineTiming, parseFeelTuning,
  setFeel } from '../core/feel-tuning.ts';
import type { FeelNumber, FeelTuning } from '../core/feel-tuning.ts';

const KEY = 'bs-dev-feel';
let tune: FeelTuning = { ...FEEL_DEFAULTS };

const ms = (v: number) => `${Math.round(v * 1000)} ms`;
const sec = (v: number) => `${v.toFixed(2)} s`;
const times = (v: number) => `×${v.toFixed(2)}`;
const lvl = (v: number) => v.toFixed(3);

/** Each number's label, how its value is shown, and a short explanation. */
const LABELS: Readonly<Record<FeelNumber, readonly [label: string, fmt: (v: number) => string, help: string]>> = {
  launchStart: ['First gap', ms, 'Time between the first beads of a move'],
  launchSteady: ['Steady gap', ms, 'The pace the first gaps ease toward'],
  launchEase: ['Ease time', sec, 'How quickly the first gap eases to the steady one'],
  launchTurn: ['Speed-up starts', sec, 'When the launch rate starts doubling'],
  launchBlend: ['Speed-up blend', sec, 'How gently the doubling takes over'],
  launchDouble: ['Doubling time', sec, 'The launch rate doubles every this long'],
  flightBase: ['Flight time', ms, 'A short flight\'s duration'],
  flightExtra: ['Long flight extra', ms, 'Added for flights 700 px and longer'],
  flightArc: ['Arc height', (v) => `${v} px`, 'Highest point of a long flight\'s arc'],
  liftTime: ['Rise time', ms, 'A selected bead\'s rise, dip included'],
  liftDip: ['Dip', (v) => `${Math.round(v * 100)}%`, 'Share of the rise spent dipping first'],
  liftHeight: ['Lift height', (v) => `${v.toFixed(2)} cells`, 'How high a selected bead floats'],
  fallTime: ['Fall time', ms, 'A deselected bead dropping back'],
  fallSoft: ['Soft landing', (v) => `${Math.round(v * 100)}%`, 'Drops like an object (0%) or eases into its hole (100%)'],
  ringStep: ['First ring gap', ms, 'Time between the first rings of a selection'],
  ringTurn: ['Ring speed-up starts', sec, 'When the ring rate starts doubling'],
  ringBlend: ['Ring speed-up blend', sec, 'How gently the doubling takes over'],
  ringDouble: ['Ring doubling time', sec, 'The ring rate doubles every this long'],
  outlineFade: ['Outline fade', ms, 'How long the selection outline takes to appear'],
  completePause: ['Pause before ripple', ms, 'Stillness between the last bead and the ripple and chord'],
  unlockDelay: ['Slots open after', ms, 'New tray slots open this long after the chord'],
  rippleCross: ['Ripple time', sec, 'The ripple\'s time across the board'],
  rippleHop: ['Ripple hop', sec, 'How long each bead hops as the ripple passes'],
  winFit: ['Zoom out', sec, 'The board easing out to fit'],
  winWaveAt: ['Wave starts', sec, 'When the jump wave starts, from the win'],
  winCross: ['Wave time', sec, 'The wave\'s time across the board'],
  jumpHang: ['Jump hang', ms, 'Time a bead stays at the top of its jump'],
  winPanelBeat: ['Panel after wave', ms, 'Pause between the wave ending and the panel'],
  winPresentAt: ['Bars fade from', sec, 'When the top bar and tray start fading out'],
  winFade: ['Bars fade time', sec, 'How long they take to fade'],
  volume: ['Volume', times, 'Every sound'],
  landVolume: ['Landing click', lvl, 'Level of a landing click (tray: 75%)'],
  takeoffVolume: ['Takeoff click', lvl, 'Level of a bead leaving'],
  pickVolume: ['Pickup click', lvl, 'Selecting, and the rise\'s first click'],
  melodyVolume: ['Melody', times, 'The landing notes'],
  chordVolume: ['Chord', times, 'The color-complete chord'],
  maxClickRate: ['Click rate cap', (v) => `${v}/s`, 'At most this many landing (and takeoff) clicks a second'],
  noteGap: ['Note spacing', ms, 'At most one melody note per this long'],
  ringClickGap: ['Rise click spacing', ms, 'The rise\'s clicks and ticks are at least this far apart'],
  ringClicks: ['Rise clicks', (v) => String(v), 'At most this many clicks and ticks per rise'],
  hapticStrength: ['Strength', times, 'Every haptic (capped at full strength)'],
  hapticLandBase: ['Landing tick', (v) => v.toFixed(2), 'A landing\'s tick at the start of a color'],
  hapticLandTop: ['Landing tick growth', (v) => `+${v.toFixed(2)}`, 'Added as the color fills'],
  hapticGap: ['Tick spacing', ms, 'At most one routine tick per this long'],
};

/** The screen's sections, in order. The selection lift also has the outline timing choice. */
const SECTIONS: readonly (readonly [title: string, keys: readonly FeelNumber[]])[] = [
  ['Launch pacing', ['launchStart', 'launchSteady', 'launchEase', 'launchTurn', 'launchBlend', 'launchDouble']],
  ['Flights', ['flightBase', 'flightExtra', 'flightArc']],
  ['Selection lift', ['liftTime', 'liftDip', 'liftHeight', 'fallTime', 'fallSoft', 'ringStep', 'ringTurn', 'ringBlend', 'ringDouble',
    'outlineFade']],
  ['Color complete', ['completePause', 'unlockDelay', 'rippleCross', 'rippleHop']],
  ['Win', ['winFit', 'winWaveAt', 'winCross', 'jumpHang', 'winPanelBeat', 'winPresentAt', 'winFade']],
  ['Sound', ['volume', 'landVolume', 'takeoffVolume', 'pickVolume', 'melodyVolume', 'chordVolume', 'maxClickRate',
    'noteGap', 'ringClickGap', 'ringClicks']],
  ['Haptics', ['hapticStrength', 'hapticLandBase', 'hapticLandTop', 'hapticGap']],
];
const CHEVRON = '<svg viewBox="0 0 24 24" data-lucide="chevron-right"><path d="m9 18 6-6-6-6" /></svg>';
const OUTLINE_LABELS = { start: 'At the tap', middle: 'Mid-wave', end: 'After the lift' } as const;

/** Use the menu's tuning while developer mode is on, else the defaults (also called by ui/dev.ts on changes). */
export function applyFeelTuning() { setFeel(devActive() ? tune : FEEL_DEFAULTS); }

function load() {
  try { tune = parseFeelTuning(JSON.parse(sessionStorage.getItem(KEY) || '{}')); } catch { tune = { ...FEEL_DEFAULTS }; }
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify(changedFeel(tune))); } catch {}
  applyFeelTuning();
}

/** Back to the defaults (Reset, and Hide menu in ui/dev.ts). */
export function resetFeelTuning() { tune = { ...FEEL_DEFAULTS }; save(); sync(); }

/** Bring the controls in line with the values. */
function sync() {
  for (const el of $('devFeel').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]')) {
    const k = el.dataset['k'];
    if (k === 'outlineTiming') { el.value = tune.outlineTiming; continue; }
    const n = FEEL_NUMBERS.find((x) => x === k);
    if (!n) continue;
    el.value = String(tune[n]);
    const row = el.parentElement, out = row?.querySelector('output');
    if (out) out.textContent = LABELS[n][1](tune[n]);
    row?.classList.toggle('changed', tune[n] !== FEEL_DEFAULTS[n]);
  }
  $('devFeel').querySelectorAll('details').forEach((d, i) => {
    const [, keys] = SECTIONS[i] ?? ['', []];
    const n = keys.filter((k) => tune[k] !== FEEL_DEFAULTS[k]).length +
      (keys.includes('outlineFade') && tune.outlineTiming !== FEEL_DEFAULTS.outlineTiming ? 1 : 0);
    const out = d.querySelector('summary small');
    if (out) out.textContent = n ? `${n} changed` : '';
  });
}

function openTune() { closeDev(); $('devFeelScreen').classList.add('show'); }
function closeTune() { $('devFeelScreen').classList.remove('show'); $('dev').classList.add('show'); }

async function copyValues() {
  const text = JSON.stringify(changedFeel(tune), null, 1);
  try { await navigator.clipboard.writeText(text); toast(text === '{}' ? 'Nothing changed: copied {}' : 'Copied the changed values', 1600); }
  catch { toast('Couldn\'t copy to the clipboard', 1600); }
}

export function initDevFeel() {
  load();
  const row = (k: FeelNumber) => {
    const [label, , help] = LABELS[k], [min, max, step] = FEEL_RANGES[k];
    return `<label class="imp-row dev-tap-row dev-feel-row"><span>${label}<small class="small">${help}</small></span>` +
      `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" /><output></output></label>`;
  };
  const outline = '<label class="imp-row dev-tap-row"><span>Outline appears<small class="small">On every bead at once' +
    '</small></span><select data-k="outlineTiming">' +
    OUTLINE_TIMINGS.map((o) => `<option value="${o}">${OUTLINE_LABELS[o]}</option>`).join('') + '</select></label>';
  // Each section is a collapsed group; its summary says how many of its values differ from the defaults.
  $('devFeel').innerHTML = SECTIONS.map(([title, keys]) => `<details class="dev-feel-group"><summary>${CHEVRON}${title}` +
    '<small></small></summary>' + keys.map(row).join('') + (title === 'Selection lift' ? outline : '') + '</details>').join('');
  $('devFeel').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement, k = el.dataset['k'];
    if (k === 'outlineTiming') { if (isOutlineTiming(el.value)) tune = { ...tune, outlineTiming: el.value }; }
    else {
      const n = FEEL_NUMBERS.find((x) => x === k);
      if (!n) return;
      tune = parseFeelTuning({ ...tune, [n]: Number(el.value) });
    }
    save(); sync();
  });
  $('devFeelBtn').addEventListener('click', openTune);
  $('devFeelBack').addEventListener('click', closeTune);
  $('devFeelScreen').addEventListener('click', (e) => { if ((e.target as Element).id === 'devFeelScreen') closeTune(); });
  $('devFeelReset').addEventListener('click', resetFeelTuning);
  $('devFeelCopy').addEventListener('click', () => { void copyValues(); });
  sync();
  applyFeelTuning();
}
