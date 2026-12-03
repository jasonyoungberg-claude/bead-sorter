// Import editor screen: adjust the grid, remove the background and reduce colors before adding pictures, one after
// another for bulk imports. The steps are core/import-pipeline.js; this module draws the preview and wires controls.
import { $, toast, showScreen } from './dom.js';
import { addLevel, renderLibrary } from './library.js';
import { addPictures } from './import.js';
import { settings, saveSettings } from './settings.js';
import { decodeBlob } from '../platform/image-files.js';
import { autoSettings, applyBackground, applyColors, PIXELS } from '../core/import-pipeline.js';
import { sampleGrid } from '../core/grid-fit.js';
import { buildLevel } from '../core/pixel-art.js';
import { colorDistance } from '../core/palette-reduce.js';

const MAX_SLIDER = 128; // the max-colors slider tops out here ("All" past it)

/** Editor state: the queue, the current picture, its settings, cached step results and the view transform. */
const E = {
  open: false, queue: [], qi: 0, added: 0, touched: { bg: false, colors: false },
  name: '', w: 0, h: 0, px: null, src: null, auto: null, s: null, square: true,
  sampled: null, cut: null, col: null, level: null, error: '',
  dirty: 0, // first step that must rerun: 0 grid, 1 background, 2 colors, 3 nothing
  view: { s: 1, tx: 0, ty: 0 }, mode: 'source', tab: 'grid', raf: 0, over: null, beads: null, busy: false,
};

const round2 = (v) => Math.round(v * 100) / 100;
const hex = (c) => '#' + [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

export const isImporterOpen = () => E.open;

/** Leave the editor. Pictures already added stay; the rest of a bulk import is dropped. */
export function closeImporter() {
  if (!E.open) return;
  E.open = false;
  E.px = E.src = E.sampled = E.cut = E.col = E.level = E.over = E.beads = null;
  E.queue = [];
  showScreen('menu');
  if (E.added) renderLibrary();
}

/** Open the editor for pictures ([{name, blob}]), shown one at a time. */
export async function openImporter(items) {
  E.queue = items; E.qi = 0; E.added = 0; E.touched = { bg: false, colors: false };
  E.open = true; E.mode = 'source';
  $('importer').classList.toggle('bulk', items.length > 1);
  setAdvanced(!!settings.importAdvanced);
  setTab('grid');
  setMode('source');
  showScreen('importer');
  resize();
  await show(0);
}

/** Decode and show queue item i (skipping ones that fail), or finish when the queue is done. */
async function show(i) {
  for (; i < E.queue.length; i++) {
    const it = E.queue[i];
    try {
      const { w, h, data } = await decodeBlob(it.blob);
      if (!E.open) return;
      E.qi = i;
      load(it.name, w, h, data);
      return;
    } catch (e) { toast(`${it.name}: ${e.message || e}`, 3500); }
  }
  finish();
}

function load(name, w, h, data) {
  E.name = name; E.w = w; E.h = h;
  E.px = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + w * h * 4));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(E.px.buffer), w, h), 0, 0);
  E.src = cv;
  E.auto = autoSettings(w, h, E.px, carried());
  E.s = structuredClone(E.auto.settings);
  E.square = E.s.grid.px === E.s.grid.py;
  $('impName').value = name;
  const n = E.queue.length, left = n - E.qi;
  $('impQueueText').textContent = `Picture ${E.qi + 1} of ${n}` + (E.added ? ` · ${E.added} added` : '');
  $('impAddRest').textContent = left > 1 ? `Add all ${left}` : 'Add';
  $('impAdd').textContent = left > 1 ? 'Add · next' : 'Add';
  fitView();
  invalidate(0);
}

/** Choices the player made on earlier pictures of a bulk import, carried over to the next ones. */
function carried() {
  if (!E.s) return null;
  return { bg: E.touched.bg ? { ...E.s.bg } : null, colors: E.touched.colors ? { ...E.s.colors } : null };
}

