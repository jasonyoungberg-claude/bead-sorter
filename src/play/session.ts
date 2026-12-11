// Opening and leaving a level, saving game state ('S_<id>' in storage), and the win panel's buttons.
import { $, toast, showScreen } from '../ui/dom.ts';
import { metas, saveMetas, renderLibrary, loadLevel } from '../ui/library.ts';
import { showFolder } from '../ui/folders.ts';
import { folderOf, nextBoard, DEBUG } from '../core/folders.ts';
import { boardSort, boardSortReverse } from '../ui/board-sort.ts';
import { confirmTier as ask, tierFor } from '../ui/confirm.ts';
import { offerUndo, placeUndo } from '../ui/undo.ts';
import { store } from '../platform/storage.ts';
import { unlockAudio } from '../platform/audio.ts';
import { pack } from '../core/pack.ts';
import { parseGameState, loadErrorMessage } from '../core/parse.ts';
import { scramble, LEVEL_SEED, LAYOUTS, applyTrayPlan } from '../core/level.ts';
import { Game } from '../core/game.ts';
import { P, ensureRenderer } from './state.ts';
import { layout, fitView } from './view.ts';
import { refreshTray } from './tray.ts';
import { updateHud } from './hud.ts';
import { kick } from './loop.ts';
import { perfNote } from './perf.ts';
import { applyDevRules, devLayout } from '../ui/dev.ts';
import { asCell } from '../core/brand.ts';
import type { GameState, Level, Meta, TrayLock } from '../core/types.ts';
import { openBalance, closeBalance, saveBalance, logReset } from './balance-log.ts';
import { askFeedback } from '../ui/balance.ts';

export async function openLevel(meta: Meta) {
  unlockAudio();
  const t0 = performance.now();
  try {
    const level = await loadLevel(meta);
    let st: GameState | null = null;
    let sb: Uint8Array | null = null;
    try { sb = await store.getBytes('S_' + meta.id); } catch (e) { console.warn('Unreadable game state, shuffling a fresh board', e); }
    if (sb) {
      // A broken or mismatched save starts over rather than breaking the board.
      const parsed = parseGameState(sb, level, meta.balance);
      if (parsed.ok) st = parsed.value;
      else console.warn(`Saved game: ${loadErrorMessage(parsed.error)}; shuffling a fresh board`);
    }
    // A board nobody has touched yet (no moves, not even an undo) is laid out again every time it opens, from the
    // fixed seed in the current layout, so older random shuffles and developer reshuffles don't stick.
    // A balancing test game keeps its own seed and locked tray, so it is never laid out again.
    if (!st || (!st.moves && !meta.balance)) st = newGame(level, meta.balance?.seed, meta.balance);
    await openBalance(meta, st.moves || 0);
    startGame(meta, level, st, true);
    perfNote('open', performance.now() - t0);
  } catch (e) {
    console.error(e);
    toast((e as Error).message || String(e), 4000);
  }
}

/** A fresh, scrambled game state for `level`: the fixed seed unless given one, in the developer menu's layout. A
 * balancing test game (`lock`) gets the default layout and its locked tray. */
function newGame(level: Level, seed: number = LEVEL_SEED, lock?: TrayLock): GameState {
  const layout = lock ? LAYOUTS[0] : devLayout();
  const st = scramble(level, seed, layout);
  return { ...(lock ? applyTrayPlan(level, st, lock) : st), seed, layout, moves: 0 };
}

/** Show a game state on the play screen; `fit` resets the view to the whole board. */
function startGame(meta: Meta, level: Level, st: GameState, fit: boolean) {
  const renderer = ensureRenderer();
  renderer.setLevel(level, st.beads);
  const game = new Game(level, st);
  applyDevRules(game, !!meta.balance);
  if (P.winPanelTimer) { clearTimeout(P.winPanelTimer); P.winPanelTimer = 0; }
  P.winT = null; P.winPanelAt = null;
  $('play').classList.remove('presenting');
  Object.assign(P, { game, level, meta, sel: null, flights: [], sparkles: [], flash: null, seed: st.seed || 0,
    pending: new Uint32Array(game.n + 1), findCursor: asCell(0), winShown: game.won, vel: null, viewAnim: null });
  P.layout = st.layout || '';
  const n = game.n;
  P.palF = new Float32Array(n * 3 + 3);
  for (let i = 0; i < n * 3; i++) P.palF[i + 3] = level.palette[i]! / 255;
  $('levelName').textContent = meta.name;
  $('winPanel').classList.remove('show');
  showScreen('play');
  refreshTray();
  layout();
  if (fit) fitView(false);
  updateHud();
  kick();
  placeUndo();
}

