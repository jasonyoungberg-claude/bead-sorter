// Import editor screen: adjust the grid, remove the background and reduce colors before adding a picture.
// The steps themselves are core/import-pipeline.js; this module draws the preview and wires the controls.
import { $, toast, showScreen } from './dom.js';
import { addLevel, renderLibrary } from './library.js';
import { autoSettings, applyBackground, applyColors, PIXELS } from '../core/import-pipeline.js';
import { sampleGrid } from '../core/grid-fit.js';
import { buildLevel } from '../core/pixel-art.js';
import { colorDistance } from '../core/palette-reduce.js';

const MAX_SLIDER = 128; // the max-colors slider tops out here ("All" past it)

/** Editor state: source picture, settings, cached step results and the view transform. */
const E = {
  open: false, name: '', w: 0, h: 0, px: null, src: null, auto: null, s: null, square: true,
  sampled: null, cut: null, col: null, level: null, error: '',
  dirty: 0, // first step that must rerun: 0 grid, 1 background, 2 colors, 3 nothing
  view: { s: 1, tx: 0, ty: 0 }, mode: 'source', tab: 'grid', raf: 0, over: null, beads: null,
};

const round2 = (v) => Math.round(v * 100) / 100;
const hex = (c) => '#' + [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

export const isImporterOpen = () => E.open;

export function closeImporter() {
  E.open = false;
  E.px = E.src = E.sampled = E.cut = E.col = E.level = E.over = E.beads = null;
  showScreen('menu');
}

/** Open the editor for one decoded picture ({name, w, h, data} with RGBA bytes). */
export function openImporter({ name, w, h, data }) {
  E.name = name; E.w = w; E.h = h;
  E.px = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + w * h * 4));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(E.px.buffer), w, h), 0, 0);
  E.src = cv;
  E.auto = autoSettings(w, h, E.px);
  E.s = structuredClone(E.auto.settings);
  E.square = E.s.grid.px === E.s.grid.py;
  E.open = true; E.mode = 'source';
  $('impName').value = name;
  setTab('grid');
  showScreen('importer');
  resize();
  fitView();
  invalidate(0);
}

// ---- Pipeline (cached per step) ----

function invalidate(step) {
  E.dirty = Math.min(E.dirty, step);
  if (!E.raf) E.raf = requestAnimationFrame(() => { E.raf = 0; if (E.open) { run(); syncControls(); draw(); } });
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

function setTab(t) {
  E.tab = t;
  document.querySelectorAll('#impTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.imp-tab').forEach((d) => d.classList.toggle('show', d.dataset.t === t));
  $('impStage').classList.toggle('picking', t === 'bg');
}

function setMode(m) {
  E.mode = m;
  document.querySelectorAll('#impView button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
  draw();
}

function seg(id, attr, value) {
  document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === value));
}

function syncControls() {
  const g = E.s.grid, d = E.auto.detect;
  const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  set('impPx', round2(g.px)); set('impPy', round2(g.py)); set('impOx', round2(g.ox)); set('impOy', round2(g.oy));
  $('impSquare').checked = E.square;
  $('impPyRow').classList.toggle('hide', E.square);
  if (E.sampled) { set('impCols', E.sampled.W); set('impRows', E.sampled.H); }
  const same = (a, b) => a.px === b.px && a.py === b.py && a.ox === b.ox && a.oy === b.oy;
  let info;
  if (!same(g, d.grid)) info = same(g, PIXELS) ? 'Every pixel becomes a bead.' : 'Grid set by hand.';
  else if (d.how === 'exact') info = `Found a clean ${g.px === g.py ? g.px + '×' : g.px + '×' + g.py} upscale.`;
  else if (d.how === 'fit') info = `Found a ${round2(g.px)} × ${round2(g.py)} px grid in a blurry or compressed picture. ` +
    'If the lines miss the pixel edges, adjust the cell size or offset.';
  else info = 'No upscale found: every pixel becomes a bead.';
  $('impGridInfo').textContent = info;

  seg('impBgMode', 'm', E.s.bg.mode);
  $('impBgTol').value = E.s.bg.tol; $('impBgTolV').textContent = E.s.bg.tol;
  const chips = $('impBgColors');
  chips.innerHTML = '';
  for (const c of E.s.bg.colors) {
    const b = document.createElement('button');
    b.className = 'chip'; b.style.background = hex(c); b.title = 'Remove ' + hex(c);
    b.innerHTML = '<svg viewBox="0 0 24 24" data-lucide="x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    b.addEventListener('click', () => { E.s.bg.colors = E.s.bg.colors.filter((x) => x !== c); invalidate(1); });
    chips.appendChild(b);
  }
  $('impBgInfo').textContent = E.s.bg.colors.length ? 'Tap the picture to add or remove background colors.' :
    'Tap the background in the picture to pick its color.';

  // Max colors: 2 … min(colors, 128), and one notch past 128 for "All" on very colorful pictures
  const src = E.col ? E.col.sourceColors : 0, mx = $('impMax');
  mx.max = src > MAX_SLIDER ? MAX_SLIDER + 1 : Math.max(2, src);
  mx.disabled = src <= 2;
  mx.value = E.s.colors.max || mx.max;
  $('impMaxV').textContent = E.s.colors.max || 'All';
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
  $('impAdd').disabled = !E.level;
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
  if (hit !== undefined) bg.colors = bg.colors.filter((x) => x !== hit);
  else { bg.colors = [...bg.colors, c]; if (bg.mode === 'off') bg.mode = 'edges'; }
  invalidate(1);
}

