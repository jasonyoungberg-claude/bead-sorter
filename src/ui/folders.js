// Folders on the menu: folder cards, the open folder's bar (Play random, rename, delete) and the folder picker.
// Folder names and board order are core/folders.js; the board cards themselves are ui/library.js.
import { $, toast } from './dom.js';
import { metas, saveMetas, renderLibrary, deleteLevels } from './library.js';
import { openLevel } from '../play/session.js';
import {
  folderOf, folderList, boardsIn, randomBoard, cleanFolderName, uniqueFolderName, isProtectedFolder, STARTERS,
} from '../core/folders.js';

const ICON_SHUFFLE = '<svg viewBox="0 0 24 24" data-lucide="shuffle"><path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/>' +
  '<path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/>' +
  '<path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/></svg>';
const ICON_FOLDER = '<svg viewBox="0 0 24 24" data-lucide="folder"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1' +
  '-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>';

/** open: the folder shown on the menu (null = all folders); pick: resolves the open folder picker. */
const F = { open: null, pick: null };

/** The open folder, or null once it has no boards left (it is closed then). */
export function currentFolder() {
  if (F.open !== null && !metas.some((m) => folderOf(m) === F.open)) F.open = null;
  return F.open;
}
export const isFolderOpen = () => currentFolder() !== null;
/** Open a folder on the menu (null: all folders). `render: false` only remembers it. */
export function showFolder(name, { render = true } = {}) {
  const changed = F.open !== name;
  F.open = name;
  if (!render) return;
  renderLibrary();
  if (changed) $('menu').scrollTop = 0;
}
export const closeFolder = () => showFolder(null);

/** Play a random board in the folder, an unfinished one when there is one. */
export function playRandom(folder) {
  const m = randomBoard(boardsIn(metas, folder));
  if (m) openLevel(m);
}

