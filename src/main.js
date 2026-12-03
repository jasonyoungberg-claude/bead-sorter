import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Renderer } from './renderer.js';
import { expandFiles, decodeBlob, imageToLevel } from './importer.js';
import { scramble } from './level.js';
import { Game, decodeHistory } from './game.js';
import { store, pack, unpack } from './storage.js';
import { sfx, unlockAudio, setSoundEnabled } from './audio.js';
import { haptic, setHapticsEnabled } from './haptics.js';
import { sampleLevels } from './samples.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');

// ---------------- settings ----------------
const settings = Object.assign({ sound: true, haptics: true, layout: 'clumpy' },
  (() => { try { return JSON.parse(localStorage.getItem('bs-settings') || '{}'); } catch { return {}; } })());
function applySettings() {
  setSoundEnabled(settings.sound); setHapticsEnabled(settings.haptics);
  $('optSound').checked = settings.sound; $('optHaptics').checked = settings.haptics; $('optLayout').value = settings.layout;
}
function saveSettings() { try { localStorage.setItem('bs-settings', JSON.stringify(settings)); } catch {} applySettings(); }

// ---------------- toast ----------------
let toastTimer = 0;
function toast(msg, ms = 2400) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------- library ----------------
let metas = [];
const saveMetas = () => store.putJSON('meta', metas);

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

async function addLevel(name, level) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let cells = 0;
  for (let i = 0; i < level.target.length; i++) if (level.target[i]) cells++;
  await store.putBytes('L_' + id, pack({ w: level.w, h: level.h }, { palette: level.palette, target: level.target }));
  const meta = { id, name, w: level.w, h: level.h, colors: level.palette.length / 3, cells, progress: 0, done: false,
    created: Date.now(), thumb: levelThumb(level) };
  metas.unshift(meta);
  await saveMetas();
  return meta;
}

function fmtNum(n) { return n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n); }

function renderLibrary() {
  const el = $('levels');
  el.innerHTML = '';
  if (!metas.length) {
    el.innerHTML = '<p class="hint">No pictures yet. Add some pixel art to start.</p>';
    return;
  }
  for (const m of metas) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="thumb"><img alt="" /></div>
      ${m.done ? '<div class="done">Done</div>' : ''}
      <button class="more" aria-label="Options"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg></button>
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
    el.appendChild(card);
  }
}
document.addEventListener('click', () => document.querySelectorAll('.card .menu.open').forEach((x) => x.classList.remove('open')));

