// Developer menu → Tray size: sliders for the tray formula in core/tray-tuning.ts (start = coef × beads^exp rounded,
// step = a share of the start), with a preview table, applied live to new games, loaded saves and the open board.
// Kept for the session (sessionStorage 'bs-dev-tray'); outside developer mode the game uses TRAY_DEFAULTS.
import { $, toast } from './dom.ts';
import { devActive, closeDev } from './dev.ts';
import { P } from '../play/state.ts';
import { layout } from '../play/view.ts';
import { updateHud } from '../play/hud.ts';
import { kick } from '../play/loop.ts';
import { scheduleSave } from '../play/session.ts';
import { applyTrayPlan, trayPlan } from '../core/level.ts';
import { TRAY_DEFAULTS, TRAY_NUMBERS, TRAY_RANGES, changedTray, parseTrayTuning, setTrayTuning, trayTuning }
  from '../core/tray-tuning.ts';
import type { TrayNumber, TrayTuning } from '../core/tray-tuning.ts';

const KEY = 'bs-dev-tray';
let tune: TrayTuning = { ...TRAY_DEFAULTS };

const slots = (v: number) => `${v} ${v === 1 ? 'slot' : 'slots'}`;
/** Each number's label, how its value is shown, and a short explanation. */
const LABELS: Readonly<Record<TrayNumber, readonly [label: string, fmt: (v: number) => string, help: string]>> = {
  coef: ['Start ×', (v) => v.toFixed(2), 'The start is this × beads^exponent'],
  exp: ['Exponent', (v) => v.toFixed(2), 'How fast the start grows with the bead count (0.5: square root, 1: in step)'],
  round: ['Round to', (v) => `× ${v}`, 'The start is rounded to a multiple of this'],
  minStart: ['Smallest start', slots, 'No board starts with fewer slots'],
  stepShare: ['Step', (v) => `${Math.round(v * 100)}%`, 'Slots each finished color adds, as a share of the start'],
  minStep: ['Smallest step', slots, 'Each finished color adds at least this many'],
};
const SIZES = [100, 250, 500, 1000, 2500, 10000, 44000, 1 << 22] as const;

/** Put the open board on the tuning in use: its tray, step and its history's unlocks (as a loaded save gets them). */
function retuneOpenGame() {
  const g = P.game;
  if (!g || P.meta.balance) return; // a balancing test game keeps its locked tray
  const st = applyTrayPlan(P.level, { beads: g.beads, tray: g.tray, capacity: g.capacity, step: g.step, maxCap: g.maxCap,
    undo: g.undoStack, redo: g.redoStack });
  if (st.capacity === g.capacity && st.step === g.step && st.maxCap === g.maxCap) return;
  g.capacity = st.capacity; g.step = st.step; g.maxCap = st.maxCap;
  layout(); updateHud(); kick(); scheduleSave();
}

/** Use the menu's tuning while developer mode is on, else the defaults (also called by ui/dev.ts on changes). */
export function applyTrayTuning() { setTrayTuning(devActive() ? tune : TRAY_DEFAULTS); retuneOpenGame(); }

function load() {
  try { tune = parseTrayTuning(JSON.parse(sessionStorage.getItem(KEY) || '{}')); } catch { tune = { ...TRAY_DEFAULTS }; }
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify(changedTray(tune))); } catch {}
  applyTrayTuning();
}

/** Back to the defaults (Reset, and Hide menu in ui/dev.ts). */
export function resetTrayTuning() { tune = { ...TRAY_DEFAULTS }; save(); sync(); }

/** The preview: start and step for a few board sizes (and the open board), next to the defaults'. */
function preview() {
  const row = (name: string, N: number, C: number) => {
    const now = trayPlan(N, C, trayTuning()), was = trayPlan(N, C, TRAY_DEFAULTS);
    return `<tr><th>${name}</th><td>${now.base} + ${now.step}</td><td>${was.base} + ${was.step}</td></tr>`;
  };
  const g = P.game;
  $('devTraySizePreview').innerHTML = '<table><caption>Start + slots per color</caption><thead><tr><th>Beads</th>' +
    '<th>Now</th><th>Defaults</th></tr></thead><tbody>' +
    (g ? row(`This board (${g.N.toLocaleString()})`, g.N, g.colorCount) : '') +
    SIZES.map((N) => row(N.toLocaleString(), N, 1)).join('') + '</tbody></table>';
}

/** Bring the controls and the preview in line with the values. */
function sync() {
  for (const el of $('devTraySize').querySelectorAll<HTMLInputElement>('[data-k]')) {
    const k = TRAY_NUMBERS.find((x) => x === el.dataset['k']);
    if (!k) continue;
    el.value = String(tune[k]);
    const row = el.parentElement, out = row?.querySelector('output');
    if (out) out.textContent = LABELS[k][1](tune[k]);
    row?.classList.toggle('changed', tune[k] !== TRAY_DEFAULTS[k]);
  }
  preview();
}

function openTune() { closeDev(); sync(); $('devTraySizeScreen').classList.add('show'); }
function closeTune() { $('devTraySizeScreen').classList.remove('show'); $('dev').classList.add('show'); }

async function copyValues() {
  const text = JSON.stringify(changedTray(tune), null, 1);
  try { await navigator.clipboard.writeText(text); toast(text === '{}' ? 'Nothing changed: copied {}' : 'Copied the changed values', 1600); }
  catch { toast('Couldn\'t copy to the clipboard', 1600); }
}

export function initDevTray() {
  load();
  $('devTraySize').innerHTML = TRAY_NUMBERS.map((k) => {
    const [label, , help] = LABELS[k], [min, max, step] = TRAY_RANGES[k];
    return `<label class="imp-row dev-tap-row dev-feel-row"><span>${label}<small class="small">${help}</small></span>` +
      `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" /><output></output></label>`;
  }).join('');
  $('devTraySize').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement, k = TRAY_NUMBERS.find((x) => x === el.dataset['k']);
    if (!k) return;
    tune = parseTrayTuning({ ...tune, [k]: Number(el.value) });
    save(); sync();
  });
  $('devTraySizeBtn').addEventListener('click', openTune);
  $('devTraySizeBack').addEventListener('click', closeTune);
  $('devTraySizeScreen').addEventListener('click', (e) => { if ((e.target as Element).id === 'devTraySizeScreen') closeTune(); });
  $('devTraySizeReset').addEventListener('click', resetTrayTuning);
  $('devTraySizeCopy').addEventListener('click', () => { void copyValues(); });
  sync();
  applyTrayTuning();
}
