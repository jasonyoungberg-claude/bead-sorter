// Folders on the menu: folder cards, the open folder's bar, folder menus (Play random, Rename, Reset progress, Delete)
// and the folder picker.
// Folder names and board order are core/folders.ts; the board cards themselves are ui/library.ts.
import { $, toast, longPressMenu } from './dom.ts';
import { metas, saveMetas, renderLibrary, resetBoards, deleteBoards } from './library.ts';
import { tierFor } from './confirm.ts';
import { openLevel } from '../play/session.ts';
import { renderSortButton, closeSortMenu } from './board-sort.ts';
import {
  folderOf, folderList, boardsIn, randomBoard, cleanFolderName, uniqueFolderName, isProtectedFolder, DEBUG, hasProgress,
} from '../core/folders.ts';
import type { Meta } from '../core/types.ts';
import { assertNever } from '../core/result.ts';

const ICON_FOLDER = '<svg viewBox="0 0 24 24" data-lucide="folder"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1' +
  '-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>';

/** open: the folder shown on the menu (null = all folders); pick: resolves the open folder picker. */
const F: { open: string | null; pick: ((name: string | null) => void) | null } = { open: null, pick: null };

/** The open folder, or null once it has no boards left (it is closed then). */
export function currentFolder() {
  if (F.open !== null && !metas.some((m) => folderOf(m) === F.open)) F.open = null;
  return F.open;
}
export const isFolderOpen = () => currentFolder() !== null;
/** Open a folder on the menu (null: all folders). `render: false` only remembers it. */
export function showFolder(name: string | null, { render = true } = {}) {
  const changed = F.open !== name;
  F.open = name;
  if (!render) return;
  renderLibrary();
  if (changed) $('menu').scrollTop = 0;
}
export const closeFolder = () => showFolder(null);

/** Play a random board in the folder, an unfinished one when there is one. */
export function playRandom(folder: string) {
  const m = randomBoard(boardsIn(metas, folder));
  if (m) openLevel(m);
}

/** Name for a bulk import's new folder: the zip the pictures came from, else the date. Never an existing folder. */
export function bulkFolderName(items: readonly { name: string; zip?: string }[]) {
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
  const boards = boardsIn(metas, folder), done = boards.filter((m) => m.done).length;
  $('folderCount').textContent = `${boards.length} ${boards.length === 1 ? 'picture' : 'pictures'} · ${done} done`;
  $('folderMenu').classList.remove('open');
  renderSortButton();
  $('folderMore').style.display = folderMenuHtml(folder, false) ? '' : 'none'; // a built-in folder with nothing to reset
}

/** All folders as cards: up to four pictures, counts, and a menu (Play random, Rename, Reset progress, Delete). */
export function renderFolderCards(el: HTMLElement) {
  for (const f of folderList(metas)) {
    const card = document.createElement('div');
    const shown = f.boards.slice(0, 4);
    card.className = 'fcard';
    card.innerHTML = `
      <div class="fthumbs n${shown.length}">${shown.map(() => '<div><img alt="" /></div>').join('')}</div>
      <button class="more" aria-label="Folder options">${ICON_MORE}</button><div class="menu"></div>
      <div class="info"><div class="name">${ICON_FOLDER}<span></span></div>
        <div class="meta">${f.total} ${f.total === 1 ? 'picture' : 'pictures'} · ${f.done} done</div>
        <div class="bar"><div style="width:${Math.round((f.done / f.total) * 100)}%"></div></div></div>`;
    card.querySelectorAll('img').forEach((img, i) => { const m = shown[i]; if (m) img.src = m.thumb; });
    card.querySelector('.name span')!.textContent = f.name;
    const menu = card.querySelector<HTMLElement>('.menu')!;
    card.querySelector('.more')!.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(menu, folderMenuHtml(f.name, true)); });
    longPressMenu(card, card.querySelector<HTMLElement>('.more')!, menu);
    menu.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as Element).closest('button');
      if (b) folderAction(f.name, b.dataset['a'], b, menu);
    });
    card.addEventListener('click', () => showFolder(f.name));
    el.appendChild(card);
  }
}

/**
 * Ask for a folder: one of the existing folders, or a new name typed in. Resolves to the name, or null if cancelled.
 * `current` is marked in the list; `suggest` pre-fills the new folder name.
 */
export function pickFolder({ title = 'Move to folder', current = null, suggest = '' }:
  { title?: string; current?: string | null; suggest?: string } = {}) {
  if (F.pick) donePick(null);
  return new Promise<string | null>((resolve) => {
    F.pick = resolve;
    $('folderPickTitle').textContent = title;
    const list = $('folderPickList');
    list.innerHTML = '';
    for (const f of folderList(metas)) {
      if (isProtectedFolder(f.name)) continue; // nothing else goes in there
      const b = document.createElement('button');
      b.className = 'folder-opt' + (f.name === current ? ' on' : '');
      b.innerHTML = `${ICON_FOLDER}<span class="fo-name"></span><span class="fo-count">${f.total}</span>`;
      b.querySelector('.fo-name')!.textContent = f.name;
      b.addEventListener('click', () => donePick(f.name));
      list.appendChild(b);
    }
    list.classList.toggle('empty', !list.children.length);
    $('folderPickName').value = suggest;
    $('folderPick').classList.add('show');
  });
}
function donePick(name: string | null) {
  $('folderPick').classList.remove('show');
  const r = F.pick;
  F.pick = null;
  if (r) r(name);
}
function pickNew() {
  const name = cleanFolderName($('folderPickName').value);
  if (!name) { toast('Type a name for the new folder'); $('folderPickName').focus(); return; }
  if (isProtectedFolder(name)) { toast(`${name} is a built-in folder: pick another name`); $('folderPickName').focus(); return; }
  donePick(name);
}
export const isPickerOpen = () => !!F.pick;
export const closePicker = () => donePick(null);