let importing = false;
async function importFiles(files) {
  if (!files || !files.length) return;
  if (importing) { toast('Still importing…'); return; }
  importing = true;
  try {
    toast('Reading images…', 60000);
    const items = await expandFiles(files);
    if (!items.length) { toast('No images found'); return; }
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

// settings modal
$('settingsBtn').addEventListener('click', () => $('settings').classList.add('show'));
$('settingsClose').addEventListener('click', () => $('settings').classList.remove('show'));
$('settings').addEventListener('click', (e) => { if (e.target.id === 'settings') $('settings').classList.remove('show'); });
$('optSound').addEventListener('change', (e) => { settings.sound = e.target.checked; saveSettings(); });
$('optHaptics').addEventListener('change', (e) => { settings.haptics = e.target.checked; saveSettings(); });
$('optLayout').addEventListener('change', (e) => { settings.layout = e.target.value; saveSettings(); });

// ---------------- play state ----------------
let renderer = null;
const P = {
  game: null, level: null, meta: null, sel: null, palF: null,
  view: { tx: 0, ty: 0, scale: 10 }, minScale: 1, maxScale: 100,
  flights: [], sparkles: [], flash: null, pending: null, trayList: [],
  boardRect: { x: 0, y: 0, w: 1, h: 1 }, tray: null, t0: performance.now(),
  vel: null, viewAnim: null, findCursor: 0, seed: 0, dirtyFrame: true, raf: 0, winShown: false,
};
const now = () => (performance.now() - P.t0) / 1000;

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

async function openLevel(meta) {
  unlockAudio();
  try {
    const lb = await store.getBytes('L_' + meta.id);
    if (!lb) throw new Error('Level data missing');
    const L = unpack(lb);
    const level = { w: L.json.w, h: L.json.h, palette: L.arrays.palette, target: L.arrays.target };
    let st;
    const sb = await store.getBytes('S_' + meta.id);
    if (sb) {
      const S = unpack(sb);
      st = { ...S.json, beads: S.arrays.beads, tray: S.arrays.tray, undo: decodeHistory(S.arrays.undo), redo: decodeHistory(S.arrays.redo) };
    } else {
      const seed = (Math.random() * 2 ** 31) | 0;
      st = { ...scramble(level, seed, settings.layout), seed, moves: 0 };
    }
    if (!renderer) renderer = new Renderer(canvas);
    renderer.setLevel(level, st.beads);
    const game = new Game(level, st);
    Object.assign(P, { game, level, meta, sel: null, flights: [], sparkles: [], flash: null, seed: st.seed || 0,
      pending: new Uint32Array(game.n + 1), findCursor: 0, winShown: game.won, vel: null, viewAnim: null });
    const n = game.n;
    P.palF = new Float32Array(n * 3 + 3);
    for (let i = 0; i < n * 3; i++) P.palF[i + 3] = level.palette[i] / 255;
    $('levelName').textContent = meta.name;
    $('winPanel').classList.remove('show');
    showScreen('play');
    refreshTray();
    layout();
    fitView(false);
    updateHud();
    kick();
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 4000);
  }
}

function goMenu() {
  if (P.game) { saveNow(); }
  P.game = null;
  cancelAnimationFrame(P.raf); P.raf = 0;
  showScreen('menu');
  renderLibrary();
}
$('backBtn').addEventListener('click', goMenu);
$('winBack').addEventListener('click', goMenu);
$('winView').addEventListener('click', () => { $('winPanel').classList.remove('show'); fitView(true); });
$('winRestart').addEventListener('click', async () => {
  const m = P.meta;
  await store.del('S_' + m.id); m.progress = 0; m.done = false; await saveMetas();
  P.game = null; openLevel(m);
});

// ---------------- saving ----------------
let saveTimer = 0;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 700); }
function saveNow() {
  clearTimeout(saveTimer);
  const g = P.game;
  if (!g) return;
  const h = g.serializeHistory();
  const bytes = pack({ capacity: g.capacity, step: g.step, maxCap: g.maxCap, moves: g.moves, seed: P.seed },
    { beads: g.beads, tray: g.tray, undo: h.undo, redo: h.redo });
  const m = P.meta;
  m.progress = g.correctTotal / g.N; m.done = g.won; m.played = Date.now();
  store.putBytes('S_' + m.id, bytes).then(saveMetas).catch((e) => toast('Save failed: ' + e.message));
}
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
window.addEventListener('pagehide', saveNow);

// ---------------- layout & view ----------------
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;left:0;bottom:0;height:env(safe-area-inset-bottom,0px);width:1px;pointer-events:none;visibility:hidden';
document.body.appendChild(probe);

function trayShown() {
  const g = P.game;
  let extra = 0;
  if (g.doneColors < g.colorCount && g.capacity < g.maxCap) extra = Math.min(g.step, g.maxCap - g.capacity);
  return g.capacity + extra;
}

