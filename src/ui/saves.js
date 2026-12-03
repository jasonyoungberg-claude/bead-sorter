// Save management (Settings → Saves): export and import (base64 text or a gzipped binary file of the same data),
// reset all progress, reset everything; in a PR build, copy the real saves in; in developer mode, delete all PR saves.
// The real game's saves ask in a confirmation popup; a PR build's own saves just ask "tap again" on the button.
import { $, toast } from './dom.js';
import { settings, closeSettings, forgetSettings, replaceSettings } from './settings.js';
import { metas, saveMetas, renderLibrary } from './library.js';
import { devActive } from './dev.js';
import { store } from '../platform/storage.js';
import { STORAGE_SUFFIX } from '../platform/build-info.js';
import { compress, decompress, toBase64, fromBase64, writeFile } from '../platform/save-files.js';
import { encodeSave, decodeSave } from '../core/save-file.js';

const inPr = !!STORAGE_SUFFIX;
let busy = false;

export const isSavesOpen = () => $('saves').classList.contains('show');
export const closeSaves = () => $('saves').classList.remove('show');
export const isConfirmOpen = () => $('confirm').classList.contains('show');

// ---------- confirmation ----------

let answer = null; // resolves the open popup
function popup(title, text, ok) {
  $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('confirmOk').textContent = ok;
  $('confirm').classList.add('show');
  return new Promise((res) => { answer = res; });
}
export function closeConfirm(yes = false) {
  $('confirm').classList.remove('show');
  if (answer) { answer(yes); answer = null; }
}

/** Ask before a destructive action: a popup for the real game's saves, "tap again" on the button for PR saves
 * (`inline` forces the latter). `check()` runs first and can stop it; `text` may be a function. Runs fn once
 * confirmed. */
function guarded(btn, { title, text, ok, inline = inPr, check = () => true }, fn) {
  let timer = 0;
  const label = btn.textContent;
  btn.addEventListener('click', async () => {
    if (busy || !check()) return;
    if (inline) {
      if (!timer) {
        btn.textContent = 'Tap again to confirm'; btn.classList.add('armed');
        timer = setTimeout(() => { timer = 0; btn.textContent = label; btn.classList.remove('armed'); }, 4000);
        return;
      }
      clearTimeout(timer); timer = 0; btn.textContent = label; btn.classList.remove('armed');
    } else if (!await popup(title, typeof text === 'function' ? text() : text, ok)) return;
    await run(fn);
  });
}

async function run(fn) {
  busy = true;
  try { await fn(); } catch (e) { toast(e.message || String(e), 4000); } finally { busy = false; }
}

// ---------- export / import ----------

async function exportBytes() {
  const levels = {}, states = {};
  for (const m of metas) {
    const l = await store.getBytes('L_' + m.id);
    if (!l) continue;
    levels[m.id] = l;
    const s = await store.getBytes('S_' + m.id);
    if (s) states[m.id] = s;
  }
  return compress(encodeSave({ metas, levels, states, settings: { ...settings } }));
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

/** Bytes of a save (gzipped or not) → its contents; throws a readable message for anything else. */
function readSave(bytes) {
  try { return decodeSave(decompress(bytes)); } catch (e) {
    throw new Error(/newer version/.test(e.message) ? e.message : "That isn't a Bead Sorter save");
  }
}

/** Replace this build's saves and settings with an imported save, then reload. */
async function replaceWith(save) {
  await store.clear();
  for (const m of save.metas) {
    await store.putBytes('L_' + m.id, save.levels[m.id]);
    if (save.states[m.id]) await store.putBytes('S_' + m.id, save.states[m.id]);
  }
  await store.putJSON('meta', save.metas);
  replaceSettings(save.settings);
  location.reload();
}

const IMPORT_ASK = { title: 'Replace your saves?', ok: 'Replace' };
const importText = (save) => `Your pictures, progress and settings are replaced by the imported ${save.metas.length} ` +
  `${save.metas.length === 1 ? 'picture' : 'pictures'}. This can't be undone.`;

function initImport() {
  // Text: decode first, so a bad paste says so before anything asks to replace the saves.
  let pending = null;
  const check = () => {
    const text = $('saveText').value.trim();
    if (!text) { toast('Paste save text into the box first', 2200); return false; }
    try { pending = readSave(fromBase64(text)); return true; } catch (e) {
      toast(e.message.includes('newer') ? e.message : "That isn't a Bead Sorter save", 2600);
      return false;
    }
  };
  guarded($('saveImportText'), { ...IMPORT_ASK, text: () => importText(pending), check }, () => replaceWith(pending));
  // File: popup or "tap again" on the Upload button.
  $('saveFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || busy) return;
    await run(async () => {
      const save = readSave(new Uint8Array(await f.arrayBuffer()));
      if (inPr || await popup(IMPORT_ASK.title, importText(save), IMPORT_ASK.ok)) await replaceWith(save);
    });
  });
}

// ---------- resets ----------

async function resetProgress() {
  for (const m of metas) {
    await store.del('S_' + m.id);
    m.progress = 0; m.done = false; delete m.played;
  }
  await saveMetas();
  renderLibrary();
  toast('All progress reset', 1800);
}

async function resetEverything() {
  await store.clear();
  forgetSettings();
  location.reload();
}

async function copyFromMain() {
  forgetSettings(); // the PR build's settings then start from the real game's again
  await store.copyFromMain();
  location.reload();
}

async function deletePrSaves() {
  const n = await store.deletePrSaves();
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (/^bs-settings-pr-\d+$/.test(k)) localStorage.removeItem(k);
  }
  if (inPr) { location.reload(); return; }
  toast(n ? `Deleted the saves of ${n} PR ${n === 1 ? 'build' : 'builds'}` : 'No PR saves to delete', 2200);
}

function openSaves() {
  closeSettings();
  $('saveFromMain').hidden = !inPr;
  $('saveDeletePr').hidden = !devActive();
  $('saves').classList.add('show');
}

export function initSaves() {
  $('savesWhere').textContent = inPr
    ? "This PR build's own saves. They started empty, and nothing here touches the real game's saves."
    : 'Your pictures, progress and settings.';
  $('savesBtn').addEventListener('click', openSaves);
  $('savesClose').addEventListener('click', closeSaves);
  $('saves').addEventListener('click', (e) => { if (e.target.id === 'saves') closeSaves(); });
  $('confirmCancel').addEventListener('click', () => closeConfirm(false));
  $('confirmOk').addEventListener('click', () => closeConfirm(true));
  $('confirm').addEventListener('click', (e) => { if (e.target.id === 'confirm') closeConfirm(false); });
  $('saveCopy').addEventListener('click', () => { if (!busy) run(copyText); });
  $('saveDownload').addEventListener('click', () => { if (!busy) run(download); });
  initImport();
  guarded($('saveResetProgress'), { title: 'Reset all progress?', ok: 'Reset progress',
    text: "Every picture goes back to a fresh shuffle. Your pictures and settings stay. This can't be undone." }, resetProgress);
  guarded($('saveResetAll'), { title: 'Reset everything?', ok: 'Reset everything',
    text: "Deletes every picture, all progress and your settings, and starts over with the starter pictures. This can't be undone." },
  resetEverything);
  guarded($('saveFromMain'), { inline: true }, copyFromMain);
  guarded($('saveDeletePr'), { inline: true }, deletePrSaves);
}
