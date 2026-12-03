// Import flow: file picker, Paste button, Ctrl+V, and drag & drop all funnel into importFiles().
// One picture opens the import editor (ui/import-editor.js); several are added with automatic settings.
import { $, toast } from './dom.js';
import { expandFiles, decodeBlob } from '../platform/image-files.js';
import { imageToLevel } from '../core/import-pipeline.js';
import { addLevel, renderLibrary } from './library.js';
import { P } from '../play/state.js';
import { goMenu } from '../play/session.js';
import { openImporter } from './import-editor.js';

let importing = false;
/** Import images or zips. A single picture opens the editor unless `review` is false. */
export async function importFiles(files, { review = true } = {}) {
  if (!files || !files.length) return;
  if (importing) { toast('Still importing…'); return; }
  importing = true;
  try {
    toast('Reading images…', 60000);
    const items = await expandFiles(files);
    if (!items.length) { toast('No images found'); return; }
    if (review && items.length === 1 && !items[0].error) {
      try {
        const { w, h, data } = await decodeBlob(items[0].blob);
        toast('Adjust the import, then tap Add', 2500);
        openImporter({ name: items[0].name, w, h, data });
      } catch (e) { toast(`${items[0].name}: ${e.message || e}`, 4500); }
      return;
    }
    let added = 0, last = null;
    const errors = [];
    for (const it of items) {
      if (it.error) { errors.push(`${it.name}: ${it.error}`); continue; }
      try {
        const { w, h, data } = await decodeBlob(it.blob);
        const res = imageToLevel(w, h, data);
        last = { meta: await addLevel(it.name, res.level), res, w, h };
        added++;
        if (items.length > 1) { toast(`Added ${added} of ${items.length}…`, 60000); if (added % 5 === 0) renderLibrary(); }
      } catch (e) { errors.push(`${it.name}: ${e.message || e}`); }
    }
    renderLibrary();
    if (added === 1 && last) {
      const { meta, res, w, h } = last;
      const up = res.scale.sx > 1 || res.scale.sy > 1;
      toast(`Added “${meta.name}” · ${meta.w}×${meta.h}, ${meta.colors} colors` +
        (up ? ` (shrunk from ${w}×${h}: ${res.scale.sx === res.scale.sy ? res.scale.sx + '×' : res.scale.sx + '×' + res.scale.sy} upscale)` : ''), 4000);
    } else if (added > 1) toast(`Added ${added} pictures` + (errors.length ? `, ${errors.length} skipped` : ''), 3500);
    else toast(errors[0] || 'Could not import', 4500);
    if (errors.length) console.warn(errors);
  } finally { importing = false; }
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
