// Level library: the list of saved pictures (metas), level storage, and the menu screen cards.
// Storage keys: 'meta' = array of metas, 'L_<id>' = packed level, 'S_<id>' = packed game state.
import { $, toast } from './dom.js';
import { store } from '../platform/storage.js';
import { pack } from '../core/pack.js';
import { sampleLevels } from '../core/samples.js';
import { openLevel } from '../play/session.js';
import { TEST_BOARDS } from '../core/test-boards.js';
import { showTestBoards } from './dev.js';

/** Library entries, newest first: {id, name, w, h, colors, cells, progress, done, created, played?, thumb, test?}
 * (test: the key of a developer test board, core/test-boards.js; listed only while the developer menu shows them) */
export let metas = [];
export const saveMetas = () => store.putJSON('meta', metas);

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

export async function addLevel(name, level, extra = {}) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let cells = 0;
  for (let i = 0; i < level.target.length; i++) if (level.target[i]) cells++;
  await store.putBytes('L_' + id, pack({ w: level.w, h: level.h }, { palette: level.palette, target: level.target }));
  const meta = { id, name, w: level.w, h: level.h, colors: level.palette.length / 3, cells, progress: 0, done: false,
    created: Date.now(), thumb: levelThumb(level), ...extra };
  metas.unshift(meta);
  await saveMetas();
  return meta;
}

/** Load the library from storage; on first run, seed it with the starter pictures. */
export async function loadLibrary() {
  metas = (await store.getJSON('meta')) || null;
  if (!metas) {
    metas = [];
    const samples = sampleLevels().reverse();
    for (const s of samples) await addLevel(s.name, s.level);
  }
}

function fmtNum(n) { return n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n); }

export function renderLibrary() {
  const el = $('levels');
  el.innerHTML = '';
  const pictures = metas.filter((m) => !m.test);
  if (!pictures.length) el.innerHTML = '<p class="hint">No pictures yet. Add some pixel art to start.</p>';
  for (const m of pictures) el.appendChild(levelCard(m));
  // Developer test boards: their own section at the end, in core/test-boards.js order.
  const order = (m) => TEST_BOARDS.findIndex((b) => b.key === m.test);
  const tests = showTestBoards() ? metas.filter((m) => m.test).sort((a, b) => order(a) - order(b)) : [];
  if (!tests.length) return;
  const head = document.createElement('h2');
  head.className = 'levels-head'; head.textContent = 'Test boards';
  el.appendChild(head);
  for (const m of tests) el.appendChild(levelCard(m));
}

function levelCard(m) {
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `
    <div class="thumb"><img alt="" /></div>
    ${m.done ? '<div class="done">Done</div>' : ''}
    <button class="more" aria-label="Options"><svg viewBox="0 0 24 24" data-lucide="ellipsis"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
    <div class="menu"><button data-a="restart">Start over</button><button data-a="rename">Rename</button><button data-a="delete" class="danger">Delete</button></div>
    <div class="info"><div class="name"></div>
      <div class="meta">${m.w}×${m.h} · ${fmtNum(m.cells)} beads · ${m.colors} colors</div>
      <div class="bar"><div style="width:${Math.round((m.progress || 0) * 100)}%"></div></div></div>`;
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
    if (a === 'delete') {
      if (e.target.dataset.armed) {
        await store.del('L_' + m.id); await store.del('S_' + m.id);
        metas = metas.filter((x) => x !== m); await saveMetas(); renderLibrary();
      } else { e.target.dataset.armed = '1'; e.target.textContent = 'Tap again to delete'; }
    } else if (a === 'restart') {
      await store.del('S_' + m.id); m.progress = 0; m.done = false; await saveMetas(); renderLibrary();
      toast('Shuffled a fresh board');
    } else if (a === 'rename') {
      const v = prompt('Name', m.name);
      if (v && v.trim()) { m.name = v.trim().slice(0, 60); await saveMetas(); renderLibrary(); }
    }
  });
  card.addEventListener('click', () => openLevel(m));
  return card;
}

export function initLibrary() {
  // Tapping anywhere closes open card menus.
  document.addEventListener('click', () => document.querySelectorAll('.card .menu.open').forEach((x) => x.classList.remove('open')));
}