function finish() {
  const n = E.added;
  closeImporter();
  if (n > 1) toast(`Added ${n} pictures`, 3000);
}

async function next() {
  E.dirty = 3;
  if (E.qi + 1 < E.queue.length) await show(E.qi + 1);
  else finish();
}

// ---- Pipeline (cached per step) ----

function invalidate(step) {
  E.dirty = Math.min(E.dirty, step);
  if (!E.raf) E.raf = requestAnimationFrame(() => { E.raf = 0; if (E.open && E.px) { run(); syncControls(); draw(); } });
}

function run() {
  if (E.dirty >= 3) return;
  try {
    E.error = '';
    if (E.dirty <= 0) E.sampled = sampleGrid(E.w, E.h, E.px, E.s.grid);
    if (E.dirty <= 1) { E.cut = applyBackground(E.sampled, E.s.bg); E.over = null; }
    if (E.dirty <= 2) {
      E.col = applyColors(E.cut.cells, E.s.colors);
      E.level = buildLevel(E.cut.W, E.cut.H, E.col.cells);
      E.beads = null;
    }
  } catch (e) { E.error = e.message || String(e); E.level = null; E.beads = null; }
  E.dirty = 3;
}

// ---- Controls ----

function setAdvanced(on) {
  $('impPanel').classList.toggle('advanced', on);
  if (settings.importAdvanced !== on) { settings.importAdvanced = on; saveSettings(); }
  updatePicking();
}

function setTab(t) {
  E.tab = t;
  document.querySelectorAll('#impTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.imp-tab').forEach((d) => d.classList.toggle('show', d.dataset.t === t));
  updatePicking();
}

/** Taps on the picture pick background colors on the Background tab, or in simple mode once removal is on. */
const picking = () => (settings.importAdvanced ? E.tab === 'bg' : !!(E.s && E.s.bg.mode !== 'off'));
function updatePicking() { $('impStage').classList.toggle('picking', picking()); }

function setMode(m) {
  E.mode = m;
  document.querySelectorAll('#impView button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
  draw();
}

function seg(id, attr, value) {
  document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === value));
}

const sameGrid = (a, b) => a.px === b.px && a.py === b.py && a.ox === b.ox && a.oy === b.oy;

