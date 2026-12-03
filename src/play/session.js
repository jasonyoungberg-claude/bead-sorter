// Opening and leaving a level, saving game state ('S_<id>' in storage), and the win panel's buttons.
import { $, toast, showScreen } from '../ui/dom.js';
import { metas, saveMetas, renderLibrary, loadLevel } from '../ui/library.js';
import { showFolder } from '../ui/folders.js';
import { folderOf, nextBoard } from '../core/folders.js';
import { store } from '../platform/storage.js';
import { unlockAudio } from '../platform/audio.js';
import { pack, unpack } from '../core/pack.js';
import { scramble, LAYOUTS } from '../core/level.js';
import { Game, decodeHistory, stateFitsLevel } from '../core/game.js';
import { P, ensureRenderer } from './state.js';
import { layout, fitView } from './view.js';
import { refreshTray } from './tray.js';
import { updateHud } from './hud.js';
import { kick } from './loop.js';
import { perfNote } from './perf.js';
import { applyDevRules } from '../ui/dev.js';

export async function openLevel(meta) {
  unlockAudio();
  const t0 = performance.now();
  try {
    const level = await loadLevel(meta);
    let st;
    try {
      const sb = await store.getBytes('S_' + meta.id);
      if (sb) {
        const S = unpack(sb);
        st = { ...S.json, beads: S.arrays.beads, tray: S.arrays.tray, undo: decodeHistory(S.arrays.undo), redo: decodeHistory(S.arrays.redo) };
      }
    } catch (e) { console.warn('Unreadable game state, shuffling a fresh board', e); st = null; }
    // A broken or mismatched save starts over rather than breaking the board.
    if (st && !stateFitsLevel(level, st)) { console.warn('Saved game does not fit the picture, shuffling a fresh board'); st = null; }
    // A board nobody has touched yet (no moves, not even an undo) gets a fresh shuffle every time it opens.
    if (!st || !st.moves) st = newGame(level);
    startGame(meta, level, st, true);
    perfNote('open', performance.now() - t0);
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 4000);
  }
}

/** A fresh, scrambled game state for `level`, in the default layout (LAYOUTS[0]). */
function newGame(level) {
  const seed = (Math.random() * 2 ** 31) | 0;
  return { ...scramble(level, seed, LAYOUTS[0]), seed, layout: LAYOUTS[0], moves: 0 };
}

/** Show a game state on the play screen; `fit` resets the view to the whole board. */
function startGame(meta, level, st, fit) {
  const renderer = ensureRenderer();
  renderer.setLevel(level, st.beads);
  const game = new Game(level, st);
  applyDevRules(game);
  Object.assign(P, { game, level, meta, sel: null, flights: [], sparkles: [], flash: null, seed: st.seed || 0,
    pending: new Uint32Array(game.n + 1), findCursor: 0, winShown: game.won, vel: null, viewAnim: null });
  P.layout = st.layout || '';
  const n = game.n;
  P.palF = new Float32Array(n * 3 + 3);
  for (let i = 0; i < n * 3; i++) P.palF[i + 3] = level.palette[i] / 255;
  $('levelName').textContent = meta.name;
  $('winPanel').classList.remove('show');
  showScreen('play');
  refreshTray();
  layout();
  if (fit) fitView(false);
  updateHud();
  kick();
}

/** Start the open picture over with a fresh shuffle (the reset button). Keeps the view. */
export function resetLevel() {
  if (!P.game) return;
  startGame(P.meta, P.level, newGame(P.level), false);
  saveNow();
}

export function goMenu() {
  if (P.game) { saveNow(); }
  if (P.meta) showFolder(folderOf(P.meta), { render: false }); // back to the folder the picture is in
  P.game = null;
  cancelAnimationFrame(P.raf); P.raf = 0;
  showScreen('menu');
  renderLibrary();
}

/** Before the win panel shows: offer Next board when the folder has an unfinished one. */
export function prepareWinPanel() {
  const next = P.meta && nextBoard(metas, P.meta);
  $('winNext').style.display = next ? '' : 'none';
  $('winNext').title = next ? `Next: ${next.name}` : '';
}

let saveTimer = 0;
export function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 700); }
export function saveNow() {
  clearTimeout(saveTimer);
  const g = P.game;
  if (!g) return;
  const h = g.serializeHistory();
  const bytes = pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap, moves: g.moves, seed: P.seed, layout: P.layout },
    { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo });
  const m = P.meta;
  m.progress = g.correctTotal / g.N; m.done = g.won; m.started = g.moves > 0; m.played = Date.now();
  store.putBytes('S_' + m.id, bytes).then(saveMetas).catch((e) => toast('Save failed: ' + e.message));
}

export function initSession() {
  $('backBtn').addEventListener('click', goMenu);
  $('winBack').addEventListener('click', goMenu);
  $('winView').addEventListener('click', () => { $('winPanel').classList.remove('show'); fitView(true); });
  $('winRestart').addEventListener('click', async () => {
    const m = P.meta;
    await store.del('S_' + m.id); m.progress = 0; m.done = false; m.started = false; await saveMetas();
    P.game = null; openLevel(m);
  });
  $('winNext').addEventListener('click', () => {
    const next = P.meta && nextBoard(metas, P.meta);
    if (!next) return;
    saveNow();
    openLevel(next);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', saveNow);
}