function layout() {
  if (!P.game) return;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const top = document.querySelector('.topbar').offsetHeight;
  const sb = probe.offsetHeight;
  const shown = trayShown();
  const maxH = Math.max(80, H * 0.24);
  let s = 42, cols, rows;
  for (;;) {
    cols = Math.max(1, Math.floor((W - 20) / s));
    rows = Math.ceil(shown / cols);
    if (rows * s <= maxH || s <= 14) break;
    s -= 2;
  }
  const labelH = 22, pad = 6;
  const trayH = labelH + rows * s + pad * 2 + sb;
  P.tray = { y: H - trayH, h: trayH, s, cols, rows, ox: (W - cols * s) / 2, oy: H - trayH + labelH + pad, shown };
  P.boardRect = { x: 0, y: top, w: W, h: Math.max(10, H - trayH - top) };
  $('trayLabel').style.top = (P.tray.y + 5) + 'px';
  $('selBadge').style.top = (P.tray.y + 3) + 'px';
  clampView();
  P.dirtyFrame = true;
}
window.addEventListener('resize', () => { layout(); kick(); });

function fitScale() {
  const r = P.boardRect, g = P.game;
  return Math.min((r.w - 16) / g.w, (r.h - 16) / g.h);
}
function fitView(animate) {
  const r = P.boardRect, g = P.game;
  const s = fitScale();
  P.minScale = Math.min(s * 0.6, 4);
  P.maxScale = Math.max(s * 1.5, 110);
  const to = { scale: s, tx: r.x + (r.w - g.w * s) / 2, ty: r.y + (r.h - g.h * s) / 2 };
  if (animate) P.viewAnim = { from: { ...P.view }, to, t0: now(), dur: 0.35 };
  else P.view = to;
  kick();
}
function clampView() {
  const v = P.view, r = P.boardRect, g = P.game;
  if (!g) return;
  const bw = g.w * v.scale, bh = g.h * v.scale, m = 60;
  v.tx = Math.min(r.x + r.w - Math.min(m, bw), Math.max(r.x + Math.min(m, bw) - bw, v.tx));
  v.ty = Math.min(r.y + r.h - Math.min(m, bh), Math.max(r.y + Math.min(m, bh) - bh, v.ty));
}
function zoomAt(x, y, factor) {
  const v = P.view;
  const ns = Math.min(P.maxScale, Math.max(P.minScale, v.scale * factor));
  const k = ns / v.scale;
  v.tx = x - (x - v.tx) * k; v.ty = y - (y - v.ty) * k; v.scale = ns;
  clampView(); kick();
}
function centerOnCell(i, minScale) {
  const g = P.game, r = P.boardRect;
  const x = i % g.w + 0.5, y = Math.floor(i / g.w) + 0.5;
  const s = Math.max(P.view.scale, Math.min(minScale, P.maxScale));
  P.viewAnim = { from: { ...P.view }, to: { scale: s, tx: r.x + r.w / 2 - x * s, ty: r.y + r.h / 2 - y * s }, t0: now(), dur: 0.4 };
  kick();
}

// ---------------- tray model ----------------
function refreshTray() {
  const g = P.game;
  const list = [];
  for (let c = 1; c <= g.n; c++) if (g.tray[c]) list.push([c, g.tray[c]]);
  P.trayList = list;
}
// slot index of (color, ordinal) for a given list
function slotOf(list, c, ord) {
  let k = 0;
  for (const [cc, cnt] of list) { if (cc === c) return k + ord; k += cnt; }
  return k + ord;
}
function slotPos(k) {
  const t = P.tray;
  return { x: t.ox + (k % t.cols) * t.s + t.s / 2, y: t.oy + Math.floor(k / t.cols) * t.s + t.s / 2 };
}
function slotAt(x, y) {
  const t = P.tray;
  const col = Math.floor((x - t.ox) / t.s), row = Math.floor((y - t.oy) / t.s);
  if (col < 0 || col >= t.cols || row < 0 || row >= t.rows) return -1;
  return row * t.cols + col;
}
function slotColor(k) {
  let acc = 0;
  for (const [c, cnt] of P.trayList) { if (k < acc + cnt) return { c, ord: k - acc }; acc += cnt; }
  return null;
}

