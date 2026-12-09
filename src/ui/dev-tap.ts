// Developer menu → Tap correction: the Show tap decisions switch (each tap's scores, play/tap-target.ts, and the
// borders where a tap's meaning changes, play/tap-map.ts, for taps or long presses), Correct mouse clicks (normally
// touch only) and a screen of sliders for core/tap-resolve.ts's tuning. Kept for the session (sessionStorage
// 'bs-dev-tap'), like the rest of the developer menu; outside developer mode every tap uses TAP_DEFAULTS.
import { $ } from './dom.ts';
import { devActive, closeDev } from './dev.ts';
import { TAP_DEFAULTS, TAP_NUMBERS, TAP_RANGES, parseTapTuning } from '../core/tap-resolve.ts';
import type { TapNumber, TapTuning } from '../core/tap-resolve.ts';
import { setTapMap, setTapMapLong } from '../play/tap-map.ts';
import { refreshTapPreview } from './dev-tap-preview.ts';

const KEY = 'bs-dev-tap';
let tune: TapTuning = { ...TAP_DEFAULTS }, show = false, mouse = false, long = false;

/** Each number's label, how its value is shown, and a short explanation. */
const LABELS: Readonly<Record<TapNumber, readonly [label: string, fmt: (v: number) => string, help: string]>> = {
  reachMm: ['Reach', (v) => `${v} mm`, 'Options farther than this from the touch are ignored'],
  aimMarginMm: ['Aim margin', (v) => `${v} mm`, 'How far inside a group a player aims for it'],
  shortfall: ['Edge penalty', (v) => `×${v.toFixed(1)}`, 'How much farther a bead shallower than the margin counts'],
  minBeadMm: ['Zoom-out cap', (v) => (v ? `${v} mm` : 'off'), 'Smaller beads are scored as if this big'],
  spreadMm: ['Touch spread', (v) => `${v} mm`, 'Typical touch error: closeness halves at 1.18 × this'],
  priorDrop: ['Prior: drop', (v) => v.toFixed(2), 'While holding a selection'],
  priorSwitch: ['Prior: switch', (v) => v.toFixed(2), 'Pick up another group instead'],
  priorPutDown: ['Prior: put down', (v) => v.toFixed(2), 'Tap the selection to put it down'],
  priorTray: ['Prior: tray', (v) => v.toFixed(2), 'Send a board selection to the tray'],
  priorAdd: ['Prior: add', (v) => v.toFixed(2), 'Long press on a bead of the selection\'s color adds it'],
  priorRemove: ['Prior: remove', (v) => v.toFixed(2), 'Long press on a selected bead puts just it down'],
  nowhere: ['Nowhere to go', (v) => `×${v.toFixed(2)}`, 'Prior for a group with no free hole and no tray room'],
  loseRatio: ['Keep the selection', (v) => `×${v}`, 'A switch or put-down must beat the best drop or tray by this'],
  mmPerPx: ['Screen scale', (v) => `${v.toFixed(3)} mm/px`, '0.159 is 1/160 inch, Android\'s standard'],
};

/** The tuning taps use now: the developer menu's while developer mode is on, else the defaults. */
export function tapTuning(): Readonly<TapTuning> { return devActive() ? tune : TAP_DEFAULTS; }
/** Whether the play screen shows how each tap was decided and draws where tap decisions change. */
export function showTapDecisions() { return devActive() && show; }
/** Whether mouse clicks get tap correction too (normally only touch), for trying it on a computer. */
export function correctMouseClicks() { return devActive() && mouse; }

function load() {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) || '{}');
    tune = parseTapTuning(raw);
    const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    show = o['show'] === true; mouse = o['mouse'] === true; long = o['long'] === true;
  } catch { tune = { ...TAP_DEFAULTS }; show = mouse = long = false; }
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...tune, show, mouse, long })); } catch {}
  setTapMapLong(long);
  setTapMap(showTapDecisions());
  refreshTapPreview();
}

/** Back to the defaults (Reset, and Hide menu in ui/dev.ts). */
export function resetTapTuning() { tune = { ...TAP_DEFAULTS }; show = mouse = long = false; save(); sync(); }

/** Bring the controls in line with the values. */
function sync() {
  $('devTapShow').checked = show;
  $('devTapMouse').checked = mouse;
  $('devTapLong').checked = long;
  for (const el of $('devTap').querySelectorAll<HTMLInputElement>('input[data-k]')) {
    const k = el.dataset['k'];
    if (k === 'enabled') { el.checked = tune.enabled; continue; }
    const n = TAP_NUMBERS.find((x) => x === k);
    if (!n) continue;
    el.value = String(tune[n]);
    const out = el.parentElement?.querySelector('output');
    if (out) out.textContent = LABELS[n][1](tune[n]);
  }
}

function openTune() { closeDev(); $('devTapScreen').classList.add('show'); refreshTapPreview(); }
function closeTune() { $('devTapScreen').classList.remove('show'); $('dev').classList.add('show'); }

export function initDevTap() {
  load();
  const box = $('devTap');
  const rows = TAP_NUMBERS.map((k) => {
    const [label, , help] = LABELS[k], [min, max, step] = TAP_RANGES[k];
    return `<label class="imp-row dev-tap-row"><span>${label}<small class="small">${help}</small></span>` +
      `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" /><output></output></label>`;
  }).join('');
  box.innerHTML = '<label class="row dev-opt"><span>Correct near misses<small class="small">A tap that just misses ' +
    'goes to the likeliest target</small></span><input type="checkbox" data-k="enabled" /></label>' + rows;
  box.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, k = el.dataset['k'];
    if (k === 'enabled') tune.enabled = el.checked;
    else {
      const n = TAP_NUMBERS.find((x) => x === k);
      if (!n) return;
      tune = parseTapTuning({ ...tune, [n]: Number(el.value) });
    }
    save(); sync();
  });
  $('devTapShow').addEventListener('change', (e) => { show = (e.target as HTMLInputElement).checked; save(); });
  $('devTapMouse').addEventListener('change', (e) => { mouse = (e.target as HTMLInputElement).checked; save(); });
  $('devTapLong').addEventListener('change', (e) => { long = (e.target as HTMLInputElement).checked; save(); });
  $('devTapBtn').addEventListener('click', openTune);
  $('devTapBack').addEventListener('click', closeTune);
  $('devTapScreen').addEventListener('click', (e) => { if ((e.target as Element).id === 'devTapScreen') closeTune(); });
  $('devTapReset').addEventListener('click', resetTapTuning);
  sync();
  setTapMapLong(long);
  setTapMap(showTapDecisions());
}
