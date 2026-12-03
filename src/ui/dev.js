// Developer menu: hidden until the version line in Settings is tapped 5 times. Switches for the developer game rules
// (infinite tray, wrong-color moves), the performance overlay and the test boards in the library.
import { $, toast } from './dom.js';
import { settings, saveSettings } from './settings.js';
import { metas, addLevel, renderLibrary } from './library.js';
import { TEST_BOARDS } from '../core/test-boards.js';
import { P } from '../play/state.js';
import { layout } from '../play/view.js';
import { updateHud } from '../play/hud.js';
import { kick } from '../play/loop.js';
import { setPerfOverlay } from '../play/perf.js';

const DEFAULTS = { unlocked: false, infiniteTray: false, perf: false, testBoards: false, anyHole: false };
const TAPS = 5; // taps on the version line that unlock the menu
const SWITCHES = { devTray: 'infiniteTray', devPerf: 'perf', devBoards: 'testBoards', devAnyHole: 'anyHole' };

/** Give a game the developer rules (session.js does this for every game it starts). */
export function applyDevRules(game) {
  game.rules.infiniteTray = settings.dev.infiniteTray;
  game.rules.anyHole = settings.dev.anyHole;
}

/** Whether the library lists the test boards. */
export function showTestBoards() { return settings.dev.testBoards; }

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
  const d = settings.dev;
  $('devRow').classList.toggle('show', d.unlocked);
  for (const [id, key] of Object.entries(SWITCHES)) $(id).checked = d[key];
  setPerfOverlay(d.perf);
  if (P.game) { applyDevRules(P.game); layout(); updateHud(); kick(); }
}

export function isDevOpen() { return $('dev').classList.contains('show'); }
export function closeDev() { $('dev').classList.remove('show'); }

export function initDev() {
  settings.dev = { ...DEFAULTS, ...(settings.dev && typeof settings.dev === 'object' ? settings.dev : {}) };
  let taps = 0, lastTap = 0;
  $('versionInfo').addEventListener('click', () => {
    if (settings.dev.unlocked) return;
    const t = performance.now();
    taps = t - lastTap < 1500 ? taps + 1 : 1; lastTap = t;
    if (taps >= TAPS) {
      settings.dev.unlocked = true; saveSettings(); apply();
      toast('Developer menu unlocked', 1600);
    } else if (taps >= TAPS - 2) toast(`${TAPS - taps} more ${TAPS - taps === 1 ? 'tap' : 'taps'} for the developer menu`, 1000);
  });
  $('devBtn').addEventListener('click', () => $('dev').classList.add('show'));
  $('devClose').addEventListener('click', closeDev);
  $('dev').addEventListener('click', (e) => { if (e.target.id === 'dev') closeDev(); });
  for (const [id, key] of Object.entries(SWITCHES)) {
    $(id).addEventListener('change', (e) => {
      settings.dev[key] = e.target.checked; saveSettings(); apply();
      if (key === 'testBoards') { renderLibrary(); if (e.target.checked) addTestBoards(); }
    });
  }
  // Hiding turns every switch off too, so a player who found the menu by accident gets the normal game back.
  $('devHide').addEventListener('click', () => {
    settings.dev = { ...DEFAULTS }; saveSettings(); apply(); renderLibrary(); closeDev();
  });
  apply();
}
