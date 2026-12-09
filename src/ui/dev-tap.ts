// Developer menu → Tap correction: sliders for core/tap-resolve.ts's tuning, and a switch that shows how each tap was
// decided (play/tap-target.ts). Kept for the session (sessionStorage 'bs-dev-tap'), like the rest of the developer
// menu; outside developer mode every tap uses TAP_DEFAULTS.
import { $ } from './dom.ts';
import { devActive } from './dev.ts';
import { TAP_DEFAULTS, TAP_NUMBERS, TAP_RANGES, parseTapTuning } from '../core/tap-resolve.ts';
import type { TapNumber, TapTuning } from '../core/tap-resolve.ts';

const KEY = 'bs-dev-tap';
let tune: TapTuning = { ...TAP_DEFAULTS }, show = false;

/** Each number's label, how its value is shown, and a short explanation. */
const LABELS: Readonly<Record<TapNumber, readonly [label: string, fmt: (v: number) => string, help: string]>> = {
  reachMm: ['Reach', (v) => `${v} mm`, 'Options farther than this from the touch are ignored'],
  directZone: ['Direct-hit zone', (v) => `${Math.round(v * 100)}%`, 'A touch in this middle part of a cell always means it'],
  directBigMm: ['Big beads', (v) => `${v} mm`, 'From this bead size, any touch on a cell means it'],
  aimMarginMm: ['Aim margin', (v) => `${v} mm`, 'How far inside a group a player aims for it'],
  spreadMm: ['Touch spread', (v) => `${v} mm`, 'Typical touch error: closeness halves at 1.18 × this'],
  priorDrop: ['Prior: drop', (v) => v.toFixed(2), 'While holding a selection'],
  priorSwitch: ['Prior: switch', (v) => v.toFixed(2), 'Pick up another group instead'],
  priorPutDown: ['Prior: put down', (v) => v.toFixed(2), 'Tap the selection to put it down'],
  priorTray: ['Prior: tray', (v) => v.toFixed(2), 'Send a board selection to the tray'],
  nowhere: ['Nowhere to go', (v) => `×${v.toFixed(2)}`, 'Prior for a group with no free hole and no tray room'],
  loseRatio: ['Keep the selection', (v) => `×${v}`, 'A switch, put-down or tray must beat the best drop by this'],
  mmPerPx: ['Screen scale', (v) => `${v.toFixed(3)} mm/px`, '0.159 is 1/160 inch, Android\'s standard'],
};

/** The tuning taps use now: the developer menu's while developer mode is on, else the defaults. */
export function tapTuning(): Readonly<TapTuning> { return devActive() ? tune : TAP_DEFAULTS; }
/** Whether the play screen shows how each tap was decided. */
export function showTapDecisions() { return devActive() && show; }

function load() {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) || '{}');
    tune = parseTapTuning(raw);
    show = raw !== null && typeof raw === 'object' && (raw as Record<string, unknown>)['show'] === true;
  } catch { tune = { ...TAP_DEFAULTS }; show = false; }
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify({ ...tune, show })); } catch {} }

/** Back to the defaults (Reset, and Hide menu in ui/dev.ts). */
export function resetTapTuning() { tune = { ...TAP_DEFAULTS }; show = false; save(); sync(); }

/** Bring the controls in line with the values. */
function sync() {
  const box = $('devTap');
  for (const el of box.querySelectorAll<HTMLInputElement>('input[data-k]')) {
    const k = el.dataset['k'];
    if (k === 'enabled') el.checked = tune.enabled;
    else if (k === 'show') el.checked = show;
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
    check('show', 'Show tap decisions', 'Marks each tap and lists the scores') + rows +
    '<div class="modal-actions"><button class="btn" id="devTapReset">Reset to defaults</button></div>';
  box.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, k = el.dataset['k'];
    if (k === 'enabled') tune.enabled = el.checked;
    else if (k === 'show') show = el.checked;
    else {
      const n = TAP_NUMBERS.find((x) => x === k);
      if (!n) return;
      tune = parseTapTuning({ ...tune, [n]: Number(el.value) });
    }
    save(); sync();
  });
  box.querySelector('#devTapReset')!.addEventListener('click', resetTapTuning);
  sync();
}
