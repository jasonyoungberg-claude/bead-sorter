// Save management (Settings → Saves): export and import (base64 text or a gzipped binary file of the same data),
// reset all progress, delete everything; in a PR build, copy the real saves in; in developer mode, delete all PR saves.
// The real game's saves ask in a confirmation popup (tier 3); PR save data asks inline (tier 1, ui/confirm.ts). Every
// action except deleting all PR saves offers Undo afterwards (ui/undo.ts). Settings also opens over the play screen,
// so each action first saves and closes the open game.
import { $, toast } from './dom.ts';
import { settings, closeSettings, forgetSettings, replaceSettings } from './settings.ts';
import { savedMetas, resetAllProgress, anyProgress } from './library.ts';
import { devActive } from './dev.ts';
import { store } from '../platform/storage.ts';
import { reloadApp } from '../platform/builds.ts';
import { STORAGE_SUFFIX } from '../platform/build-info.ts';
import { compress, decompress, toBase64, fromBase64, writeFile } from '../platform/save-files.ts';
import { encodeSave, decodeSave } from '../core/save-file.ts';
import { confirmTier } from './confirm.ts';
import { offerUndo, withUndoAfterReload } from './undo.ts';
import { snapshotBoards, restoreBoards } from './library.ts';
import { goMenu } from '../play/session.ts';
import { P } from '../play/state.ts';
import type { SaveData } from '../core/save-file.ts';
import { attempt, err } from '../core/result.ts';
import type { Result } from '../core/result.ts';
import { loadErrorMessage } from '../core/parse.ts';
import type { LoadError } from '../core/parse.ts';

const inPr = !!STORAGE_SUFFIX;
let busy = false;

export const isSavesOpen = () => $('saves').classList.contains('show');
export const closeSaves = () => $('saves').classList.remove('show');

// ---------- confirmation ----------

/** Ask before a destructive action: the full popup for the real game's saves, inline for PR save data (`light`
 * forces inline). `check()` runs first and can stop it; `text` may be a function. Runs fn once confirmed. */
function guarded(btn: HTMLElement, { title, text, ok, light = inPr, check = () => true }:
  { title?: string; text?: string | (() => string); ok: string; light?: boolean; check?: () => boolean }, fn: () => Promise<unknown>) {
  btn.addEventListener('click', async () => {
    if (busy || !check()) return;
    if (!await confirmTier(light ? 1 : 3, btn, { title, ok, text: typeof text === 'function' ? text() : text! })) return;
    leaveGame();
    await run(fn);
  });
}

/** Settings opens over the play screen too: save and close the open game before its saves change under it. */
function leaveGame() { if (P.game) goMenu(); }

async function run(fn: () => Promise<unknown>) {
  busy = true;
  try { await fn(); } catch (e) { toast((e as Error).message || String(e), 4000); } finally { busy = false; }
}

// ---------- export / import ----------

async function exportBytes() {
  const levels: Record<string, Uint8Array> = {}, states: Record<string, Uint8Array> = {}, metas = savedMetas();
  const balance: Record<string, unknown> = {};
  for (const m of metas) {
    const l = m.builtin ? null : await store.getBytes('L_' + m.id); // built-in boards come from the code
    if (!l && !m.builtin) continue;
    if (l) levels[m.id] = l;
    const s = await store.getBytes('S_' + m.id);
    if (s) states[m.id] = s;
    const b = m.balance ? await store.getJSON('B_' + m.id) : null; // a balancing test's record (ui/balance.ts)
    if (b !== null && b !== undefined) balance[m.id] = b;
  }
  return compress(encodeSave({ metas, levels, states, settings: { ...settings }, balance }));
}

const fileName = () => `bead-sorter${STORAGE_SUFFIX}-${new Date().toISOString().slice(0, 10)}.beadsave`;

async function copyText() {
  const text = toBase64(await exportBytes());
  const box = $('saveText');
  box.value = text;
  try { await navigator.clipboard.writeText(text); } catch {
    box.select(); try { document.execCommand('copy'); } catch {}
  }
  toast(`Save copied (${Math.ceil(text.length / 1024).toLocaleString()} KB of text)`, 2200);
}

async function download() {
  const where = await writeFile(fileName(), await exportBytes());
  toast(`Saved to ${where}`, 3000);
}

/** Bytes of a save (gzipped or not) → its contents, or a message for the player. */
function readSave(bytes: Uint8Array): Result<SaveData, string> {
  const raw = attempt(() => decompress(bytes));
  const save = raw.ok ? decodeSave(raw.value) : err<LoadError>({ kind: 'not-a-save' });
  return save.ok ? save : err(loadErrorMessage(save.error));
}