function syncControls() {
  const g = E.s.grid, d = E.auto.detect;
  const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  set('impPx', round2(g.px)); set('impPy', round2(g.py)); set('impOx', round2(g.ox)); set('impOy', round2(g.oy));
  $('impSquare').checked = E.square;
  $('impPy').disabled = E.square;
  $('impPy').closest('.stepper').querySelectorAll('button').forEach((b) => { b.disabled = E.square; });
  if (E.sampled) { set('impCols', E.sampled.W); set('impRows', E.sampled.H); }
  const isAuto = sameGrid(g, d.grid), isPixels = sameGrid(g, PIXELS);
  seg('impGridSeg', 'g', isAuto && d.how !== 'pixels' ? 'auto' : isPixels ? 'pixels' : '');
  let info;
  if (!isAuto) info = isPixels ? 'Off: every pixel becomes a bead.' : 'Grid set by hand.';
  else if (d.how === 'exact') info = `Found a clean ${g.px === g.py ? g.px + '×' : g.px + '×' + g.py} upscale.`;
  else if (d.how === 'fit') info = `Found a ${round2(g.px)} × ${round2(g.py)} px grid in a blurry or compressed picture.`;
  else info = 'No upscale found: every pixel becomes a bead.';
  document.querySelectorAll('.imp-grid-info').forEach((el) => { el.textContent = info; });

  $('impBgOn').checked = E.s.bg.mode !== 'off';
  seg('impBgMode', 'm', E.s.bg.mode);
  $('impBgTol').value = E.s.bg.tol; $('impBgTolV').textContent = E.s.bg.tol;
  const chips = $('impBgColors');
  chips.innerHTML = '';
  for (const c of E.s.bg.colors) {
    const b = document.createElement('button');
    b.className = 'chip'; b.style.background = hex(c); b.title = 'Remove ' + hex(c);
    b.innerHTML = '<svg viewBox="0 0 24 24" data-lucide="x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    b.addEventListener('click', () => { E.touched.bg = true; E.s.bg.colors = E.s.bg.colors.filter((x) => x !== c); invalidate(1); });
    chips.appendChild(b);
  }
  if (!E.s.bg.colors.length) chips.innerHTML = '<span class="small">No colors picked yet</span>';
  updatePicking();

  // Max colors: 2 … min(colors, 128), and one notch past 128 for "All" on very colorful pictures
  const src = E.col ? E.col.sourceColors : 0;
  document.querySelectorAll('.imp-max').forEach((mx) => {
    mx.max = src > MAX_SLIDER ? MAX_SLIDER + 1 : Math.max(2, src);
    mx.disabled = src <= 2;
    if (document.activeElement !== mx) mx.value = E.s.colors.max || mx.max;
  });
  document.querySelectorAll('.imp-max-v').forEach((el) => { el.textContent = E.s.colors.max || 'All'; });
  $('impRare').value = E.s.colors.rare || 0;
  $('impRareV').textContent = E.s.colors.rare ? `<${E.s.colors.rare}%` : 'Off';
  $('impMerge').value = E.s.colors.merge;
  $('impMergeV').textContent = E.s.colors.merge ? E.s.colors.merge : 'Off';
  seg('impPick', 'p', E.s.colors.pick);
  const pal = $('impPalette');
  pal.innerHTML = '';
  if (E.level) {
    const n = E.level.palette.length / 3;
    for (let i = 0; i < Math.min(n, 96); i++) {
      const s = document.createElement('span');
      s.className = 'chip';
      s.style.background = `rgb(${E.level.palette[i * 3]},${E.level.palette[i * 3 + 1]},${E.level.palette[i * 3 + 2]})`;
      pal.appendChild(s);
    }
    if (n > 96) pal.insertAdjacentHTML('beforeend', `<span class="small">+${n - 96} more</span>`);
  }

  let beads = 0;
  if (E.level) for (let i = 0; i < E.level.target.length; i++) if (E.level.target[i]) beads++;
  $('impStats').textContent = E.error || (E.level ? `${E.level.w}×${E.level.h} · ${beads.toLocaleString()} beads · ` +
    `${E.level.palette.length / 3} colors` : '');
  $('impStats').classList.toggle('error', !!E.error);
  $('impAdd').disabled = $('impAddRest').disabled = !E.level || E.busy;
}

function setGrid(patch) {
  const g = E.s.grid;
  Object.assign(g, patch);
  const maxP = Math.max(1, Math.min(E.w, E.h));
  g.px = round2(Math.min(maxP, Math.max(1, g.px || 1))); g.py = round2(Math.min(maxP, Math.max(1, g.py || 1)));
  g.ox = round2((((g.ox || 0) % g.px) + g.px) % g.px); g.oy = round2((((g.oy || 0) % g.py) + g.py) % g.py);
  if (g.ox >= g.px) g.ox = 0;
  if (g.oy >= g.py) g.oy = 0;
  invalidate(0);
}

function setBg(patch) { E.touched.bg = true; Object.assign(E.s.bg, patch); invalidate(1); }
function setColors(patch) { E.touched.colors = true; Object.assign(E.s.colors, patch); invalidate(2); }

function numberField(id, apply) {
  const el = $(id);
  el.addEventListener('change', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) apply(v); else syncControls(); });
  el.closest('.stepper')?.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    apply(round2((parseFloat(el.value) || 0) + Number(b.dataset.d)));
  }));
}