// ---------------- selection ----------------
function setSel(sel) {
  const r = renderer, old = P.sel;
  if (old && old.src === 'board') for (const i of old.cells) r.setFlag(i, 0);
  P.sel = sel;
  if (sel && sel.src === 'board') for (const i of sel.cells) r.setFlag(i, 1);
  updateHud();
  kick();
}
function selHas(i) { return P.sel && P.sel.src === 'board' && renderer.flags[i] === 1; }

// ---------------- moves & animation ----------------
function cellCenter(i) { const w = P.game.w; return { x: i % w + 0.5, y: Math.floor(i / w) + 0.5 }; }
function boardToScreen(bx, by) { const v = P.view; return { x: v.tx + bx * v.scale, y: v.ty + by * v.scale }; }

/** Animate a move. res = result from game (rec, from, to); trayFromFirst picks which tray ordinals leave. */
function animateMove(res, oldList, trayFromFirst) {
  const g = P.game, r = renderer, { rec, from, to } = res;
  const c = rec.c, k = rec.k;
  const t = now();
  const many = k > 2500;
  const stagger = Math.min(0.03, 0.55 / Math.max(1, k));
  const delays = [];
  let srcTrayStart = 0;
  if (!from) {
    const oldCount = (oldList.find((e) => e[0] === c) || [c, 0])[1];
    srcTrayStart = trayFromFirst ? 0 : oldCount - k;
  }
  const newCount = g.tray[c];
  let lastArrival = t, lastCell = -1;
  for (let i = 0; i < k; i++) {
    const delay = i * stagger;
    let src;
    if (from) { const cc = cellCenter(from[i]); src = { kind: 'b', x: cc.x, y: cc.y }; r.setBead(from[i], 0); r.setFlag(from[i], 0); r.setArrival(from[i], 0); }
    else { const p = slotPos(slotOf(oldList, c, srcTrayStart + i)); src = { kind: 's', x: p.x, y: p.y }; }
    let dst;
    if (to) { const cc = cellCenter(to[i]); dst = { kind: 'b', x: cc.x, y: cc.y, i: to[i] }; }
    else dst = { kind: 't', ord: newCount - k + i };
    const sp = src.kind === 'b' ? boardToScreen(src.x, src.y) : src;
    const dp = dst.kind === 'b' ? boardToScreen(dst.x, dst.y) : slotPos(slotOf(P.trayList, c, dst.ord));
    const dist = Math.hypot(dp.x - sp.x, dp.y - sp.y);
    const dur = many ? 0.25 : 0.26 + 0.16 * Math.min(1, dist / 500);
    const arrive = t + delay + dur;
    if (to) { r.setBead(to[i], c); r.setArrival(to[i], arrive); lastCell = to[i]; }
    else P.pending[c]++;
    if (arrive > lastArrival) lastArrival = arrive;
    delays.push(delay + dur);
    if (!many || i < 400) P.flights.push({ c, src, dst, t0: t + delay, dur });
    else if (!to) P.pending[c]--; // no sprite: tray bead just appears
  }
  sfx.land(delays, !to);
  haptic.ticks(delays);
  return { lastArrival, lastCell };
}

function afterMove(res, oldList, opts = {}) {
  const g = P.game;
  refreshTray();
  if (opts.unlockedLayout || res.unlocked) layout();
  const { lastArrival, lastCell } = animateMove(res, oldList, opts.trayFromFirst);
  const delayMs = Math.max(0, (lastArrival - now()) * 1000);
  if (res.completed) {
    const c = res.rec.c;
    const cc = lastCell >= 0 ? cellCenter(lastCell) : { x: g.w / 2, y: g.h / 2 };
    setTimeout(() => {
      if (P.game !== g) return;
      if (g.won) celebrateWin(cc);
      else {
        startFlash(c, cc);
        sfx.complete(); haptic.success();
        if (res.unlocked > 0) {
          sfx.unlock();
          const lbl = $('trayLabel'); lbl.classList.add('flash'); setTimeout(() => lbl.classList.remove('flash'), 1200);
          for (let k = g.capacity - res.unlocked; k < g.capacity; k++) burst(slotPos(k), P.palF.subarray(c * 3, c * 3 + 3), 6);
          toast(`Color complete! +${res.unlocked} tray slots`, 1800);
        } else toast('Color complete!', 1400);
      }
    }, delayMs);
  }
  if (res.unlocked < 0) layout();
  updateHud();
  scheduleSave();
  kick();
}

