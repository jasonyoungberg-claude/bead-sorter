// Developer menu: hidden until the version line in Settings is tapped 5 times, and always there in PR builds. Lasts
// for the session only (sessionStorage). Switches for the developer game rules (infinite tray, wrong-color moves),
// the performance overlay and the test boards in the library, and the pull request builds list.
import { $, toast } from './dom.js';
import { settings } from './settings.js';
import { metas, addLevel, renderLibrary } from './library.js';
import { buildsAvailable, openBuilds } from './builds.js';
import { STORAGE_SUFFIX } from '../platform/build-info.js';
import { TEST_BOARDS } from '../core/test-boards.js';
import { P } from '../play/state.js';
import { layout } from '../play/view.js';
import { updateHud } from '../play/hud.js';
import { kick } from '../play/loop.js';
import { setPerfOverlay } from '../play/perf.js';

const KEY = 'bs-dev'; // sessionStorage: survives reloads and build switches, not a fresh start of the app or tab
const DEFAULTS = { unlocked: false, infiniteTray: false, perf: false, testBoards: false, anyHole: false };
const TAPS = 5; // taps on the version line that unlock the menu
const SWITCHES = { devTray: 'infiniteTray', devPerf: 'perf', devBoards: 'testBoards', devAnyHole: 'anyHole' };
const inPr = !!STORAGE_SUFFIX; // PR builds (web previews and PR builds in the app) are always in developer mode

let dev = { ...DEFAULTS };
function load() {
  try { dev = { ...DEFAULTS, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { dev = { ...DEFAULTS }; }
  if (inPr) dev.unlocked = true;
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify(dev)); } catch {} }

/** Whether developer mode is on (the menu is unlocked, or this is a PR build). */
export const devActive = () => dev.unlocked;

/** Give a game the developer rules (session.js does this for every game it starts). */
export function applyDevRules(game) {
  game.rules.infiniteTray = dev.unlocked && dev.infiniteTray;
  game.rules.anyHole = dev.unlocked && dev.anyHole;
}

/** Whether the library lists the test boards. */
export const showTestBoards = () => dev.unlocked && dev.testBoards;

let adding = null;
/** Add the test boards that aren't in the library yet (meta.test holds the board's key). */
function addTestBoards() {
  if (adding) return adding;
  adding = (async () => {
    const have = new Set(metas.map((m) => m.test).filter(Boolean));
    const missing = TEST_BOARDS.filter((b) => !have.has(b.key));
    if (!missing.length) return;
    toast('Adding test boards…', 10000);
    for (const b of missing) {
      await new Promise((r) => setTimeout(r, 0)); // let the page paint between boards; the big ones take a moment
      await addLevel(b.name, b.make(), { test: b.key });
    }
    renderLibrary();
    toast('Test boards added', 1400);
  })().catch((e) => toast('Test boards failed: ' + e.message, 4000)).finally(() => { adding = null; });
  return adding;
}

function apply() {
  $('devRow').classList.toggle('show', dev.unlocked);
  $('devHide').hidden = inPr;
  $('buildsRow').hidden = !buildsAvailable();
  for (const [id, key] of Object.entries(SWITCHES)) $(id).checked = dev[key];
  setPerfOverlay(dev.unlocked && dev.perf);
  if (P.game) { applyDevRules(P.game); layout(); updateHud(); kick(); }
}

export function isDevOpen() { return $('dev').classList.contains('show'); }
export function closeDev() { $('dev').classList.remove('show'); }

export function initDev() {
  delete settings.dev; // previews of this feature kept it in the settings; it lives in the session now
  load();
  let taps = 0, lastTap = 0;
  $('versionInfo').addEventListener('click', () => {
    if (dev.unlocked) return;
    const t = performance.now();
    taps = t - lastTap < 1500 ? taps + 1 : 1; lastTap = t;
    if (taps >= TAPS) {
      dev.unlocked = true; save(); apply(); renderLibrary();
      toast('Developer mode is on until the app closes', 2000);
    } else if (taps >= TAPS - 2) toast(`${TAPS - taps} more ${TAPS - taps === 1 ? 'tap' : 'taps'} for the developer menu`, 1000);
  });
  $('devBtn').addEventListener('click', () => $('dev').classList.add('show'));
  $('devClose').addEventListener('click', closeDev);
  $('dev').addEventListener('click', (e) => { if (e.target.id === 'dev') closeDev(); });
  $('buildsBtn').addEventListener('click', () => { closeDev(); openBuilds(); });
  for (const [id, key] of Object.entries(SWITCHES)) {
    $(id).addEventListener('change', (e) => {
      dev[key] = e.target.checked; save(); apply();
      if (key === 'testBoards') { renderLibrary(); if (e.target.checked) addTestBoards(); }
    });
  }
  // Hiding turns every switch off too, so a player who found the menu by accident gets the normal game back.
  $('devHide').addEventListener('click', () => {
    dev = { ...DEFAULTS }; save(); apply(); renderLibrary(); closeDev();
  });
  apply();
}
