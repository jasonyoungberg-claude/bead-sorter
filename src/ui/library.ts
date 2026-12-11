// Level library: the list of saved pictures (metas), level storage, and the menu screen cards.
// Boards live in folders (meta.folder); the folder cards and the open folder's bar are ui/folders.ts.
// Storage keys: 'meta' = array of metas, 'L_<id>' = packed level, 'S_<id>' = packed game state.
import { $, toast, longPressMenu } from './dom.ts';
import { store } from '../platform/storage.ts';
import { pack } from '../core/pack.ts';
import { parseLevel, parseMetas, loadErrorMessage } from '../core/parse.ts';
import { sampleLevels } from '../core/samples.ts';
import { openLevel } from '../play/session.ts';
import {
  UPLOADS, STARTERS, DEBUG, STARTER_SAVED, boardsIn, isStarted, isProtectedBoard, starterId, debugId, splitBuiltins,
  hasProgress,
} from '../core/folders.ts';
import { TEST_BOARDS } from '../core/test-boards.ts';
import { currentFolder, renderFolderBar, renderFolderCards, moveBoard } from './folders.ts';
import { showTestBoards } from './dev.ts';
import { boardSort, boardSortReverse } from './board-sort.ts';
import { confirmTier as ask, tierFor } from './confirm.ts';
import { offerUndo } from './undo.ts';
import { asBoardId } from '../core/brand.ts';
import type { BoardId } from '../core/brand.ts';
import type { Level, Meta } from '../core/types.ts';
import type { TestBoard } from '../core/test-boards.ts';

/** A built-in board: its level from the code and its library entry. */
interface Built { level: Level; meta: Meta }

/**
 * Library entries, newest first: {id, name, folder, w, h, colors, cells, progress, done, started, created, played?,
 * thumb, builtin?}. `started`: at least one move was played (an untouched board reshuffles each time it opens).
 * `builtin`: a starter picture (folder Built-in) or a developer test board (folder Debug, listed only while the
 * developer menu shows them), built from the code with only its progress saved.
 */
export let metas: Meta[] = [];
/** Saved progress of built-in boards that aren't listed now (Debug while hidden), kept so saving doesn't drop it. */
let hiddenSaved: Meta[] = [];
const savedFields = (m: Meta) => Object.fromEntries(['id', 'name', 'folder', 'builtin', ...STARTER_SAVED]
  .filter((k) => k in m).map((k) => [k, m[k as keyof Meta]])) as unknown as Meta;
/** Built-in boards are saved as their progress only: their level and thumbnail always come from the code. */
export const savedMetas = () => metas.map((m) => (m.builtin ? savedFields(m) : m))
  .concat(hiddenSaved.filter((h) => !metas.some((m) => m.id === h.id)));
export const saveMetas = () => store.putJSON('meta', savedMetas());
/** Any picture (shown or not) with progress to reset: Saves hides Reset all progress otherwise. */
export const anyProgress = () => savedMetas().some(hasProgress);

const countCells = (level: Level) => { let n = 0; for (let i = 0; i < level.target.length; i++) if (level.target[i]) n++; return n; };
const builtinMeta = (id: BoardId, name: string, folder: string, level: Level): Meta => ({ id, name, folder, builtin: true, w: level.w, h: level.h,
  colors: level.palette.length / 3, cells: countCells(level), progress: 0, done: false, started: false, created: 0, thumb: '' });

/** The starter pictures, built from core/samples.ts once: Map(id → {meta, level}). */
let starters: Map<string, Built> | null = null;
function starterBoards() {
  if (starters) return starters;
  starters = new Map();
  for (const { name, level } of sampleLevels()) {
    const id = starterId(name);
    starters.set(id, { level, meta: builtinMeta(id, name, STARTERS, level) });
  }
  return starters;
}

/** Test boards built so far (the big ones take a moment, so only once the developer menu shows them): Map(id → {meta, level}). */
const debugBoards = new Map<string, Built>();
function debugBoard(b: TestBoard) {
  const id = debugId(b.key);
  if (!debugBoards.has(id)) {
    const level = b.make();
    debugBoards.set(id, { level, meta: { ...builtinMeta(id, b.name, DEBUG, level), thumb: levelThumb(level) } });
  }
  return debugBoards.get(id)!;
}