function startFlash(color, at) {
  const g = P.game, D = Math.max(g.w, g.h);
  P.flash = { color, x: at.x, y: at.y, r: 0, w: Math.max(1.5, D * 0.07), t0: now(), speed: Math.max(14, D * 1.5), end: D * 1.5 };
}
function burst(p, rgb, n) {
  const t = now();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 120;
    P.sparkles.push({ x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, t0: t, life: 0.6 + Math.random() * 0.4,
      r: 4 + Math.random() * 5, rgb: [rgb[0], rgb[1], rgb[2]] });
  }
}
function celebrateWin(at) {
  const g = P.game;
  startFlash(-1, at);
  P.flash.speed *= 0.8;
  sfx.win(); haptic.success();
  setTimeout(() => haptic.success(), 300);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  for (let i = 0; i < 70; i++) {
    const c = 1 + Math.floor(Math.random() * g.n);
    burst({ x: Math.random() * W, y: H * (0.15 + Math.random() * 0.5) }, P.palF.subarray(c * 3, c * 3 + 3), 1);
  }
  P.meta.done = true; P.meta.progress = 1; saveNow();
  setTimeout(() => {
    if (P.game !== g) return;
    $('winStats').textContent = `${g.w}×${g.h} · ${g.N.toLocaleString()} beads · ${g.moves.toLocaleString()} moves`;
    $('winPanel').classList.add('show');
  }, 1400);
}

function doUndo(redo = false) {
  const g = P.game;
  if (!g) return;
  const oldList = P.trayList;
  setSel(null);
  const res = redo ? g.redo() : g.undo();
  if (!res) return;
  sfx.undo();
  haptic.tap();
  $('winPanel').classList.remove('show');
  afterMove(res, oldList, { trayFromFirst: false });
}
$('undoBtn').addEventListener('click', () => { unlockAudio(); doUndo(false); });
$('redoBtn').addEventListener('click', () => { unlockAudio(); doUndo(true); });
$('fitBtn').addEventListener('click', () => fitView(true));
$('findBtn').addEventListener('click', () => {
  const g = P.game;
  if (!g || !P.sel) return;
  const i = g.findEmpty(P.sel.color, P.findCursor);
  if (i < 0) { toast('No empty holes for this color'); return; }
  P.findCursor = i + 1;
  centerOnCell(i, 28);
});
window.addEventListener('keydown', (e) => {
  if (!P.game) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); doUndo(e.shiftKey); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doUndo(true); }
  else if (k === 'escape') setSel(null);
  else if (k === '0') fitView(true);
});

function updateHud() {
  const g = P.game;
  if (!g) return;
  const pct = g.correctTotal / g.N;
  $('progressFill').style.width = (pct * 100).toFixed(1) + '%';
  $('progressText').textContent = pct >= 1 ? '100%' : Math.min(99, Math.floor(pct * 100)) + '%';
  $('undoBtn').disabled = !g.undoStack.length;
  $('redoBtn').disabled = !g.redoStack.length;
  $('findBtn').disabled = !P.sel;
  const lbl = $('trayLabel');
  lbl.textContent = `Tray ${g.trayCount} / ${g.capacity}` + (g.doneColors < g.colorCount ? ` · ${g.doneColors}/${g.colorCount} colors done` : '');
  lbl.classList.toggle('full', g.trayCount >= g.capacity);
  const badge = $('selBadge');
  const n = g.selCount(P.sel);
  badge.textContent = n ? `${n.toLocaleString()} selected` : '';
  badge.classList.toggle('show', n > 0);
}