/** Replace this build's saves and settings with an imported save, then reload (Undo is offered after it). */
async function replaceWith(save: SaveData) {
  await withUndoAfterReload('Saves imported', (keepUndo) => importSave(save, keepUndo));
}
async function importSave(save: SaveData, keepUndo: () => Promise<void>) {
  await store.clear();
  for (const m of save.metas) {
    const level = save.levels[m.id], state = save.states[m.id];
    if (level) await store.putBytes('L_' + m.id, level);
    if (state) await store.putBytes('S_' + m.id, state);
    const rec = save.balance?.[m.id];
    if (rec !== undefined) await store.putJSON('B_' + m.id, rec);
  }
  await store.putJSON('meta', save.metas);
  replaceSettings(save.settings);
  await keepUndo();
  reloadApp();
}

const IMPORT_ASK = { title: 'Replace your saves?', ok: 'Replace' };
const importText = (save: SaveData) => `Your pictures, progress and settings are replaced by the imported ${save.metas.length} ` +
  `${save.metas.length === 1 ? 'picture' : 'pictures'}.`;

function initImport() {
  // Text: decode first, so a bad paste says so before anything asks to replace the saves.
  let pending: SaveData = null!;
  const check = () => {
    const text = $('saveText').value.trim();
    if (!text) { toast('Paste save text into the box first', 2200); return false; }
    const bytes = attempt(() => fromBase64(text));
    const save = bytes.ok ? readSave(bytes.value) : err(loadErrorMessage({ kind: 'not-a-save' }));
    if (!save.ok) { toast(save.error, 2600); return false; }
    pending = save.value;
    return true;
  };
  guarded($('saveImportText'), { ...IMPORT_ASK, text: () => importText(pending), check }, () => replaceWith(pending));
  // File: asks once it has been read (popup, or inline on the Upload button in a PR build).
  $('saveFile').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files![0];
    (e.target as HTMLInputElement).value = '';
    if (!f || busy) return;
    await run(async () => {
      const read = readSave(new Uint8Array(await f.arrayBuffer()));
      if (!read.ok) throw new Error(read.error);
      const save = read.value;
      if (await confirmTier(inPr ? 1 : 3, $('saveFile').closest('label')!, { ...IMPORT_ASK, text: importText(save) })) {
        leaveGame();
        await replaceWith(save);
      }
    });
  });
}

// ---------- resets ----------

async function resetProgress() {
  const snap = await snapshotBoards(savedMetas().map((m) => m.id));
  await resetAllProgress();
  offerUndo('Progress reset on every picture', () => restoreBoards(snap));
}

async function deleteEverything() {
  await withUndoAfterReload('Deleted everything', async (keepUndo) => {
    await store.clear();
    forgetSettings();
    await keepUndo();
    reloadApp();
  });
}

async function copyFromMain() {
  await withUndoAfterReload('Copied the saves from main', async (keepUndo) => {
    forgetSettings(); // the PR build's settings then start from the real game's again
    await store.copyFromMain();
    await keepUndo();
    reloadApp();
  });
}

async function deletePrSaves() {
  const n = await store.deletePrSaves();
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (/^bs-settings-pr-\d+$/.test(k!)) localStorage.removeItem(k!);
  }
  if (inPr) { reloadApp(); return; }
  toast(n ? `Deleted the saves of ${n} PR ${n === 1 ? 'build' : 'builds'}` : 'No PR saves to delete', 2200);
}

function openSaves() {
  closeSettings();
  $('saveFromMain').hidden = !inPr;
  $('saveDeletePr').hidden = !devActive();
  $('saveResetProgress').hidden = !anyProgress(); // nothing to reset yet
  $('saves').classList.add('show');
}

export function initSaves() {
  $('savesWhere').textContent = inPr
    ? "This PR build's own saves. They started empty, and nothing here touches the real game's saves."
    : 'Your pictures, progress and settings.';
  $('savesBtn').addEventListener('click', openSaves);
  $('savesClose').addEventListener('click', closeSaves);
  $('saves').addEventListener('click', (e) => { if ((e.target as Element).id === 'saves') closeSaves(); });
  $('saveCopy').addEventListener('click', () => { if (!busy) run(copyText); });
  $('saveDownload').addEventListener('click', () => { if (!busy) run(download); });
  initImport();
  guarded($('saveResetProgress'), { title: 'Reset progress?', ok: 'Reset progress',
    text: 'Reset progress on every picture? Each goes back to a fresh shuffle. Your pictures and settings stay.' }, resetProgress);
  guarded($('saveResetAll'), { title: 'Delete everything?', ok: 'Delete everything',
    text: 'Delete every picture you added, all progress and your settings? The built-in pictures stay.' }, deleteEverything);
  guarded($('saveFromMain'), { light: true, ok: 'Copy from main' }, copyFromMain);
  guarded($('saveDeletePr'), { light: true, ok: 'Delete all PR saves' }, deletePrSaves);
}