/** Toggle the color of the cell under a source-pixel position in the background list. */
function pickAt(sx, sy) {
  const sm = E.sampled;
  if (!sm || sx < 0 || sy < 0 || sx >= E.w || sy >= E.h) return;
  const find = (spans, v) => { for (let i = 0; i < spans.length; i += 2) if (v < spans[i + 1]) return i / 2; return spans.length / 2 - 1; };
  const p = sm.cells[find(sm.ys, sy) * sm.W + find(sm.xs, sx)];
  if ((p >>> 24) < 128) return;
  const c = p & 0xffffff, bg = E.s.bg;
  const hit = bg.colors.find((x) => colorDistance(x, c) <= Math.max(bg.tol, 1));
  if (hit !== undefined) setBg({ colors: bg.colors.filter((x) => x !== hit) });
  else setBg({ colors: [...bg.colors, c], mode: bg.mode === 'off' ? 'edges' : bg.mode });
}

async function add() {
  if (!E.level || E.busy) return;
  const name = $('impName').value.trim().slice(0, 60) || E.name;
  E.busy = true; $('impAdd').disabled = true;
  try {
    const meta = await addLevel(name, E.level);
    E.added++;
    if (E.queue.length === 1) toast(`Added “${meta.name}” · ${meta.w}×${meta.h}, ${meta.colors} colors`, 3500);
    E.busy = false;
    await next();
  } catch (e) { E.busy = false; toast('Could not save: ' + (e.message || e), 4000); syncControls(); }
}

/** Bulk: add this picture as shown and the rest with automatic grids plus the choices made here. */
async function addRest() {
  if (!E.level || E.busy) return;
  E.busy = true; syncControls();
  try {
    await addLevel($('impName').value.trim().slice(0, 60) || E.name, E.level);
    E.added++;
    const rest = E.queue.slice(E.qi + 1), prefs = carried(), before = E.added;
    closeImporter();
    if (rest.length) await addPictures(rest, prefs, { before });
    else toast(`Added ${before} pictures`, 3000);
  } catch (e) { toast('Could not save: ' + (e.message || e), 4000); }
  E.busy = false;
}

// ---- Preview ----

/** Match the canvas buffer to its on-screen size (so it never stretches), keeping the view centered. */
function resize() {
  const cv = $('impCanvas'), dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (E.size && (E.size.W !== W || E.size.H !== H)) { E.view.tx += (W - E.size.W) / 2; E.view.ty += (H - E.size.H) / 2; }
  E.size = { W, H };
  cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
}

function fitView() {
  const cv = $('impCanvas'), W = cv.clientWidth, H = cv.clientHeight;
  const s = Math.min((W - 24) / E.w, (H - 96) / E.h);
  E.view = { s: Math.max(0.01, s), tx: (W - E.w * s) / 2, ty: (H - E.h * s) / 2 };
}

/** Where the cell grid starts if every cell were whole (edge cells can be cut off by the image border). */
function gridOrigin(spans, p) {
  return spans.length >= 4 && spans[0] === 0 && spans[1] - spans[0] < p - 1e-6 ? spans[1] - p : spans[0];
}

/** Draw a W×H RGBA picture of the cells into a canvas (cached until the step reruns). */
function cellCanvas(W, H, fill) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H);
  fill(new Uint32Array(img.data.buffer));
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** Beads as circles, only the cells on screen (used once cells are big enough to see). */
function drawBeads(ctx, L, bx, by, g) {
  const cv = $('impCanvas'), { s, tx, ty } = E.view;
  const c0 = Math.max(0, Math.floor((-tx / s - bx) / g.px)), c1 = Math.min(L.w - 1, Math.floor(((cv.clientWidth - tx) / s - bx) / g.px));
  const r0 = Math.max(0, Math.floor((-ty / s - by) / g.py)), r1 = Math.min(L.h - 1, Math.floor(((cv.clientHeight - ty) / s - by) / g.py));
  const rad = Math.min(g.px, g.py) * 0.42, css = [];
  for (let i = 0; i < L.palette.length / 3; i++) css.push(`rgb(${L.palette[i * 3]},${L.palette[i * 3 + 1]},${L.palette[i * 3 + 2]})`);
  for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) {
    const t = L.target[y * L.w + x], cx = bx + (x + 0.5) * g.px, cy = by + (y + 0.5) * g.py;
    if (!t) continue; // gaps stay empty
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = css[t - 1]; ctx.fill();
  }
}

