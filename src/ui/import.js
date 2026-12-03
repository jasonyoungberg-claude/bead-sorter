// Import flow: file picker, Paste button, Ctrl+V, and drag & drop all funnel into importFiles().
// Pictures open in the import editor (ui/import-editor.js), one after another; addPictures() adds without it.
import { $, toast } from './dom.js';
import { expandFiles, decodeBlob } from '../platform/image-files.js';
import { imageToLevel } from '../core/import-pipeline.js';
import { addLevel, renderLibrary } from './library.js';
import { showFolder, bulkFolderName } from './folders.js';
import { UPLOADS } from '../core/folders.js';
import { P } from '../play/state.js';
import { goMenu } from '../play/session.js';
import { openImporter } from './import-editor.js';

let importing = false;
/** Import images or zips: open them in the editor, or (`review: false`) add them all with automatic settings. */
export async function importFiles(files, { review = true } = {}) {
  if (!files || !files.length) return;
  if (importing) { toast('Still importing…'); return; }
  importing = true;
  try {
    toast('Reading images…', 60000);
    const items = await expandFiles(files);
    if (!items.length) { toast('No images found'); return; }
    if (review) {
      const ok = items.filter((it) => !it.error);
      if (!ok.length) { toast(items[0].error ? `${items[0].name}: ${items[0].error}` : 'Could not import', 4500); return; }
      toast(ok.length > 1 ? `${ok.length} pictures: adjust each one, or add them all` : 'Adjust the import, then tap Add', 2500);
      await openImporter(ok);
      return;
    }
    await addPictures(items);
  } finally { importing = false; }
}

/**
 * Add pictures ({name, blob} or {name, error}) with automatic settings, plus `prefs` carried over from the editor
 * (see core autoSettings). One picture goes to Uploads, several to a new folder, unless `folder` is given.
 * Shows progress and a summary. Returns the number added.
 */
export async function addPictures(items, prefs = null, { before = 0, folder = null } = {}) {
  let added = 0, last = null;
  folder = folder || (items.length > 1 ? bulkFolderName(items) : UPLOADS);
  const errors = [];
  for (const it of items) {
    if (it.error) { errors.push(`${it.name}: ${it.error}`); continue; }
    try {
      const { w, h, data } = await decodeBlob(it.blob);
      const res = imageToLevel(w, h, data, prefs);
      last = { meta: await addLevel(it.name, res.level, folder), res, w, h };
      added++;
      if (items.length > 1) { toast(`Added ${before + added} of ${before + items.length}…`, 60000); if (added % 5 === 0) renderLibrary(); }
    } catch (e) { errors.push(`${it.name}: ${e.message || e}`); }
  }
  if (added) showFolder(folder); else renderLibrary();
  const total = before + added;
  if (total === 1 && last) {
    const { meta, res, w, h } = last;
    const up = res.scale.sx > 1 || res.scale.sy > 1;
    toast(`Added “${meta.name}” · ${meta.w}×${meta.h}, ${meta.colors} colors` +
      (up ? ` (shrunk from ${w}×${h}: ${res.scale.sx === res.scale.sy ? res.scale.sx + '×' : res.scale.sx + '×' + res.scale.sy} upscale)` : ''), 4000);
  } else if (total > 1) toast(`Added ${total} pictures` + (errors.length ? `, ${errors.length} skipped` : ''), 3500);
  else toast(errors[0] || 'Could not import', 4500);
  if (errors.length) console.warn(errors);
  return added;
}

export function initImport() {
  $('fileInput').addEventListener('change', (e) => { importFiles([...e.target.files]); e.target.value = ''; });
  $('pasteBtn').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no api');
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], 'Pasted image', { type }));
      }
      if (!files.length) { toast('No image on the clipboard'); return; }
      importFiles(files);
    } catch { toast('Use Ctrl+V (or long-press → Paste) to paste an image'); }
  });
  document.addEventListener('paste', (e) => {
    const files = [];
    for (const item of e.clipboardData ? e.clipboardData.items : []) {
      if (item.kind === 'file') { const f = item.getAsFile(); if (f) files.push(f); }
    }
    if (files.length) { e.preventDefault(); if (P.game) goMenu(); importFiles(files); }
  });
  // drag & drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('dropOverlay').classList.add('show'); });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropOverlay').classList.remove('show'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault(); dragDepth = 0; $('dropOverlay').classList.remove('show');
    if (e.dataTransfer && e.dataTransfer.files.length) { if (P.game) goMenu(); importFiles([...e.dataTransfer.files]); }
  });
}