/** Move a board to another folder (from its card menu). */
export async function moveBoard(m: Meta) {
  if (isProtectedFolder(folderOf(m))) return;
  const to = await pickFolder({ title: `Move “${m.name}” to`, current: folderOf(m) });
  if (!to || to === folderOf(m)) return;
  m.folder = to;
  await saveMetas();
  renderLibrary();
  toast(`Moved to ${to}`);
}

const ICON_MORE = '<svg viewBox="0 0 24 24" data-lucide="ellipsis"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>' +
  '<circle cx="5" cy="12" r="1"/></svg>';
/** A folder's menu buttons: Play random (`play`), Rename, Reset progress (once a picture has progress), Delete;
 * protected folders keep only Play random and Reset progress. */
function folderMenuHtml(folder: string, play: boolean) {
  const own = !isProtectedFolder(folder), reset = boardsIn(metas, folder).some(hasProgress);
  return (play ? '<button data-a="play">Play random</button>' : '') + (own ? '<button data-a="rename">Rename</button>' : '') +
    (reset ? '<button data-a="reset">Reset progress</button>' : '') +
    (own ? '<button data-a="delete" class="danger">Delete</button>' : '');
}

/** Run a folder menu action. Reset progress and Delete ask first (ui/confirm.ts tiers) and offer Undo. */
/** What a folder menu button does (its data-a). */
type FolderAction = 'play' | 'rename' | 'reset' | 'delete';
const isFolderAction = (x: unknown): x is FolderAction => x === 'play' || x === 'rename' || x === 'reset' || x === 'delete';

async function folderAction(folder: string, a: string | undefined, btn: HTMLElement, menu: HTMLElement) {
  if (!isFolderAction(a)) return;
  const close = () => menu.classList.remove('open');
  if (a === 'play') { close(); playRandom(folder); return; }
  if (isProtectedFolder(folder) && (a === 'rename' || a === 'delete')) return;
  const boards = boardsIn(metas, folder), anchor = menu.previousElementSibling, what = `“${folder}”`;
  const light = a === 'reset' && folder === DEBUG; // Debug boards (and everything in a PR build) ask inline, in the menu
  const inline = (a === 'reset' || a === 'delete') && tierFor({ count: boards.length, light }) === 1;
  if (!inline) close();
  switch (a) {
    case 'rename': {
      const v = cleanFolderName(prompt('Folder name', folder));
      if (!v || v === folder) return;
      if (isProtectedFolder(v)) { toast(`${v} is a built-in folder: pick another name`); return; }
      for (const m of boards) m.folder = v;
      await saveMetas();
      if (F.open === folder) showFolder(v); else renderLibrary();
      break;
    }
    case 'reset': if (await resetBoards(boards, btn, { what, anchor, light })) close(); break;
    case 'delete': if (await deleteBoards(boards, btn, { what, anchor })) close(); break;
    default: assertNever(a);
  }
}

/** Open a folder menu (closing any other), with its buttons fresh. */
function toggleMenu(menu: HTMLElement, html: string) {
  const open = !menu.classList.contains('open');
  document.querySelectorAll('.card .menu.open, .fcard .menu.open, #folderMenu.open').forEach((x) => x.classList.remove('open'));
  closeSortMenu();
  if (open) { menu.innerHTML = html; menu.classList.add('open'); }
}

export function initFolders() {
  $('folderBack').addEventListener('click', closeFolder);
  $('folderPlay').addEventListener('click', () => { const f = currentFolder(); if (f !== null) playRandom(f); });
  const menu = $('folderMenu');
  $('folderMore').addEventListener('click', (e) => {
    e.stopPropagation();
    const f = currentFolder();
    if (f !== null) toggleMenu(menu, folderMenuHtml(f, false));
  });
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = (e.target as Element).closest('button'), f = currentFolder();
    if (b && f !== null) folderAction(f, b.dataset['a'], b, menu);
  });
  document.addEventListener('click', () => document.querySelectorAll('.fcard .menu.open, #folderMenu.open')
    .forEach((x) => x.classList.remove('open')));
  $('folderPickCancel').addEventListener('click', closePicker);
  $('folderPick').addEventListener('click', (e) => { if (e.target === $('folderPick')) closePicker(); });
  $('folderPickNew').addEventListener('click', pickNew);
  $('folderPickName').addEventListener('keydown', (e) => { if (e.key === 'Enter') pickNew(); });
}