// ---------------- input ----------------
function errorFx() { sfx.error(); haptic.error(); }

function handleTap(x, y, long) {
  const g = P.game;
  if (!g) return;
  unlockAudio();
  if (y >= P.tray.y) return tapTray(x, y, long);
  if (y < P.boardRect.y) return;
  const v = P.view;
  const bx = Math.floor((x - v.tx) / v.scale), by = Math.floor((y - v.ty) / v.scale);
  if (bx < 0 || by < 0 || bx >= g.w || by >= g.h || !g.target[by * g.w + bx]) {
    if (P.sel) { setSel(null); sfx.deselect(); }
    return;
  }
  const i = by * g.w + bx;
  const b = g.beads[i];
  if (b) {
    if (g.isLocked(i)) { if (P.sel) { setSel(null); sfx.deselect(); } return; }
    if (!long && selHas(i)) { setSel(null); sfx.deselect(); return; }
    const sel = g.selectBoard(i, long);
    setSel(sel);
    sfx.select(sel.cells.length);
    if (!long) haptic.tap();
    return;
  }
  // empty hole
  if (!P.sel) return;
  if (g.target[i] !== P.sel.color) { errorFx(); return; }
  const sel = P.sel, oldList = P.trayList;
  const res = g.moveToBoard(sel, i, long);
  if (!res) return;
  // remaining selection
  let rest = null;
  if (sel.src === 'board') {
    const left = sel.cells.slice(res.rec.k).filter((j) => g.beads[j] === sel.color && !g.isLocked(j));
    if (left.length) rest = { ...sel, cells: Int32Array.from(left) };
  } else {
    const left = Math.min(sel.count - res.rec.k, g.tray[sel.color]);
    if (left > 0) rest = { ...sel, count: left };
  }
  if (sel.src === 'board') for (const j of sel.cells) renderer.setFlag(j, 0);
  P.sel = null;
  afterMove(res, oldList, { trayFromFirst: true });
  setSel(rest);
}

function tapTray(x, y, long) {
  const g = P.game;
  if (P.sel && P.sel.src === 'board') {
    const sel = P.sel, oldList = P.trayList;
    const res = g.moveToTray(sel, long);
    if (!res) return;
    if (res.full) {
      errorFx();
      toast(g.capacity < g.maxCap ? 'Tray is full. Finish a color to unlock more slots' : 'Tray is full', 2000);
      return;
    }
    for (const j of sel.cells) renderer.setFlag(j, 0);
    P.sel = null;
    const left = sel.cells.slice(res.rec.k);
    afterMove(res, oldList, {});
    setSel(left.length ? { ...sel, cells: left } : null);
    return;
  }
  const k = slotAt(x, y);
  const hit = k >= 0 && k < g.trayCount ? slotColor(k) : null;
  if (!hit) { if (P.sel) { setSel(null); sfx.deselect(); } return; }
  if (!long && P.sel && P.sel.src === 'tray' && P.sel.color === hit.c) { setSel(null); sfx.deselect(); return; }
  const sel = g.selectTray(hit.c, long);
  setSel(sel);
  sfx.select(sel.count);
  if (!long) haptic.tap();
}