function draw() {
  if (!E.open || !E.px) return;
  const cv = $('impCanvas'), ctx = cv.getContext('2d'), dpr = cv.width / Math.max(1, cv.clientWidth);
  const { s, tx, ty } = E.view, g = E.s.grid, sm = E.sampled;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty);
  ctx.imageSmoothingEnabled = false;
  if (!sm) return;
  const x0 = gridOrigin(sm.xs, g.px), y0 = gridOrigin(sm.ys, g.py);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, E.w, E.h); ctx.clip();
  if (E.mode === 'source') {
    ctx.drawImage(E.src, 0, 0);
    if (E.cut && E.s.bg.mode !== 'off') {
      // Shade removed cells
      if (!E.over) {
        const { W, H } = sm, cut = E.cut;
        E.over = cellCanvas(W, H, (o) => {
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const cx = x - cut.x0, cy = y - cut.y0;
            const kept = cx >= 0 && cy >= 0 && cx < cut.W && cy < cut.H && (cut.cells[cy * cut.W + cx] >>> 24) >= 128;
            if (!kept && (sm.cells[y * W + x] >>> 24) >= 128) o[y * W + x] = 0xc8141016;
          }
        });
      }
      ctx.drawImage(E.over, x0, y0, sm.W * g.px, sm.H * g.py);
    }
  } else if (E.level) {
    const L = E.level;
    if (!E.beads) {
      E.beads = cellCanvas(L.w, L.h, (o) => {
        for (let i = 0; i < L.target.length; i++) {
          const t = L.target[i];
          if (t) o[i] = (0xff000000 | (L.palette[t * 3 - 1] << 16) | (L.palette[t * 3 - 2] << 8) | L.palette[t * 3 - 3]) >>> 0;
        }
      });
    }
    const bx = x0 + E.cut.x0 * g.px, by = y0 + E.cut.y0 * g.py;
    if (s * Math.min(g.px, g.py) >= 6) drawBeads(ctx, L, bx, by, g);
    else ctx.drawImage(E.beads, bx, by, L.w * g.px, L.h * g.py);
  }
  ctx.restore();
  // Grid lines (in screen pixels so they stay 1px thin)
  if (E.mode === 'source' && s * Math.min(g.px, g.py) >= 5) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath();
    const W = cv.clientWidth, H = cv.clientHeight;
    const top = Math.max(0, ty), bot = Math.min(H, ty + E.h * s), left = Math.max(0, tx), right = Math.min(W, tx + E.w * s);
    for (let i = 0; i <= sm.xs.length; i += 2) {
      const X = tx + (i < sm.xs.length ? sm.xs[i] : sm.xs[i - 1]) * s;
      if (X >= left - 1 && X <= right + 1) { ctx.moveTo(Math.round(X) + 0.5, top); ctx.lineTo(Math.round(X) + 0.5, bot); }
    }
    for (let j = 0; j <= sm.ys.length; j += 2) {
      const Y = ty + (j < sm.ys.length ? sm.ys[j] : sm.ys[j - 1]) * s;
      if (Y >= top - 1 && Y <= bot + 1) { ctx.moveTo(left, Math.round(Y) + 0.5); ctx.lineTo(right, Math.round(Y) + 0.5); }
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000000a0'; ctx.stroke();
    ctx.setLineDash([3, 3]); ctx.strokeStyle = '#ffffffd0'; ctx.stroke(); ctx.setLineDash([]);
  }
}

// ---- Pan, zoom, tap ----

function zoomAt(mx, my, f) {
  const v = E.view, cv = $('impCanvas');
  const fit = Math.min(cv.clientWidth / E.w, cv.clientHeight / E.h);
  const k = Math.min(Math.max(v.s * f, fit * 0.5), 200) / v.s;
  v.tx = mx - (mx - v.tx) * k; v.ty = my - (my - v.ty) * k; v.s *= k;
  draw();
}

