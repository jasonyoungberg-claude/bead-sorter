// Developer menu: hidden until the version line in Settings is tapped 5 times, and always there in PR builds. Lasts
// for the session only (sessionStorage). Switches for the developer game rules (infinite tray, wrong-color moves),
// the starting bead layout (players always get the default layout and the fixed seed), the performance overlay, tap correction tuning (ui/dev-tap.ts), game feel tuning (ui/dev-feel.ts), tray size tuning (ui/dev-tray.ts) and the pull
// request builds list. The Debug folder
// of test boards shows whenever it's on.
import { $, toast } from './dom.ts';
import { syncDebugBoards } from './library.ts';
import { buildsAvailable, openBuilds } from './builds.ts';
import { STORAGE_SUFFIX } from '../platform/build-info.ts';
import { P } from '../play/state.ts';
import { layout } from '../play/view.ts';
import { updateHud } from '../play/hud.ts';
import { kick } from '../play/loop.ts';
import { setPerfOverlay } from '../play/perf.ts';
import { resetTapTuning } from './dev-tap.ts';
import { applyFeelTuning, resetFeelTuning } from './dev-feel.ts';
import { applyTrayTuning, resetTrayTuning } from './dev-tray.ts';
import { LAYOUTS, isLayout } from '../core/level.ts';
import type { Layout } from '../core/level.ts';
import type { Game } from '../core/game.ts';

const KEY = 'bs-dev'; // sessionStorage: survives reloads and build switches, not a fresh start of the app or tab
const DEFAULTS: { unlocked: boolean; infiniteTray: boolean; perf: boolean; anyHole: boolean; layout: Layout } =
  { unlocked: false, infiniteTray: false, perf: false, anyHole: false, layout: LAYOUTS[0] };
const TAPS = 5; // taps on the version line that unlock the menu
const SWITCHES = { devTray: 'infiniteTray', devPerf: 'perf', devAnyHole: 'anyHole' } as const;
const inPr = !!STORAGE_SUFFIX; // PR builds (web previews and PR builds in the app) are always in developer mode

let dev = { ...DEFAULTS };
function load() {
  try { dev = { ...DEFAULTS, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { dev = { ...DEFAULTS }; }
  if (!isLayout(dev.layout)) dev.layout = DEFAULTS.layout;
  if (inPr) dev.unlocked = true;
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify(dev)); } catch {} }

/** Whether developer mode is on (the menu is unlocked, or this is a PR build). */
export const devActive = () => dev.unlocked;

/** Give a game the developer rules (session.ts does this for every game it starts). A balancing test game
 * (`locked`) never gets them, so its data comes from the real rules. */
export function applyDevRules(game: Game, locked = !!P.meta?.balance) {
  game.rules.infiniteTray = dev.unlocked && dev.infiniteTray && !locked;
  game.rules.anyHole = dev.unlocked && dev.anyHole && !locked;
}

/** Starting layout for new games, resets and Reshuffle: the developer menu's pick, else the default. */
export const devLayout = (): Layout => (dev.unlocked ? dev.layout : DEFAULTS.layout);

/** Whether the library lists the test boards (the Debug folder): whenever developer mode is on. */
export const showTestBoards = () => dev.unlocked;

function apply() {
  $('devRow').classList.toggle('show', dev.unlocked);
  $('devHide').hidden = inPr;
  $('buildsRow').hidden = !buildsAvailable();
  for (const [id, key] of Object.entries(SWITCHES) as [keyof typeof SWITCHES, (typeof SWITCHES)[keyof typeof SWITCHES]][]) $(id).checked = dev[key];
  $('devLayout').value = dev.layout;
  setPerfOverlay(dev.unlocked && dev.perf);
  applyFeelTuning();
  applyTrayTuning();
  if (P.game) { applyDevRules(P.game); layout(); updateHud(); kick(); }
}

export function isDevOpen() { return $('dev').classList.contains('show'); }
export function closeDev() { $('dev').classList.remove('show'); }

export function initDev() {
  load();
  let taps = 0, lastTap = 0;
  $('versionInfo').addEventListener('click', () => {
    if (dev.unlocked) return;
    const t = performance.now();
    taps = t - lastTap < 1500 ? taps + 1 : 1; lastTap = t;
    if (taps >= TAPS) {
      dev.unlocked = true; save(); apply(); syncDebugBoards();
      toast('Developer mode is on until the app closes', 2000);
    } else if (taps >= TAPS - 2) toast(`${TAPS - taps} more ${TAPS - taps === 1 ? 'tap' : 'taps'} for the developer menu`, 1000);
  });
  $('devBtn').addEventListener('click', () => $('dev').classList.add('show'));
  $('devClose').addEventListener('click', closeDev);
  $('dev').addEventListener('click', (e) => { if ((e.target as Element).id === 'dev') closeDev(); });
  $('buildsBtn').addEventListener('click', () => { closeDev(); openBuilds(); });
  for (const [id, key] of Object.entries(SWITCHES) as [keyof typeof SWITCHES, (typeof SWITCHES)[keyof typeof SWITCHES]][]) {
    $(id).addEventListener('change', (e) => {
      dev[key] = (e.target as HTMLInputElement).checked; save(); apply();
    });
  }
  $('devLayout').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (isLayout(v)) { dev.layout = v; save(); }
  });
  // Hiding turns every switch off too, so a player who found the menu by accident gets the normal game back.
  $('devHide').addEventListener('click', () => {
    dev = { ...DEFAULTS }; save(); resetTapTuning(); resetFeelTuning(); resetTrayTuning(); apply(); syncDebugBoards(); closeDev();
  });
  apply();
}
