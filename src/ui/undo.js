// The Undo button after a destructive action: bottom left, above the tray on the play screen, for a few seconds.
// offerUndo() takes a restore function; withUndoAfterReload() survives the reload that whole-save actions (delete
// everything, import, copy from main) end with, by keeping a copy of every save under '_undo' until it expires.
import { $, toast } from './dom.js';
import { store } from '../platform/storage.js';
import { reloadApp } from '../platform/builds.js';
import { STORAGE_SUFFIX } from '../platform/build-info.js';
import { P } from '../play/state.js';

const SHOW_MS = 8000; // how long the button stays
const KEY = '_undo'; // storage: {label, at, dump, settings} from withUndoAfterReload
const SETTINGS = 'bs-settings' + STORAGE_SUFFIX;

let current = null; // {restore, timer}

function hide() {
  if (!current) return;
  clearTimeout(current.timer);
  current = null;
  $('undoBar').classList.remove('show');
}

/** Keep the bar bottom left, just above the tray while a game is open. */
export function placeUndo() {
  const bar = $('undoBar');
  bar.style.bottom = P.game && P.tray && $('play').classList.contains('active')
    ? Math.max(12, innerHeight - P.tray.y + 10) + 'px' : '';
}

/** Show "label · Undo"; tapping Undo runs `restore` (it may be async). A newer action replaces the offer. */
export function offerUndo(label, restore, { onExpire = null } = {}) {
  hide();
  $('undoText').textContent = label;
  placeUndo();
  $('undoBar').classList.add('show');
  current = { restore, timer: setTimeout(() => { hide(); if (onExpire) onExpire(); }, SHOW_MS) };
}

async function undoNow() {
  if (!current) return;
  const { restore } = current;
  hide();
  try { await restore(); } catch (e) { toast('Could not undo: ' + (e.message || e), 4000); }
}

/**
 * For actions that replace every save and then reload: copy every save (and this build's settings) first, run
 * `action` (which reloads), and keep the copy so the reloaded page can offer Undo.
 */
export async function withUndoAfterReload(label, action) {
  const dump = await store.dumpAll();
  let saved = null;
  try { saved = localStorage.getItem(SETTINGS); } catch {}
  const keep = async () => { await store.putJSON(KEY, { label, at: Date.now(), dump, settings: saved }); };
  await action(keep);
}

/** At boot: offer Undo for a whole-save action that just reloaded the page, and drop the copy once it expires. */
export async function initUndo() {
  $('undoLast').addEventListener('click', undoNow);
  addEventListener('resize', placeUndo);
  let u = null;
  try { u = await store.getJSON(KEY); } catch {}
  if (!u) return;
  const forget = () => store.del(KEY).catch(() => {});
  if (!u.dump || Date.now() - (u.at || 0) > 60000) { forget(); return; }
  offerUndo(u.label, async () => {
    await store.clear();
    await store.restoreAll(u.dump);
    try { if (u.settings === null) localStorage.removeItem(SETTINGS); else localStorage.setItem(SETTINGS, u.settings); } catch {}
    reloadApp();
  }, { onExpire: forget });
}