function initGestures() {
  const cv = $('impCanvas'), pts = new Map();
  let tap = null, pinch = null;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, pos(e));
    if (pts.size === 1) tap = { ...pos(e), t: performance.now() };
    else { tap = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), p = pos(e);
    pts.set(e.pointerId, p);
    if (pts.size === 1) {
      if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) > 6) tap = null;
      if (!tap) { E.view.tx += p.x - prev.x; E.view.ty += p.y - prev.y; draw(); }
    } else if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      E.view.tx += (p.x - prev.x) / 2; E.view.ty += (p.y - prev.y) / 2;
      if (pinch.d > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch.d);
      pinch.d = d;
    }
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (tap && pts.size === 0 && performance.now() - tap.t < 500 && picking()) {
      pickAt((tap.x - E.view.tx) / E.view.s, (tap.y - E.view.ty) / E.view.s);
    }
    tap = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015)); },
    { passive: false });
  cv.addEventListener('dblclick', () => { fitView(); draw(); });
}

export function initImportEditor() {
  $('impCancel').addEventListener('click', closeImporter);
  $('impAdd').addEventListener('click', add);
  $('impSkip').addEventListener('click', () => { if (!E.busy) next(); });
  $('impAddRest').addEventListener('click', addRest);
  $('impMore').addEventListener('click', () => setAdvanced(true));
  $('impLess').addEventListener('click', () => setAdvanced(false));
  $('impTabs').addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) setTab(t.dataset.t); });
  $('impView').addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) setMode(t.dataset.v); });
  $('impFit').addEventListener('click', () => { fitView(); draw(); });
  // Grid
  const auto = () => { E.square = E.auto.detect.grid.px === E.auto.detect.grid.py; setGrid({ ...E.auto.detect.grid }); };
  const pixels = () => { E.square = true; setGrid({ ...PIXELS }); };
  $('impGridSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) (b.dataset.g === 'auto' ? auto : pixels)(); });
  $('impGridAuto').addEventListener('click', auto);
  $('impGridPixels').addEventListener('click', pixels);
  numberField('impPx', (v) => setGrid(E.square ? { px: v, py: v } : { px: v }));
  numberField('impPy', (v) => setGrid({ py: v }));
  numberField('impOx', (v) => setGrid({ ox: v }));
  numberField('impOy', (v) => setGrid({ oy: v }));
  numberField('impCols', (v) => { const p = E.w / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { px: p, ox: 0 }); });
  numberField('impRows', (v) => { const p = E.h / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { py: p, oy: 0 }); });
  $('impSquare').addEventListener('change', (e) => { E.square = e.target.checked; if (E.square) setGrid({ py: E.s.grid.px }); else syncControls(); });
  // Background
  const bgMode = (m) => {
    if (m !== 'off' && !E.s.bg.colors.length) toast('Tap the background in the picture to pick its color');
    setBg({ mode: m });
  };
  $('impBgOn').addEventListener('change', (e) => bgMode(e.target.checked ? 'edges' : 'off'));
  $('impBgMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) bgMode(b.dataset.m); });
  $('impBgTol').addEventListener('input', (e) => setBg({ tol: Number(e.target.value) }));
  // Colors
  $('impMerge').addEventListener('input', (e) => setColors({ merge: Number(e.target.value) }));
  $('impRare').addEventListener('input', (e) => setColors({ rare: Number(e.target.value) }));
  document.querySelectorAll('.imp-max').forEach((mx) => mx.addEventListener('input', () => {
    const v = Number(mx.value);
    setColors({ max: v >= Number(mx.max) ? 0 : v });
  }));
  $('impPick').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setColors({ pick: b.dataset.p }); });
  initGestures();
  new ResizeObserver(() => { if (E.open) { resize(); draw(); } }).observe($('impStage'));
}