const pointers = new Map();
let gest = null;
const LONG_MS = 420, MOVE_TOL = 9;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  P.vel = null; P.viewAnim = null;
  if (pointers.size === 1) {
    gest = { type: 'tap', sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0, long: false };
    gest.timer = setTimeout(() => {
      if (gest && gest.type === 'tap') { gest.long = true; haptic.long(); handleTap(gest.sx, gest.sy, true); }
    }, LONG_MS);
  } else if (pointers.size === 2) {
    if (gest) clearTimeout(gest.timer);
    const [a, b] = [...pointers.values()];
    gest = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...P.view } };
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p || !gest) return;
  p.x = e.clientX; p.y = e.clientY;
  if (gest.type === 'tap' && !gest.long && Math.hypot(e.clientX - gest.sx, e.clientY - gest.sy) > MOVE_TOL && gest.sy < P.tray.y) {
    clearTimeout(gest.timer); gest.type = 'pan';
  }
  if (gest.type === 'pan') {
    const dx = e.clientX - gest.lx, dy = e.clientY - gest.ly, t = performance.now(), dt = Math.max(1, t - gest.lt) / 1000;
    P.view.tx += dx; P.view.ty += dy; clampView();
    gest.vx = gest.vx * 0.6 + (dx / dt) * 0.4; gest.vy = gest.vy * 0.6 + (dy / dt) * 0.4;
    gest.lx = e.clientX; gest.ly = e.clientY; gest.lt = t;
    kick();
  } else if (gest.type === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const v0 = gest.v0;
    const ns = Math.min(P.maxScale, Math.max(P.minScale, v0.scale * d / gest.d0));
    const bx = (gest.m0.x - v0.tx) / v0.scale, by = (gest.m0.y - v0.ty) / v0.scale;
    P.view = { scale: ns, tx: m.x - bx * ns, ty: m.y - by * ns };
    clampView(); kick();
  }
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (!gest) return;
  if (gest.type === 'tap') {
    clearTimeout(gest.timer);
    if (!gest.long && e.type === 'pointerup') handleTap(gest.sx, gest.sy, false);
    gest = null;
  } else if (gest.type === 'pan') {
    if (performance.now() - gest.lt < 80 && Math.hypot(gest.vx, gest.vy) > 150) P.vel = { vx: gest.vx, vy: gest.vy };
    gest = null; kick();
  } else if (gest.type === 'pinch') {
    if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      gest = { type: 'pan', lx: p.x, ly: p.y, lt: performance.now(), vx: 0, vy: 0 };
    } else if (pointers.size === 0) gest = null;
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!P.game) return;
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if (e.ctrlKey || Math.abs(dy) >= 40 || !e.deltaX) zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)));
  else { P.view.tx -= e.deltaX; P.view.ty -= dy; clampView(); kick(); }
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- frame loop ----------------
let lastFrame = 0;
function kick() { P.dirtyFrame = true; if (!P.raf && P.game) P.raf = requestAnimationFrame(frame); }
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

