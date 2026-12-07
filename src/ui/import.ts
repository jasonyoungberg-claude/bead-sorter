// Import flow: the Add images menu (file picker, paste box for pictures and links), Ctrl+V, and drag & drop all
// funnel into importFiles(). Nothing calls navigator.clipboard, so there is never a clipboard permission prompt.
// Pictures open in the import editor (ui/import-editor.ts), one after another; addPictures() adds without it.
import { $, toast } from './dom.ts';
import { expandFiles, decodeBlob, isReadable } from '../platform/image-files.ts';
import { imageToLevel } from '../core/import-pipeline.ts';
import { addLevel, renderLibrary } from './library.ts';
import { showFolder, bulkFolderName } from './folders.ts';
import { UPLOADS } from '../core/folders.ts';
import { P } from '../play/state.ts';
import { goMenu } from '../play/session.ts';
import { openImporter } from './import-editor.ts';
import { openLab } from './import-lab.ts';
import { labImport } from './dev.ts';
import type { PictureFile } from '../platform/image-files.ts';
import type { ImportPrefs } from '../core/import-pipeline.ts';
import type { Meta } from '../core/types.ts';

let importing = false;
/** Import images or zips: open them in the editor, or (`review: false`) add them all with automatic settings. */
export async function importFiles(files: File[] | null | undefined, { review = true } = {}) {
  if (!files || !files.length) return;
  if (importing) { toast('Still importing…'); return; }
  importing = true;
  try {
    toast('Reading images…', 60000);
    const items = await expandFiles(files);
    if (!items.length) { toast('No images found'); return; }
    if (review) {
      const ok = items.filter(isReadable), first = items[0]!;
      if (!ok.length) { toast('error' in first ? `${first.name}: ${first.error}` : 'Could not import', 4500); return; }
      if (labImport()) { toast('Import lab: adjust, then tap Add', 2000); await openLab(ok); return; }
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
export async function addPictures(items: PictureFile[], prefs: ImportPrefs | null = null,
  { before = 0, folder = null }: { before?: number; folder?: string | null } = {}) {
  let added = 0, last: { meta: Meta; res: ReturnType<typeof imageToLevel>; w: number; h: number } | null = null;
  folder = folder || (items.length > 1 ? bulkFolderName(items) : UPLOADS);
  const errors: string[] = [];
  for (const it of items) {
    if (!isReadable(it)) { errors.push(`${it.name}: ${it.error}`); continue; }
    const pic = await decodeBlob(it.blob);
    if (!pic.ok) { errors.push(`${it.name}: ${pic.error}`); continue; }
    try {
      const { w, h, data } = pic.value;
      const res = imageToLevel(w, h, data, prefs);
      last = { meta: await addLevel(it.name, res.level, folder), res, w, h };
      added++;
      if (items.length > 1) { toast(`Added ${before + added} of ${before + items.length}…`, 60000); if (added % 5 === 0) renderLibrary(); }
    } catch (e) { errors.push(`${it.name}: ${(e as Error).message || e}`); }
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
  const menu = $('addMenu'), box = $('pasteBox'), addBtn = $('addBtn');
  const show = (on: boolean) => {
    menu.classList.toggle('show', on); addBtn.setAttribute('aria-expanded', String(on));
    if (!on) { box.textContent = ''; box.blur(); }
  };
  addBtn.addEventListener('click', () => show(!menu.classList.contains('show')));
  document.addEventListener('pointerdown', (e) => {
    if (menu.classList.contains('show') && !menu.contains(e.target as Node) && !addBtn.contains(e.target as Node)) show(false);
  }, true);
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); show(false); addBtn.focus(); } });
  $('fileInput').addEventListener('change', (e) => {
    const files = [...(e.target as HTMLInputElement).files!]; (e.target as HTMLInputElement).value = '';
    if (files.length) { show(false); importFiles(files); }
  });
  // The paste box: long-press → Paste (or Ctrl+V) a picture, or paste / type a link and press Enter. Pictures arrive
  // as files (document listener below), as HTML with an <img>, or inserted by a keyboard's clipboard suggestions.
  box.addEventListener('paste', (e) => {
    if (clipFiles(e.clipboardData).length) return;
    e.preventDefault();
    const src = clipImageSrc(e.clipboardData), text = e.clipboardData ? e.clipboardData.getData('text/plain').trim() : '';
    if (src) { show(false); importUrl(src); } else if (text) takeText(text); else toast('No picture on the clipboard');
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const text = box.textContent!.trim();
    if (text) takeText(text);
  });
  box.addEventListener('input', () => {
    const img = box.querySelector('img');
    if (img && img.src) { show(false); importUrl(img.src); }
  });
  function takeText(text: string) {
    if (!/^(https?:|data:image\/)/i.test(text)) { box.textContent = text; toast('Paste a picture, or a link to one'); return; }
    show(false); importUrl(text);
  }
  document.addEventListener('paste', (e) => {
    const files = clipFiles(e.clipboardData);
    if (files.length) { e.preventDefault(); show(false); if (P.game) goMenu(); importFiles(files); }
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

function clipFiles(data: DataTransfer | null) {
  const files: File[] = [];
  for (const item of data ? data.items : []) {
    if (item.kind === 'file') { const f = item.getAsFile(); if (f) files.push(f); }
  }
  return files;
}

/** An image pasted as HTML only (no file on the clipboard): the first <img> source. */
function clipImageSrc(data: DataTransfer | null) {
  const html = data && data.getData('text/html');
  if (!html) return '';
  const img = new DOMParser().parseFromString(html, 'text/html').querySelector<HTMLImageElement>('img[src]');
  return img ? img.src : '';
}

/** Import a picture from a link (or a data:/blob: URL). Sites that don't allow cross-origin reads (CORS) can't work. */
async function importUrl(src: string) {
  let blob: Blob;
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch { toast('Could not load that link. Save the picture and choose it as a file instead.', 4500); return; }
  if (!blob.type.startsWith('image/') && !blob.type.includes('zip')) { toast('That link is not a picture', 3500); return; }
  importFiles([new File([blob], linkName(src), { type: blob.type })]);
}

/** A board name from a link: its file name without the extension, or "Pasted image". */
function linkName(src: string) {
  try {
    const u = new URL(src);
    if (/^https?:$/.test(u.protocol)) {
      const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
      if (last) return last;
    }
  } catch {}
  return 'Pasted image';
}