/** Start the open picture over from its fixed starting layout, or from `seed`. Keeps the view unless `fit`. */
export function resetLevel(fit = false, seed = LEVEL_SEED) {
  if (!P.game) return;
  const lock = P.meta.balance; // a balancing test game starts over from its own seed and tray
  if (lock) logReset();
  startGame(P.meta, P.level, newGame(P.level, lock ? lock.seed : seed, lock), fit);
  saveNow();
}

/** Developer mode: lay the open, untouched picture out again from a random seed (the play menu's Reshuffle). */
export function reshuffleLevel() {
  if (!P.game || P.game.moves || P.meta.balance) return;
  resetLevel(false, (Math.random() * 2 ** 31) | 0);
}

/**
 * Reset progress on the open picture (the play menu, Play again after a win): asks first once a move was made
 * (inline for Debug boards and in PR builds, else a popover by `anchor || btn`), then offers Undo, which brings the
 * game back as it was. Resolves false if cancelled.
 */
/** How askResetLevel asks on the open picture: inline (1) for Debug boards and in PR builds, else a popover (2). */
export const resetTier = () => tierFor({ light: !!(P.meta && P.meta.builtin && P.meta.folder === DEBUG) });

export async function askResetLevel(btn: HTMLElement, { fit = false, anchor }: { fit?: boolean; anchor?: Element } = {}) {
  const g = P.game, m = P.meta;
  if (!g) return false;
  if (!g.moves) { resetLevel(fit); return true; } // nothing to lose yet
  if (!await ask(resetTier(), btn, { anchor, ok: 'Reset progress',
    text: `Reset progress on “${m.name}”? It goes back to a fresh shuffle.` })) return false;
  if (P.game !== g) return false;
  const snap = { id: m.id, bytes: stateBytes(), fields: { progress: m.progress, done: m.done, started: m.started, played: m.played } };
  resetLevel(fit);
  offerUndo('Progress reset', async () => {
    await store.putBytes('S_' + snap.id, snap.bytes);
    const meta = metas.find((x) => x.id === snap.id);
    if (!meta) return;
    Object.assign(meta, snap.fields);
    await saveMetas();
    if (P.game && P.meta && P.meta.id === snap.id) { P.game = null!; await openLevel(meta); } else renderLibrary();
  });
  return true;
}

export function goMenu() {
  if (P.game) { saveNow(); }
  closeBalance();
  if (P.meta) showFolder(folderOf(P.meta), { render: false }); // back to the folder the picture is in
  P.game = null!;
  cancelAnimationFrame(P.raf); P.raf = 0;
  showScreen('menu');
  renderLibrary();
  placeUndo();
}

/** Before the win panel shows: offer Next board when the folder has an unfinished one. */
export function prepareWinPanel() {
  const next = P.meta && nextBoard(metas, P.meta, boardSort(), boardSortReverse());
  $('winNext').style.display = next ? '' : 'none';
  $('winNext').title = next ? `Next: ${next.name}` : '';
  $('winFeedback').hidden = !P.meta?.balance;
  if (P.meta?.balance) askFeedback(true); // a finished test game asks for its score (once)
}

let saveTimer = 0;
export function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 700); }
/** The open game as stored in 'S_<id>'. */
function stateBytes() {
  const g = P.game, h = g.serializeHistory();
  return pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap, moves: g.moves, seed: P.seed, layout: P.layout },
    { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo });
}
export function saveNow() {
  clearTimeout(saveTimer);
  const g = P.game;
  if (!g) return;
  const bytes = stateBytes();
  const m = P.meta;
  m.progress = g.correctTotal / g.N; m.done = g.won; m.started = g.moves > 0; m.played = Date.now();
  store.putBytes('S_' + m.id, bytes).then(saveMetas).catch((e: Error) => toast('Save failed: ' + e.message));
  saveBalance();
}

export function initSession() {
  $('backBtn').addEventListener('click', goMenu);
  $('winBack').addEventListener('click', goMenu);
  $('winView').addEventListener('click', () => { $('winPanel').classList.remove('show'); fitView(true); });
  $('winRestart').addEventListener('click', (e) => askResetLevel(e.currentTarget as HTMLElement, { fit: true }));
  $('winNext').addEventListener('click', () => {
    const next = P.meta && nextBoard(metas, P.meta, boardSort(), boardSortReverse());
    if (!next) return;
    saveNow();
    closeBalance();
    openLevel(next);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', saveNow);
}
