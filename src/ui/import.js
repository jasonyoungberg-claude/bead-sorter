// Import flow: file picker, paste (long-press Add images, or Ctrl+V), and drag & drop all funnel into importFiles().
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
  // Add images carries an empty editable layer (#pasteTarget): a tap opens the file picker, a long-press (or a
  // right-click) shows the system's own Paste menu. Nothing calls navigator.clipboard, so no permission prompt.
  const pt = $('pasteTarget');
  pt.addEventListener('mousedown', (e) => { if (e.button === 0) e.preventDefault(); }); // a tap doesn't focus it
  pt.addEventListener('click', (e) => { e.preventDefault(); pt.blur(); $('fileInput').click(); });
  pt.addEventListener('paste', (e) => {
    // Files are imported by the document listener below; anything else must not land in the layer.
    if (clipFiles(e.clipboardData).length) return;
    e.preventDefault(); pt.blur();
    const src = clipImageSrc(e.clipboardData);
    if (src) importUrl(src); else toast('No picture on the clipboard');
  });
  // Keyboards can insert an image straight into an editable element (no paste event): import it and clear.
  pt.addEventListener('input', () => {
    const img = pt.querySelector('img');
    pt.textContent = ''; pt.blur();
    if (img && img.src) importUrl(img.src);
  });
  document.addEventListener('paste', (e) => {
    const files = clipFiles(e.clipboardData);
    if (files.length) { e.preventDefault(); pt.blur(); if (P.game) goMenu(); importFiles(files); }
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

function clipFiles(data) {
  const files = [];
  for (const item of data ? data.items : []) {
    if (item.kind === 'file') { const f = item.getAsFile(); if (f) files.push(f); }
  }
  return files;
}

/** An image pasted as HTML only (no file on the clipboard): the first <img> source. */
function clipImageSrc(data) {
  const html = data && data.getData('text/html');
  if (!html) return '';
  const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img[src]');
  return img ? img.src : '';
}

async function importUrl(src) {
  try {
    const blob = await (await fetch(src)).blob();
    if (!blob.type.startsWith('image/')) throw new Error('not an image');
    importFiles([new File([blob], 'Pasted image', { type: blob.type })]);
  } catch { toast('Could not read the pasted picture'); }
}