/** Copy saved progress fields onto a built-in board's meta. */
function applySaved(meta: Meta, saved: Meta | undefined) { if (saved) for (const k of STARTER_SAVED) if (saved[k] !== undefined) meta[k] = saved[k] as never; }

let syncing: Promise<void> | null = null;
/** List the Debug folder's test boards while the developer menu shows them, and take them out when it doesn't. */
export function syncDebugBoards(): Promise<void> {
  if (syncing) return syncing.then(syncDebugBoards);
  const isDebug = (m: Meta) => m.builtin && m.folder === DEBUG;
  const listed = metas.some(isDebug);
  if (!showTestBoards()) {
    if (listed) { hiddenSaved = hiddenSaved.concat(metas.filter(isDebug).map(savedFields)); metas = metas.filter((m) => !isDebug(m)); }
    renderLibrary();
    return Promise.resolve();
  }
  if (listed) { renderLibrary(); return Promise.resolve(); }
  syncing = (async () => {
    const slow = TEST_BOARDS.some((b) => !debugBoards.has(debugId(b.key)));
    if (slow) toast('Building test boards…', 10000);
    const list: Meta[] = [];
    for (const b of TEST_BOARDS) {
      if (slow) await new Promise((r) => setTimeout(r, 0)); // let the page paint between boards
      const { meta } = debugBoard(b);
      applySaved(meta, hiddenSaved.find((h) => h.id === meta.id));
      list.push(meta);
    }
    hiddenSaved = hiddenSaved.filter((h) => !list.some((m) => m.id === h.id));
    if (showTestBoards() && !metas.some(isDebug)) metas = metas.concat(list);
    renderLibrary();
    if (slow) toast('Test boards ready', 1400);
  })().catch((e: Error) => toast('Test boards failed: ' + e.message, 4000)).finally(() => { syncing = null; });
  return syncing;
}

/** A board's level {w, h, palette, target}: from the code for a built-in board, else from storage. */
export async function loadLevel(meta: Meta): Promise<Level> {
  if (meta.builtin) {
    const s = starterBoards().get(meta.id) || debugBoards.get(meta.id);
    if (s) return s.level;
    const b = TEST_BOARDS.find((t) => debugId(t.key) === meta.id);
    if (b) return debugBoard(b).level;
  }
  const lb = await store.getBytes('L_' + meta.id);
  if (!lb) throw new Error('Level data missing');
  const level = parseLevel(lb);
  if (!level.ok) throw new Error(loadErrorMessage(level.error));
  return level.value;
}

function levelThumb(level: Level) {
  const { w, h, palette, target } = level;
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  const ctx = src.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const t = target[i];
    if (!t) continue;
    img.data[i * 4] = palette[(t - 1) * 3]!; img.data[i * 4 + 1] = palette[(t - 1) * 3 + 1]!;
    img.data[i * 4 + 2] = palette[(t - 1) * 3 + 2]!; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const max = 160, k = Math.max(w, h) <= max ? Math.floor(max / Math.max(w, h)) : max / Math.max(w, h);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(w * k)); out.height = Math.max(1, Math.round(h * k));
  const o = out.getContext('2d')!;
  o.imageSmoothingEnabled = k < 1;
  o.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** Save a new board into `folder`. */
