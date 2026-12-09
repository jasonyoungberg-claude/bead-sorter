// Developer menu → Tap correction: sliders for core/tap-resolve.ts's tuning, a switch that shows how each tap was
// decided (play/tap-target.ts), one that draws where decisions change (play/tap-map.ts) and one that makes every
// distance 10× larger so the effects are easy to see. Kept for the session (sessionStorage 'bs-dev-tap'), like the
// rest of the developer menu; outside developer mode every tap uses TAP_DEFAULTS.
import { $ } from './dom.ts';
import { devActive } from './dev.ts';
import { TAP_DEFAULTS, TAP_NUMBERS, TAP_RANGES, parseTapTuning } from '../core/tap-resolve.ts';
import type { TapNumber, TapTuning } from '../core/tap-resolve.ts';
import { setTapMap } from '../play/tap-map.ts';

const KEY = 'bs-dev-tap';
let tune: TapTuning = { ...TAP_DEFAULTS }, show = false, map = false, x10 = false;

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
  nowhere: ['Nowhere to go', (v) => `×${v.toFixed(2)}`, 'Prior for a group with no free hole and no tray room'],
  loseRatio: ['Keep the selection', (v) => `×${v}`, 'A switch or put-down must beat the best drop or tray by this'],
  mmPerPx: ['Screen scale', (v) => `${v.toFixed(3)} mm/px`, '0.159 is 1/160 inch, Android\'s standard'],
};

/** The tuning taps use now: the developer menu's while developer mode is on, else the defaults. */
export function tapTuning(): Readonly<TapTuning> {
  if (!devActive()) return TAP_DEFAULTS;
  if (!x10) return tune;
  return { ...tune, reachMm: tune.reachMm * 10, aimMarginMm: tune.aimMarginMm * 10, spreadMm: tune.spreadMm * 10 };
}
/** Whether the play screen shows how each tap was decided. */
export function showTapDecisions() { return devActive() && show; }
/** Whether the play screen draws where tap decisions change. */
export function showTapMap() { return devActive() && map; }

function load() {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) || '{}');
    tune = parseTapTuning(raw);
    const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    show = o['show'] === true; map = o['map'] === true; x10 = o['x10'] === true;
  } catch { tune = { ...TAP_DEFAULTS }; show = map = x10 = false; }
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...tune, show, map, x10 })); } catch {}
  setTapMap(showTapMap());
}

/** Back to the defaults (Reset, and Hide menu in ui/dev.ts). */
export function resetTapTuning() { tune = { ...TAP_DEFAULTS }; show = map = x10 = false; save(); sync(); }

/** Bring the controls in line with the values. */
function sync() {
  const box = $('devTap');
  for (const el of box.querySelectorAll<HTMLInputElement>('input[data-k]')) {
    const k = el.dataset['k'];
    if (k === 'enabled') el.checked = tune.enabled;
    else if (k === 'show') el.checked = show;
    else if (k === 'map') el.checked = map;
    else if (k === 'x10') el.checked = x10;
    else {
      const n = TAP_NUMBERS.find((x) => x === k);
      if (!n) continue;
      el.value = String(tune[n]);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = LABELS[n][1](tune[n]);
    }
  }
}

export function initDevTap() {
  load();
  const box = $('devTap');
  const rows = TAP_NUMBERS.map((k) => {
    const [label, , help] = LABELS[k], [min, max, step] = TAP_RANGES[k];
    return `<label class="imp-row dev-tap-row"><span>${label}<small class="small">${help}</small></span>` +
      `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" /><output></output></label>`;
  }).join('');
  const check = (k: string, label: string, help: string) =>
    `<label class="row dev-opt"><span>${label}<small class="small">${help}</small></span><input type="checkbox" data-k="${k}" /></label>`;
  box.innerHTML = check('enabled', 'Correct near misses', 'A tap that just misses goes to the likeliest target') +
    check('show', 'Show tap decisions', 'Marks each tap and lists the scores') +
    check('map', 'Show decision borders', 'Lines where a tap\'s meaning changes; tint: drop, put down, tray') +
    check('x10', 'All distances ×10', 'Reach, aim margin and touch spread, to make the effects easy to see') + rows +
    '<div class="modal-actions"><button class="btn" id="devTapReset">Reset to defaults</button></div>';
  box.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, k = el.dataset['k'];
    if (k === 'enabled') tune.enabled = el.checked;
    else if (k === 'show') show = el.checked;
    else if (k === 'map') map = el.checked;
    else if (k === 'x10') x10 = el.checked;
    else {
      const n = TAP_NUMBERS.find((x) => x === k);
      if (!n) return;
      tune = parseTapTuning({ ...tune, [n]: Number(el.value) });
    }
    save(); sync();
  });
  box.querySelector('#devTapReset')!.addEventListener('click', resetTapTuning);
  sync();
  setTapMap(showTapMap());
}