async function add() {
  if (!E.level) return;
  const name = $('impName').value.trim().slice(0, 60) || E.name;
  $('impAdd').disabled = true;
  try {
    const meta = await addLevel(name, E.level);
    closeImporter();
    renderLibrary();
    toast(`Added “${meta.name}” · ${meta.w}×${meta.h}, ${meta.colors} colors`, 3500);
  } catch (e) { toast('Could not save: ' + (e.message || e), 4000); $('impAdd').disabled = false; }
}

// ---- Preview ----

function resize() {
  const cv = $('impCanvas'), dpr = window.devicePixelRatio || 1;
  cv.width = Math.max(1, Math.round(cv.clientWidth * dpr)); cv.height = Math.max(1, Math.round(cv.clientHeight * dpr));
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
  ctx.lineWidth = rad * 0.12;
  ctx.strokeStyle = '#ffffff22';
  for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) {
    const t = L.target[y * L.w + x], cx = bx + (x + 0.5) * g.px, cy = by + (y + 0.5) * g.py;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    if (t) { ctx.fillStyle = css[t - 1]; ctx.fill(); } else ctx.stroke();
  }
}

function draw() {
  if (!E.open) return;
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
    if (tap && pts.size === 0 && performance.now() - tap.t < 500 && E.tab === 'bg') {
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
  $('impTabs').addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) setTab(t.dataset.t); });
  $('impView').addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) setMode(t.dataset.v); });
  $('impFit').addEventListener('click', () => { fitView(); draw(); });
  // Grid
  numberField('impPx', (v) => setGrid(E.square ? { px: v, py: v } : { px: v }));
  numberField('impPy', (v) => setGrid({ py: v }));
  numberField('impOx', (v) => setGrid({ ox: v }));
  numberField('impOy', (v) => setGrid({ oy: v }));
  numberField('impCols', (v) => { const p = E.w / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { px: p, ox: 0 }); });
  numberField('impRows', (v) => { const p = E.h / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { py: p, oy: 0 }); });
  $('impSquare').addEventListener('change', (e) => { E.square = e.target.checked; if (E.square) setGrid({ py: E.s.grid.px }); else syncControls(); });
  $('impGridAuto').addEventListener('click', () => { E.square = E.auto.detect.grid.px === E.auto.detect.grid.py; setGrid({ ...E.auto.detect.grid }); });
  $('impGridPixels').addEventListener('click', () => { E.square = true; setGrid({ ...PIXELS }); });
  // Background
  $('impBgMode').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    E.s.bg.mode = b.dataset.m;
    if (b.dataset.m !== 'off' && !E.s.bg.colors.length) toast('Tap the background in the picture to pick its color');
    invalidate(1);
  });
  $('impBgTol').addEventListener('input', (e) => { E.s.bg.tol = Number(e.target.value); invalidate(1); });
  // Colors
  $('impMerge').addEventListener('input', (e) => { E.s.colors.merge = Number(e.target.value); invalidate(2); });
  $('impRare').addEventListener('input', (e) => { E.s.colors.rare = Number(e.target.value); invalidate(2); });
  $('impMax').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    E.s.colors.max = v >= Number(e.target.max) ? 0 : v;
    invalidate(2);
  });
  $('impPick').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { E.s.colors.pick = b.dataset.p; invalidate(2); } });
  initGestures();
  window.addEventListener('resize', () => { if (E.open) { resize(); draw(); } });
}