export async function addLevel(name: string, level: Level, folder = UPLOADS) {
  const id = asBoardId(Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
  let cells = 0;
  for (let i = 0; i < level.target.length; i++) if (level.target[i]) cells++;
  await store.putBytes('L_' + id, pack({ w: level.w, h: level.h }, { palette: level.palette, target: level.target }));
  const meta: Meta = { id, name, folder, w: level.w, h: level.h, colors: level.palette.length / 3, cells, progress: 0, done: false,
    started: false, created: Date.now(), thumb: levelThumb(level) };
  metas.unshift(meta);
  await saveMetas();
  return meta;
}

/**
 * Load the library: the player's own boards from storage, plus the built-in boards (starter pictures, and test boards
 * while the developer menu shows them) built from the code with their saved progress. Older saves stored built-in
 * boards like imports: their game states move to the built-in ids and their stored copies are deleted.
 */
export async function loadLibrary() {
  let stored: unknown = null;
  try { stored = await store.getJSON('meta'); } catch (e) { console.warn('Unreadable library, starting fresh', e); }
  const builtin = [...starterBoards().values()].map((s) => s.meta);
  const tests = TEST_BOARDS.map((b) => ({ id: debugId(b.key), name: b.name, test: b.key }));
  const parsed = parseMetas(stored);
  if (parsed.dropped) console.warn(`Dropped ${parsed.dropped} unreadable library entries`);
  const { own, progress, moved } = splitBuiltins(parsed.metas, [...builtin, ...tests]);
  for (const [from, to] of moved) {
    try {
      const st = to && await store.getBytes('S_' + from);
      if (st && !(await store.getBytes('S_' + to))) await store.putBytes('S_' + to, st);
      await store.del('L_' + from); await store.del('S_' + from);
    } catch (e) { console.warn('Could not carry over', from, e); }
  }
  for (const meta of builtin) {
    applySaved(meta, progress.get(meta.id));
    if (!meta.thumb) meta.thumb = levelThumb(starterBoards().get(meta.id)!.level);
  }
  hiddenSaved = tests.filter((t) => progress.has(t.id))
    .map((t) => ({ ...savedFields(progress.get(t.id)!), id: t.id, name: t.name, folder: DEBUG, builtin: true }));
  metas = [...own, ...builtin];
  if (stored) await saveMetas();
  if (showTestBoards()) syncDebugBoards(); // builds in the background; the library shows meanwhile
}

/** Start every board over, hidden test boards included (Saves → Reset progress). */
export async function resetAllProgress() {
  for (const h of hiddenSaved) await store.del('S_' + h.id);
  hiddenSaved = [];
  await resetProgress(metas);
}

/**
 * What Undo needs to put boards back: the library list and the stored game states (and levels, with `levels`) of
 * `ids`. restoreBoards() writes it all back.
 */
export async function snapshotBoards(ids: string[], { levels = false } = {}) {
  const bytes: [string, Uint8Array | null][] = [], json: [string, unknown][] = [];
  for (const id of ids) {
    for (const k of levels ? ['L_' + id, 'S_' + id] : ['S_' + id]) bytes.push([k, await store.getBytes(k)]);
    if (levels) json.push(['B_' + id, await store.getJSON('B_' + id)]); // a balancing test's record (ui/balance.ts)
  }
  return { metas: metas.map((m) => ({ ...m })), hidden: hiddenSaved.map((h) => ({ ...h })), bytes, json };
}
export async function restoreBoards(snap: Awaited<ReturnType<typeof snapshotBoards>>) {
  for (const [k, v] of snap.bytes) { if (v) await store.putBytes(k, v); else await store.del(k); }
  for (const [k, v] of snap.json) { if (v !== null && v !== undefined) await store.putJSON(k, v); else await store.del(k); }
  metas = snap.metas; hiddenSaved = snap.hidden;
  await saveMetas();
  renderLibrary();
}

/** Ask (tier by core/confirm-tier.ts), then reset or delete boards and offer Undo. `btn` asked; false if cancelled. */
export async function resetBoards(list: Meta[], btn: HTMLElement,
  { what, anchor, light = false }: { what?: string; anchor?: Element | null | undefined; light?: boolean | undefined } = {}) {
  const n = list.length, one = n === 1 ? list[0] : undefined;
  const ok = await ask(tierFor({ count: n, light }), btn, { anchor, ok: 'Reset progress', title: 'Reset progress?',
    text: one ? `Reset progress on “${one.name}”? It goes back to a fresh shuffle.`
      : `Reset progress on ${n} pictures${what ? ` in ${what}` : ''}? Each goes back to a fresh shuffle.` });
  if (!ok) return false;
  const snap = await snapshotBoards(list.map((m) => m.id));
  await resetProgress(list);
  offerUndo(n === 1 ? 'Progress reset' : `Progress reset on ${n} pictures`, () => restoreBoards(snap));
  return true;
}
export async function deleteBoards(list: Meta[], btn: HTMLElement, { what, anchor }: { what?: string; anchor?: Element | null } = {}) {
  const n = list.length, one = n === 1 ? list[0] : undefined;
  const ok = await ask(tierFor({ count: n }), btn, { anchor, ok: 'Delete', title: what ? `Delete ${what}?` : 'Delete?',
    text: one && !what ? `Delete “${one.name}” and its progress?`
      : `Delete ${what || 'these pictures'}? ${n === 1 ? 'Its picture' : `All ${n} pictures`} and their progress are deleted.` });
  if (!ok) return false;
  const snap = await snapshotBoards(list.map((m) => m.id), { levels: true });
  await deleteLevels(list);
  renderLibrary();
  offerUndo(one && !what ? `Deleted “${one.name}”` : `Deleted ${what || n + ' pictures'}`, () => restoreBoards(snap));
  return true;
}

/** Start boards over: their saved games are deleted and their progress cleared. */
export async function resetProgress(list: Meta[]) {
  for (const m of list) {
    await store.del('S_' + m.id);
    m.progress = 0; m.done = false; m.started = false; delete m.played;
  }
  await saveMetas();
  renderLibrary();
}

/** Delete boards (metas) with their level, game state and balancing record. Returns how many were deleted. */
export async function deleteLevels(list: Meta[]) {
  const ids = new Set(list.map((m) => m.id));
  for (const id of ids) { await store.del('L_' + id); await store.del('S_' + id); await store.del('B_' + id); }
  metas = metas.filter((m) => !ids.has(m.id));
  await saveMetas();
  return ids.size;
}

function fmtNum(n: number) { return n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n); }

