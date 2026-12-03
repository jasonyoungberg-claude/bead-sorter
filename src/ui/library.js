// Level library: the list of saved pictures (metas), level storage, and the menu screen cards.
// Boards live in folders (meta.folder); the folder cards and the open folder's bar are ui/folders.js.
// Storage keys: 'meta' = array of metas, 'L_<id>' = packed level, 'S_<id>' = packed game state.
import { $, toast } from './dom.js';
import { store } from '../platform/storage.js';
import { pack, unpack } from '../core/pack.js';
import { sampleLevels } from '../core/samples.js';
import { openLevel } from '../play/session.js';
import {
  UPLOADS, STARTERS, STARTER_SAVED, boardsIn, isStarted, isProtectedBoard, starterId, splitStarters,
} from '../core/folders.js';
import { currentFolder, renderFolderBar, renderFolderCards, moveBoard } from './folders.js';

/**
 * Library entries, newest first: {id, name, folder, w, h, colors, cells, progress, done, started, created, played?, thumb}.
 * `started`: at least one move was played (an untouched board reshuffles each time it opens).
 */
export let metas = [];
/** Built-in starters are saved as their progress only: their level and thumbnail always come from the code. */
export const saveMetas = () => store.putJSON('meta', metas.map((m) => (m.builtin ?
  Object.fromEntries(['id', 'name', 'folder', 'builtin', ...STARTER_SAVED].filter((k) => k in m).map((k) => [k, m[k]])) : m)));

/** The starter pictures, built from core/samples.js once: Map(id → {meta, level}). */
let starters = null;
function starterBoards() {
  if (starters) return starters;
  starters = new Map();
  for (const { name, level } of sampleLevels()) {
    const id = starterId(name);
    let cells = 0;
    for (let i = 0; i < level.target.length; i++) if (level.target[i]) cells++;
    starters.set(id, { level, meta: { id, name, folder: STARTERS, builtin: true, w: level.w, h: level.h,
      colors: level.palette.length / 3, cells, progress: 0, done: false, started: false, created: 0, thumb: '' } });
  }
  return starters;
}

/** A board's level {w, h, palette, target}: from the code for a starter picture, else from storage. */
export async function loadLevel(meta) {
  const s = meta.builtin && starterBoards().get(meta.id);
  if (s) return s.level;
  const lb = await store.getBytes('L_' + meta.id);
  if (!lb) throw new Error('Level data missing');
  const L = unpack(lb);
  return { w: L.json.w, h: L.json.h, palette: L.arrays.palette, target: L.arrays.target };
}

function levelThumb(level) {
  const { w, h, palette, target } = level;
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  const ctx = src.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const t = target[i];
    if (!t) continue;
    img.data[i * 4] = palette[(t - 1) * 3]; img.data[i * 4 + 1] = palette[(t - 1) * 3 + 1];
    img.data[i * 4 + 2] = palette[(t - 1) * 3 + 2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const max = 160, k = Math.max(w, h) <= max ? Math.floor(max / Math.max(w, h)) : max / Math.max(w, h);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(w * k)); out.height = Math.max(1, Math.round(h * k));
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = k < 1;
  o.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** Save a new board into `folder`. */
export async function addLevel(name, level, folder = UPLOADS) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let cells = 0;
  for (let i = 0; i < level.target.length; i++) if (level.target[i]) cells++;
  await store.putBytes('L_' + id, pack({ w: level.w, h: level.h }, { palette: level.palette, target: level.target }));
  const meta = { id, name, folder, w: level.w, h: level.h, colors: level.palette.length / 3, cells, progress: 0, done: false,
    started: false, created: Date.now(), thumb: levelThumb(level) };
  metas.unshift(meta);
  await saveMetas();
  return meta;
}

/**
 * Load the library: the player's own boards from storage, plus the starter pictures built from the code with their
 * saved progress. Older saves stored the starters like imports: their game states move to the starter ids.
 */
export async function loadLibrary() {
  let stored = null;
  try { stored = await store.getJSON('meta'); } catch (e) { console.warn('Unreadable library, starting fresh', e); }
  const builtin = [...starterBoards().values()];
  const { own, progress, moved } = splitStarters(stored, builtin.map((s) => s.meta));
  for (const [from, to] of moved) {
    try {
      const st = await store.getBytes('S_' + from);
      if (st && !(await store.getBytes('S_' + to))) await store.putBytes('S_' + to, st);
      await store.del('L_' + from); await store.del('S_' + from);
    } catch (e) { console.warn('Could not carry over', from, e); }
  }
  for (const { meta } of builtin) {
    const saved = progress.get(meta.id);
    if (saved) for (const k of STARTER_SAVED) if (saved[k] !== undefined) meta[k] = saved[k];
    if (!meta.thumb) meta.thumb = levelThumb(starterBoards().get(meta.id).level);
  }
  metas = [...own, ...builtin.map((s) => s.meta)];
  if (stored) await saveMetas();
}

/** Delete boards (metas) with their level and game state. Returns how many were deleted. */
export async function deleteLevels(list) {
  const ids = new Set(list.map((m) => m.id));
  for (const id of ids) { await store.del('L_' + id); await store.del('S_' + id); }
  metas = metas.filter((m) => !ids.has(m.id));
  await saveMetas();
  return ids.size;
}

function fmtNum(n) { return n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n); }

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
  for (const m of boardsIn(metas, folder)) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="thumb"><img alt="" /></div>
      ${m.done ? '<div class="done">Done</div>' : ''}
      <button class="more" aria-label="Options"><svg viewBox="0 0 24 24" data-lucide="ellipsis"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
      <div class="menu"><button data-a="restart">Start over</button>${isProtectedBoard(m) ? '' : '<button data-a="rename">Rename</button><button data-a="move">Move to folder…</button><button data-a="delete" class="danger">Delete</button>'}</div>
      <div class="info"><div class="name"></div>
        <div class="meta">${m.w}×${m.h} · ${fmtNum(m.cells)} beads · ${m.colors} colors</div>
        <div class="bar"><div style="width:${m.done || isStarted(m) ? Math.round((m.progress || 0) * 100) : 0}%"></div></div></div>`;
    card.querySelector('img').src = m.thumb;
    card.querySelector('.name').textContent = m.name;
    const menu = card.querySelector('.menu');
    card.querySelector('.more').addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.card .menu.open').forEach((x) => x !== menu && x.classList.remove('open'));
      menu.classList.toggle('open');
    });
    menu.addEventListener('click', async (e) => {
      e.stopPropagation();
      const a = e.target.dataset.a;
      if (a !== 'restart' && isProtectedBoard(m)) return; // starter pictures stay as they are
      if (a === 'delete') {
        if (e.target.dataset.armed) {
          await deleteLevels([m]); renderLibrary();
        } else { e.target.dataset.armed = '1'; e.target.textContent = 'Tap again to delete'; }
      } else if (a === 'restart') {
        await store.del('S_' + m.id); m.progress = 0; m.done = false; m.started = false; await saveMetas(); renderLibrary();
        toast('Shuffled a fresh board');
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