function frame(ts) {
  P.raf = 0;
  const g = P.game;
  if (!g) return;
  const t = now();
  const dt = Math.min(0.05, lastFrame ? (ts - lastFrame) / 1000 : 0.016);
  lastFrame = ts;
  // view animation / inertia
  if (P.viewAnim) {
    const a = P.viewAnim, p = Math.min(1, (t - a.t0) / a.dur), e = ease(p);
    P.view = { scale: a.from.scale + (a.to.scale - a.from.scale) * e, tx: a.from.tx + (a.to.tx - a.from.tx) * e, ty: a.from.ty + (a.to.ty - a.from.ty) * e };
    if (p >= 1) { P.viewAnim = null; clampView(); }
  } else if (P.vel) {
    P.view.tx += P.vel.vx * dt; P.view.ty += P.vel.vy * dt; clampView();
    const f = Math.exp(-dt * 5); P.vel.vx *= f; P.vel.vy *= f;
    if (Math.hypot(P.vel.vx, P.vel.vy) < 10) P.vel = null;
  }
  if (P.flash) {
    P.flash.r = (t - P.flash.t0) * P.flash.speed;
    if (P.flash.r > P.flash.end + P.flash.w * 3) P.flash = null;
  }
  const r = renderer, v = P.view, tr = P.tray, pal = P.palF;
  r.beginSprites();
  // tray slots + beads
  const selTray = P.sel && P.sel.src === 'tray' ? P.sel : null;
  const boardSel = P.sel && P.sel.src === 'board';
  const rad = tr.s / 2;
  let k = 0;
  for (const [c, cnt] of P.trayList) {
    const hiddenFrom = cnt - P.pending[c];
    for (let o = 0; o < cnt; o++, k++) {
      const p = slotPos(k);
      if (o >= hiddenFrom) { r.sprite(p.x, p.y, rad, [0, 0, 0], 1, boardSel ? 1 : 0); continue; }
      const sel = selTray && selTray.color === c && o < selTray.count ? 1 : 0;
      r.sprite(p.x, p.y, rad, pal.subarray(c * 3, c * 3 + 3), 0, sel);
    }
  }
  for (; k < tr.shown; k++) {
    const p = slotPos(k);
    r.sprite(p.x, p.y, rad, [0, 0, 0], k < g.capacity ? 1 : 2, boardSel && k < g.capacity ? 1 : 0);
  }
  // flights
  const keep = [];
  for (const f of P.flights) {
    const p = (t - f.t0) / f.dur;
    if (p >= 1) { if (f.dst.kind === 't') P.pending[f.c] = Math.max(0, P.pending[f.c] - 1); continue; }
    keep.push(f);
    const sp = f.src.kind === 'b' ? boardToScreen(f.src.x, f.src.y) : f.src;
    const sr = f.src.kind === 'b' ? v.scale / 2 : rad;
    const dp = f.dst.kind === 'b' ? boardToScreen(f.dst.x, f.dst.y) : slotPos(slotOf(P.trayList, f.c, f.dst.ord));
    const dr = f.dst.kind === 'b' ? v.scale / 2 : rad;
    const q = Math.max(0, p), e = ease(q);
    const dist = Math.hypot(dp.x - sp.x, dp.y - sp.y);
    const lift = Math.sin(Math.PI * q) * Math.min(70, dist * 0.22);
    const rr = Math.max(2.5, sr + (dr - sr) * e) * (1 + 0.28 * Math.sin(Math.PI * q));
    r.sprite(sp.x + (dp.x - sp.x) * e, sp.y + (dp.y - sp.y) * e - lift, rr, pal.subarray(f.c * 3, f.c * 3 + 3), 0, 0);
  }
  P.flights = keep;
  // sparkles
  const sk = [];
  for (const s of P.sparkles) {
    const a = (t - s.t0) / s.life;
    if (a >= 1) continue;
    sk.push(s);
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 260 * dt;
    r.sprite(s.x, s.y, s.r * (1 - a * 0.5), s.rgb, 3, 0, 1 - a);
  }
  P.sparkles = sk;
  r.draw({ view: v, boardRect: P.boardRect, trayRect: tr, time: t, selColor: P.sel ? P.sel.color : 0, flash: P.flash });
  P.dirtyFrame = false;
  // keep animating while something moves
  const anim = P.flights.length || P.sparkles.length || P.flash || P.sel || P.viewAnim || P.vel || hasPendingArrivals(t) || boardSel;
  if (anim || P.dirtyFrame) kick();
}
let arrivalsUntil = 0;
function hasPendingArrivals(t) { return t < arrivalsUntil; }
// track board pop animations (they finish ~0.3s after arrival)
const _setArrival = Renderer.prototype.setArrival;
Renderer.prototype.setArrival = function (i, tt) { if (tt + 0.35 > arrivalsUntil) arrivalsUntil = tt + 0.35; _setArrival.call(this, i, tt); };

// Android back button
if (Capacitor.isNativePlatform()) {
  CapApp.addListener('backButton', () => {
    if ($('settings').classList.contains('show')) $('settings').classList.remove('show');
    else if (P.game) goMenu();
    else CapApp.exitApp();
  });
  CapApp.addListener('pause', saveNow);
}

// ---------------- boot ----------------
(async function boot() {
  applySettings();
  await store.init();
  metas = (await store.getJSON('meta')) || null;
  if (!metas) {
    metas = [];
    const samples = sampleLevels().reverse();
    for (const s of samples) await addLevel(s.name, s.level);
  }
  renderLibrary();
  window.__bs = { P, store, importFiles, openLevel, get metas() { return metas; } }; // handy for debugging
})();