export function renderLibrary() {
  const el = $('levels');
  el.innerHTML = '';
  renderFolderBar();
  if (!metas.length) {
    el.innerHTML = '<p class="hint">No pictures yet. Add some pixel art to start.</p>';
    return;
  }
  const folder = currentFolder();
  if (folder === null) { renderFolderCards(el); return; }
  for (const m of boardsIn(metas, folder, boardSort(), boardSortReverse())) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="thumb"><img alt="" /></div>
      ${m.done ? '<div class="done">Done</div>' : ''}
      ${hasProgress(m) || !isProtectedBoard(m) ? '<button class="more" aria-label="Options"><svg viewBox="0 0 24 24" data-lucide="ellipsis"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>' : ''}
      <div class="menu">${hasProgress(m) ? '<button data-a="restart">Reset progress</button>' : ''}${isProtectedBoard(m) ? '' : '<button data-a="rename">Rename</button><button data-a="move">Move to folder…</button><button data-a="delete" class="danger">Delete</button>'}</div>
      <div class="info"><div class="name"></div>
        <div class="meta">${m.w}×${m.h} · ${fmtNum(m.cells)} beads · ${m.colors} colors</div>
        <div class="bar"><div style="width:${m.done || isStarted(m) ? Math.round((m.progress || 0) * 100) : 0}%"></div></div></div>`;
    card.querySelector('img')!.src = m.thumb;
    card.querySelector('.name')!.textContent = m.name;
    const menu = card.querySelector<HTMLElement>('.menu')!;
    card.querySelector('.more')?.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.card .menu.open').forEach((x) => x !== menu && x.classList.remove('open'));
      menu.classList.toggle('open');
    });
    const more = card.querySelector<HTMLElement>('.more');
    if (more) longPressMenu(card, more, menu);
    menu.addEventListener('click', async (e) => {
      e.stopPropagation();
      const btn = (e.target as Element).closest('button')!, a = btn && btn.dataset['a'];
      if (!a || (a !== 'restart' && isProtectedBoard(m))) return; // built-in boards stay as they are
      if (a === 'delete' || a === 'restart') {
        // Debug boards (and everything in a PR build) ask inline, in the menu; anything else asks next to the card's
        // menu button.
        const light = a === 'restart' && m.builtin && m.folder === DEBUG, anchor = card.querySelector('.more');
        const inline = tierFor({ light }) === 1;
        if (!inline) menu.classList.remove('open');
        const done = a === 'delete' ? await deleteBoards([m], btn, { anchor }) : await resetBoards([m], btn, { anchor, light });
        if (done) menu.classList.remove('open');
      } else if (a === 'rename') {
        const v = prompt('Name', m.name);
        if (v && v.trim()) { m.name = v.trim().slice(0, 60); await saveMetas(); renderLibrary(); }
      } else if (a === 'move') {
        menu.classList.remove('open');
        moveBoard(m);
      }
    });
    card.addEventListener('click', () => openLevel(m));
    el.appendChild(card);
  }
}

export function initLibrary() {
  // Tapping anywhere closes open card menus.
  document.addEventListener('click', () => document.querySelectorAll('.card .menu.open').forEach((x) => x.classList.remove('open')));
}