/** Name for a bulk import's new folder: the zip the pictures came from, else the date. Never an existing folder. */
export function bulkFolderName(items) {
  const zips = new Set(items.map((it) => it.zip || ''));
  const zip = zips.size === 1 ? [...zips][0] : '';
  return uniqueFolderName(metas, zip || 'Imported ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
}

/** The menu's bar for the open folder (hidden when all folders show). */
export function renderFolderBar() {
  const folder = currentFolder();
  $('menu').classList.toggle('in-folder', folder !== null);
  if (folder === null) return;
  $('folderName').textContent = folder;
  $('menu').classList.toggle('protected-folder', isProtectedFolder(folder)); // no rename or delete
  const boards = boardsIn(metas, folder), done = boards.filter((m) => m.done).length;
  $('folderCount').textContent = `${boards.length} ${boards.length === 1 ? 'picture' : 'pictures'} · ${done} done`;
  const del = $('folderMenu').querySelector('[data-a=delete]');
  delete del.dataset.armed; del.textContent = 'Delete folder';
}

/** All folders as cards: up to four pictures, counts, and a Play random button. */
export function renderFolderCards(el) {
  for (const f of folderList(metas)) {
    const card = document.createElement('div');
    const shown = f.boards.slice(0, 4);
    card.className = 'fcard';
    card.innerHTML = `
      <div class="fthumbs n${shown.length}">${shown.map(() => '<div><img alt="" /></div>').join('')}</div>
      <button class="fplay" title="Play a random picture">${ICON_SHUFFLE}</button>
      <div class="info"><div class="name">${ICON_FOLDER}<span></span></div>
        <div class="meta">${f.total} ${f.total === 1 ? 'picture' : 'pictures'} · ${f.done} done</div>
        <div class="bar"><div style="width:${Math.round((f.done / f.total) * 100)}%"></div></div></div>`;
    card.querySelectorAll('img').forEach((img, i) => { img.src = shown[i].thumb; });
    card.querySelector('.name span').textContent = f.name;
    card.querySelector('.fplay').addEventListener('click', (e) => { e.stopPropagation(); playRandom(f.name); });
    card.addEventListener('click', () => showFolder(f.name));
    el.appendChild(card);
  }
}

/**
 * Ask for a folder: one of the existing folders, or a new name typed in. Resolves to the name, or null if cancelled.
 * `current` is marked in the list; `suggest` pre-fills the new folder name.
 */
export function pickFolder({ title = 'Move to folder', current = null, suggest = '' } = {}) {
  if (F.pick) donePick(null);
  return new Promise((resolve) => {
    F.pick = resolve;
    $('folderPickTitle').textContent = title;
    const list = $('folderPickList');
    list.innerHTML = '';
    for (const f of folderList(metas)) {
      if (isProtectedFolder(f.name)) continue; // nothing else goes in there
      const b = document.createElement('button');
      b.className = 'folder-opt' + (f.name === current ? ' on' : '');
      b.innerHTML = `${ICON_FOLDER}<span class="fo-name"></span><span class="fo-count">${f.total}</span>`;
      b.querySelector('.fo-name').textContent = f.name;
      b.addEventListener('click', () => donePick(f.name));
      list.appendChild(b);
    }
    list.classList.toggle('empty', !list.children.length);
    $('folderPickName').value = suggest;
    $('folderPick').classList.add('show');
  });
}
function donePick(name) {
  $('folderPick').classList.remove('show');
  const r = F.pick;
  F.pick = null;
  if (r) r(name);
}
function pickNew() {
  const name = cleanFolderName($('folderPickName').value);
  if (!name) { toast('Type a name for the new folder'); $('folderPickName').focus(); return; }
  if (isProtectedFolder(name)) { toast(`${STARTERS} is kept for the starter pictures`); $('folderPickName').focus(); return; }
  donePick(name);
}
export const isPickerOpen = () => !!F.pick;
export const closePicker = () => donePick(null);

/** Move a board to another folder (from its card menu). */
export async function moveBoard(m) {
  if (isProtectedFolder(folderOf(m))) return;
  const to = await pickFolder({ title: `Move “${m.name}” to`, current: folderOf(m) });
  if (!to || to === folderOf(m)) return;
  m.folder = to;
  await saveMetas();
  renderLibrary();
  toast(`Moved to ${to}`);
}

async function folderAction(a, btn) {
  const folder = currentFolder();
  if (folder === null || isProtectedFolder(folder)) return;
  if (a === 'rename') {
    $('folderMenu').classList.remove('open');
    const v = cleanFolderName(prompt('Folder name', folder));
    if (!v || v === folder) return;
    if (isProtectedFolder(v)) { toast(`${STARTERS} is kept for the starter pictures`); return; }
    for (const m of metas) if (folderOf(m) === folder) m.folder = v;
    await saveMetas();
    showFolder(v);
  } else if (a === 'delete') {
    if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Tap again to delete every picture in it'; return; }
    $('folderMenu').classList.remove('open');
    const n = await deleteLevels(boardsIn(metas, folder));
    showFolder(null);
    toast(`Deleted ${folder} (${n} ${n === 1 ? 'picture' : 'pictures'})`);
  }
}

export function initFolders() {
  $('folderBack').addEventListener('click', closeFolder);
  $('folderPlay').addEventListener('click', () => { const f = currentFolder(); if (f !== null) playRandom(f); });
  const menu = $('folderMenu');
  $('folderMore').addEventListener('click', (e) => {
    e.stopPropagation();
    const del = menu.querySelector('[data-a=delete]');
    delete del.dataset.armed; del.textContent = 'Delete folder';
    menu.classList.toggle('open');
  });
  menu.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); if (b) folderAction(b.dataset.a, b); });
  document.addEventListener('click', () => menu.classList.remove('open'));
  $('folderPickCancel').addEventListener('click', closePicker);
  $('folderPick').addEventListener('click', (e) => { if (e.target === $('folderPick')) closePicker(); });
  $('folderPickNew').addEventListener('click', pickNew);
  $('folderPickName').addEventListener('keydown', (e) => { if (e.key === 'Enter') pickNew(); });
}
