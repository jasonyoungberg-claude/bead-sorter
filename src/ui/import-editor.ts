// Import editor screen: the settings panel (simple and advanced) and one picture's preview. Several pictures open
// the bulk view (ui/import-bulk.js), where the panel edits settings shared by all of them and tapping a picture tunes
// it here on its own. The steps are core/import-pipeline.js.
import { $, toast, showScreen } from './dom.ts';
import { addLevel } from './library.ts';
import { showFolder, pickFolder, bulkFolderName } from './folders.ts';
import { UPLOADS } from '../core/folders.ts';
import { settings, saveSettings } from './settings.ts';
import { decodePicture } from '../platform/image-files.ts';
import { autoSettings, applyBackground, applyColors, tapBackground, sameBgCache, PIXELS } from '../core/import-pipeline.ts';
import { sampleGrid } from '../core/grid-fit.ts';
import { buildLevel } from '../core/pixel-art.ts';
import { ENCLOSED } from '../core/background.ts';
import { B, loadBulk, clearBulk, bulkUpdate, drawTile, settingsFor, includedCount, addAll, setItemFrame } from './import-bulk.ts';
import type { PictureFile } from '../platform/image-files.ts';
import type { Animation } from '../core/animation.ts';
import type { Auto } from '../core/import-bulk.ts';
import type { BgResult, ImportBg, ImportSettings } from '../core/import-pipeline.ts';
import type { Grid, Sampled } from '../core/grid-fit.ts';
import type { ReduceOptions } from '../core/palette-reduce.ts';
import type { Level } from '../core/types.ts';

/** The enclosed background-colored cells: an outline path, or past MAX_RECTS a tinted picture of them. */
type Enclosed = { path?: Path2D; tint?: HTMLCanvasElement };
type Ids = Parameters<typeof $>[0];

/** The editor's state (see E below). A picture's fields are null between pictures. */
interface Editor {
  open: boolean; ctx: 'single' | 'bulk' | 'tune'; ti: number; own: boolean; folder: string;
  name: string; w: number; h: number; px: Uint32Array; src: HTMLCanvasElement; auto: Auto; s: ImportSettings; square: boolean;
  anim: Animation | null; frame: number; framesGen: number; k: { kx: number; ky: number } | null; fitPending: boolean;
  sampled: Sampled | null; cut: BgResult | null; col: ReturnType<typeof applyColors> | null; level: Level | null; error: string;
  cutBg: ImportBg | null; enclosed: Enclosed | null; stripes: { p: number; fill: CanvasPattern } | null; bgUndo: ImportBg[];
  dirty: number; view: { s: number; tx: number; ty: number }; mode: string; tab: string; raf: number; over: null;
  beads: HTMLCanvasElement | null; busy: boolean; size?: { W: number; H: number };
}

const MAX_SLIDER = 128; // the max-colors slider tops out here ("All" past it)

/** Editor state: context, the current picture, its settings, cached step results and the view transform. */
const E: Editor = {
  open: false, ctx: 'single', // 'single' picture, 'bulk' view, or 'tune' one bulk picture on its own
  ti: -1, own: false, // tune: which bulk picture, and whether its settings were changed here
  folder: UPLOADS, // where the pictures go: Uploads for one picture, a new folder for several (the person can pick another)
  name: '', w: 0, h: 0, px: null!, src: null!, auto: null!, s: null!, square: true,
  anim: null, frame: 0, // an animated picture's frames (core/animation.js) and which one is shown (0-based)
  framesGen: 0, // bumped to stop drawing frame thumbnails for a picture that is gone
  k: null, // {kx, ky}: how source pixels are stretched on screen so cells look square (1, 1 in the grid view)
  fitPending: false, // fit the view to the part that becomes the board once the first preview is built
  sampled: null, cut: null, col: null, level: null, error: '',
  cutBg: null, // the mode, colors and tolerance `cut` was made with (when they stay, the next run reuses cut.cache)
  enclosed: null, stripes: null, // the enclosed background-colored areas as a path, and their stripe pattern (drawEnclosed)
  bgUndo: [], // background settings before each tap, color removal or Reset areas (the Undo button on the picture)
  dirty: 0, // first step that must rerun: 0 grid, 1 background, 2 colors, 3 nothing
  view: { s: 1, tx: 0, ty: 0 }, mode: 'source', tab: 'grid', raf: 0, over: null, beads: null, busy: false,
};

const round2 = (v: number) => Math.round(v * 100) / 100;
const hex = (c: number) => '#' + [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

export const isImporterOpen = () => E.open;
export const viewMode = () => E.mode;
/** Settings the panel edits: shared ones in the bulk view, else the picture's. */
const S = () => (E.ctx === 'bulk' ? B.shared : E.s);

function setCtx(ctx: Editor['ctx']) {
  E.ctx = ctx;
  const el = $('importer');
  el.classList.toggle('bulk', ctx === 'bulk');
  el.classList.toggle('tune', ctx === 'tune');
}

function freePicture() {
  E.px = E.src = E.sampled = E.cut = E.cutBg = E.col = E.level = E.beads = E.anim = E.enclosed = null!;
  E.framesGen++;
}

/** Leave the editor (from tuning one bulk picture: back to all of them). `all` closes even then. */
export function closeImporter(all = false) {
  if (!E.open) return;
  if (E.ctx === 'tune' && !all) { backToBulk(); return; }
  E.open = false;
  freePicture();
  clearBulk();
  showScreen('menu');
}

function setFolder(name: string) {
  E.folder = name;
  $('impFolderName').textContent = name;
}

async function chooseFolder() {
  const bulk = E.ctx === 'bulk';
  const name = await pickFolder({ title: bulk ? 'Add these pictures to' : 'Add this picture to', current: E.folder,
    suggest: bulk ? E.folder : '' });
  if (name) setFolder(name);
}

/** Open the editor for pictures ([{name, blob}]): one picture on its own, several in the bulk view. */
export async function openImporter(items: PictureFile[]) {
  E.open = true;
  setAdvanced(!!settings.importAdvanced);
  setMode('pixels');
  openTab('grid');
  freePicture();
  setFolder(items.length > 1 ? bulkFolderName(items) : UPLOADS);
  if (items.length > 1) {
    setCtx('bulk');
    showScreen('importer');
    $('impTitle').textContent = `${items.length} pictures`;
    if (!(await loadBulk(items))) { closeImporter(true); return; }
    $('impTitle').textContent = `${B.items.length} pictures`;
    bulkUpdate();
    syncControls();
    return;
  }
  setCtx('single');
  showScreen('importer');
  resize();
  try {
    const { w, h, px, anim } = await decodePicture(items[0].blob!);
    const auto = autoSettings(w, h, px);
    loadPicture({ name: items[0].name, w, h, px, anim, frame: 0 }, auto, structuredClone(auto.settings));
    if (anim && !settings.importAdvanced) {
      toast(`Animated picture, ${anim.count} frames: pick one in Advanced settings`, 3500);
    }
  } catch (e) { toast(`${items[0].name}: ${(e as Error).message || e}`, 4500); closeImporter(true); }
}

function sourceCanvas(w: number, h: number, px: Uint32Array) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer.slice(0) as ArrayBuffer), w, h), 0, 0);
  return cv;
}

function loadPicture({ name, w, h, px, anim, frame }:
  { name: string; w: number; h: number; px: Uint32Array; anim: Animation | null; frame: number }, auto: Auto, s: ImportSettings) {
  E.name = name; E.w = w; E.h = h; E.px = px;
  E.anim = anim || null; E.frame = frame || 0;
  E.src = sourceCanvas(w, h, px);
  E.auto = auto; E.s = s;
  if (E.anim && E.ctx === 'single') openTab('frame');
  E.square = s.grid.px === s.grid.py;
  $('impName').value = name;
  buildFrames();
  resize();
  fitView();
  E.fitPending = true;
  E.bgUndo = [];
  E.dirty = 0;
  invalidate(0);
}

/** Bulk: open picture i on its own. Changes made here stay with that picture. */
export function tunePicture(i: number) {
  const it = B.items[i];
  if (!it) return;
  setCtx('tune');
  E.ti = i; E.own = false;
  $('impQueueText').textContent = it.warn || 'Changes here apply to this picture only';
  $('impQueueText').classList.toggle('warn', !!it.warn);
  $('impShared').disabled = !it.own;
  loadPicture(it, it.auto, structuredClone(settingsFor(it)));
}

function backToBulk() {
  const it = B.items[E.ti];
  if (it) {
    it.name = $('impName').value.trim().slice(0, 60) || it.name;
    it.el!.querySelector('.t-name')!.textContent = it.name;
    if (E.own) it.own = structuredClone(E.s);
  }
  freePicture();
  setCtx('bulk');
  bulkUpdate();
  syncControls();
}

/**
 * Animated pictures: show frame i (0-based) and build the board from it. Settings still on their automatic values
 * (grid, background) follow what detection finds in the new frame; the rest stay as set.
 */
function setFrame(i: number) {
  const a = E.anim;
  i = Math.max(0, Math.min(a ? a.count - 1 : 0, i));
  if (!a || i === E.frame) return;
  let px: Uint32Array;
  try { px = a.frame(i); } catch (e) {
    toast(`Could not read frame ${i + 1}: ${(e as Error).message || e}`, 4000);
    syncControls();
    return;
  }
  const prev = E.auto, auto = autoSettings(E.w, E.h, px), same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const it = E.ctx === 'tune' ? B.items[E.ti] : null, grid = E.s.grid;
  E.frame = i; E.px = px; E.auto = auto;
  E.src = sourceCanvas(E.w, E.h, px);
  if (it) setItemFrame(it, i, px, auto);
  if (it && !E.own) E.s = structuredClone(settingsFor(it)); // still on the shared settings: redo them for this frame
  else {
    if (same(E.s.grid, prev.settings.grid)) E.s.grid = { ...auto.settings.grid };
    if (same(E.s.bg, prev.settings.bg)) E.s.bg = structuredClone(auto.settings.bg);
  }
  if (!same(E.s.grid, grid)) E.square = E.s.grid.px === E.s.grid.py;
  invalidate(0);
}

/** The Frame tab's list: one button per frame, thumbnails drawn a few at a time so the screen stays responsive. */
function buildFrames() {
  const box = $('impFrames'), a = E.anim, gen = ++E.framesGen;
  box.innerHTML = '';
  if (!a) return;
  const k = Math.min(1, 96 / Math.max(E.w, E.h)), tw = Math.max(1, Math.round(E.w * k)), th = Math.max(1, Math.round(E.h * k));
  const thumbs: HTMLCanvasElement[] = [];
  for (let i = 0; i < a.count; i++) {
    const b = document.createElement('button'), cv = document.createElement('canvas'), n = document.createElement('span');
    b.type = 'button'; b.className = 'imp-frame' + (i === E.frame ? ' on' : ''); b.dataset.i = i as unknown as string; b.title = `Frame ${i + 1}`; // TODO(ts): String(i)
    cv.width = tw; cv.height = th; n.textContent = (i + 1) as unknown as string; // TODO(ts): String(i + 1)
    b.append(cv, n);
    box.appendChild(b);
    thumbs.push(cv);
  }
  const player = a.copy(), full = document.createElement('canvas');
  full.width = E.w; full.height = E.h;
  const fctx = full.getContext('2d')!;
  let i = 0;
  const step = () => {
    if (gen !== E.framesGen) return;
    const t0 = performance.now();
    try {
      while (i < a.count && performance.now() - t0 < 12) {
        fctx.putImageData(new ImageData(new Uint8ClampedArray(player.frame(i).buffer as ArrayBuffer), E.w, E.h), 0, 0);
        const ctx = thumbs[i].getContext('2d')!;
        ctx.imageSmoothingEnabled = k < 1;
        ctx.drawImage(full, 0, 0, tw, th);
        i++;
      }
    } catch (e) { console.warn('Frame', i + 1, e); return; }
    if (i < a.count) setTimeout(step, 0);
  };
  step();
}

// ---- Pipeline (cached per step) ----

function invalidate(step: number) {
  E.dirty = Math.min(E.dirty, step);
  if (!E.raf) E.raf = requestAnimationFrame(() => {
    E.raf = 0;
    if (!E.open) return;
    if (E.ctx === 'bulk') { bulkUpdate(); syncControls(); return; }
    if (E.px) {
      run();
      if (E.fitPending) { E.fitPending = false; fitView(); }
      syncControls(); draw();
    }
  });
}

function run() {
  if (E.dirty >= 3) return;
  try {
    E.error = '';
    if (E.dirty <= 0) E.sampled = sampleGrid(E.w, E.h, E.px, E.s.grid);
    if (E.dirty <= 1) {
      // Same grid, mode, colors and tolerance (a tap picked an area): reuse the classified cells and the mode's mask
      const bg = E.s.bg, reuse = E.dirty === 1 && E.cut && E.cutBg && sameBgCache(E.cutBg, bg) ? E.cut.cache : {};
      E.cut = applyBackground(E.sampled!, bg, reuse);
      E.cutBg = { mode: bg.mode, tol: bg.tol, colors: [...bg.colors] };
      E.enclosed = null;
    }
    if (E.dirty <= 2) {
      E.col = applyColors(E.cut!.cells, E.s.colors, E.cut!.W);
      E.level = buildLevel(E.cut!.W, E.cut!.H, E.col.cells);
      E.beads = null;
    }
  } catch (e) { E.error = (e as Error).message || String(e); E.level = null; E.beads = null; E.enclosed = null; }
  E.dirty = 3;
}

// ---- Controls ----

function setAdvanced(on: boolean) {
  $('impPanel').classList.toggle('advanced', on);
  if (settings.importAdvanced !== on) { settings.importAdvanced = on; saveSettings(); }
  updatePicking();
  if (E.ctx !== 'bulk') draw(); // the enclosed-area stripes show only while taps pick the background
}

function setTab(t: string) {
  E.tab = t;
  document.querySelectorAll<HTMLElement>('#impTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll<HTMLElement>('.imp-tab').forEach((d) => d.classList.toggle('show', d.dataset.t === t));
  updatePicking();
  if (E.ctx !== 'bulk') draw(); // grid lines and the unsquished picture belong to the Grid tab
}

/** Open a tab and, in advanced mode, the view that goes with it: Frame and Grid show the original, the rest pixel art. */
function openTab(t: string) {
  setTab(t);
  if (settings.importAdvanced) setMode(t === 'frame' || t === 'grid' ? 'source' : 'pixels');
}

/** Taps on the picture pick background colors on the Background tab, or in simple mode once removal is on. */
const picking = () => E.ctx !== 'bulk' && (settings.importAdvanced ? E.tab === 'bg' : !!(E.s && E.s.bg.mode !== 'off'));
function updatePicking() {
  $('impStage').classList.toggle('picking', picking());
  $('impUndo').classList.toggle('hide', !picking() || !E.bgUndo.length);
}

function setMode(m: string) {
  E.mode = m;
  document.querySelectorAll<HTMLElement>('#impView button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
  if (E.ctx === 'bulk') drawTile(); else draw();
}

function seg(id: string, attr: string, value: unknown) {
  document.querySelectorAll<HTMLElement>(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === value));
}

const sameGrid = (a: Grid, b: Grid) => a.px === b.px && a.py === b.py && a.ox === b.ox && a.oy === b.oy;

/**
 * Palette strip above the settings: every color of the current picture, never scrolled. Swatches take the largest
 * size (up to 26 px) at which all of them fit; past a few hundred colors they become small squares without gaps.
 */
function drawPalette() {
  const L = E.ctx === 'bulk' ? null : E.level, box = $('impPal'), cv = $('impPalCanvas');
  const n = L ? L.palette.length / 3 : 0, W = box.clientWidth, H = box.clientHeight;
  box.dataset.count = n as unknown as string; // TODO(ts): String(n)
  if (!W || !H) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!n) return;
  let s = 26, g = 6, cols = 1, rows = 1;
  for (; s > 0.5; s -= 0.5) {
    g = s >= 12 ? 6 : s >= 6 ? 2 : s >= 3 ? 1 : 0;
    cols = Math.max(1, Math.floor((W + g) / (s + g)));
    rows = Math.ceil(n / cols);
    if (rows * (s + g) - g <= H) break;
  }
  const y0 = (H - (rows * (s + g) - g)) / 2;
  for (let i = 0; i < n; i++) {
    const x = (i % cols) * (s + g), y = y0 + Math.floor(i / cols) * (s + g);
    ctx.fillStyle = `rgb(${L!.palette[i * 3]},${L!.palette[i * 3 + 1]},${L!.palette[i * 3 + 2]})`;
    ctx.beginPath();
    if (s >= 6) ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); else ctx.rect(x, y, s, s);
    ctx.fill();
    if (s >= 6) { ctx.strokeStyle = '#ffffff30'; ctx.lineWidth = s >= 12 ? 2 : 1; ctx.stroke(); }
  }
}

export function refreshPanel() { if (E.open) syncControls(); }

function syncControls() {
  const bulk = E.ctx === 'bulk', cur = S();
  if (!cur) return;
  const set = (id: 'impPx' | 'impPy' | 'impOx' | 'impOy' | 'impCols' | 'impRows', v: number) => {
    const el = $(id); if (document.activeElement !== el) el.value = v as unknown as string; }; // TODO(ts): String(v)
  const anim = bulk ? null : E.anim;
  $('impFrameTab').classList.toggle('hide', !anim);
  if (!anim && E.tab === 'frame') openTab('grid');
  if (anim) {
    $('impFrameInfo').textContent = `Animated ${anim.type === 'gif' ? 'GIF' : 'PNG'}, ${anim.count} frames. ` +
      `The board is made from frame ${E.frame + 1}.`;
    const box = $('impFrames'), on = box.querySelector('.on'), cur = box.children[E.frame];
    if (on !== cur) { if (on) on.classList.remove('on'); if (cur) cur.classList.add('on'); }
  }
  let info;
  if (bulk) {
    seg('impGridSeg', 'g', cur.grid);
    info = cur.grid === 'pixels' ? 'Off: every pixel becomes a bead.' : 'Each picture gets its own detected grid.';
  } else {
    const g = E.s.grid, d = E.auto.detect;
    set('impPx', round2(g.px)); set('impPy', round2(g.py)); set('impOx', round2(g.ox)); set('impOy', round2(g.oy));
    $('impSquare').checked = E.square;
    $('impPyRow').classList.toggle('hide', E.square);
    $('impPxLabel').textContent = E.square ? 'Cell size (px)' : 'Cell width (px)';
    if (E.sampled) { set('impCols', E.sampled.W); set('impRows', E.sampled.H); }
    const isAuto = sameGrid(g, d.grid), isPixels = sameGrid(g, PIXELS);
    seg('impGridSeg', 'g', isAuto && d.how !== 'pixels' ? 'auto' : isPixels ? 'pixels' : '');
    if (!isAuto) info = isPixels ? 'Off: every pixel becomes a bead.' : 'Grid set by hand.';
    else if (d.how === 'exact') info = `Found a clean ${g.px === g.py ? g.px + '×' : g.px + '×' + g.py} upscale.`;
    else if (d.how === 'fit') info = `Found a ${round2(g.px)} × ${round2(g.py)} px grid in a blurry or compressed picture.`;
    else info = 'No upscale found: every pixel becomes a bead.';
  }
  document.querySelectorAll('.imp-grid-info').forEach((el) => { el.textContent = info; });

  $('impBgOn').checked = cur.bg.mode !== 'off';
  seg('impBgMode', 'm', cur.bg.mode);
  $('impBgTol').value = cur.bg.tol as unknown as string; $('impBgTolV').textContent = cur.bg.tol as unknown as string; // TODO(ts)
  if (!bulk) {
    const chips = $('impBgColors');
    chips.innerHTML = '';
    for (const c of E.s.bg.colors) {
      const b = document.createElement('button');
      b.className = 'chip'; b.style.background = hex(c); b.title = 'Remove ' + hex(c);
      b.innerHTML = '<svg viewBox="0 0 24 24" data-lucide="x"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      b.addEventListener('click', () => pickBg({ ...E.s.bg, colors: E.s.bg.colors.filter((x) => x !== c) }));
      chips.appendChild(b);
    }
    if (!E.s.bg.colors.length) chips.innerHTML = '<span class="small">No colors picked yet</span>';
    const bg = E.s.bg, on = bg.mode !== 'off', n = (bg.cut || []).length + (bg.keep || []).length;
    const enclosed = on && E.cut ? E.cut.enclosed : 0;
    const info = !on ? '' : enclosed ? 'Striped: background color shut in by the picture, still beads. Tap an area to remove it.'
      : 'Tap an area to remove it, or a removed one to bring it back.';
    document.querySelectorAll('.imp-bg-info').forEach((el) => { el.textContent = info; });
    document.querySelectorAll('.imp-bg-areas').forEach((el) => {
      el.classList.toggle('hide', !on || !n);
      el.firstElementChild!.textContent = n === 1 ? '1 area picked by hand' : `${n} areas picked by hand`;
    });
  }
  updatePicking();

  // Max colors: 2 … min(colors, 128), and one notch past 128 for "All" on very colorful pictures
  const src = bulk ? B.maxColors : E.col ? E.col.sourceColors : 0;
  // TODO(ts): numbers below are set as text without String()
  document.querySelectorAll<HTMLInputElement>('.imp-max').forEach((mx) => {
    mx.max = (src > MAX_SLIDER ? MAX_SLIDER + 1 : Math.max(2, src)) as unknown as string;
    mx.disabled = src <= 2;
    if (document.activeElement !== mx) mx.value = (cur.colors.max || mx.max) as string;
  });
  document.querySelectorAll('.imp-max-v').forEach((el) => { el.textContent = (cur.colors.max || 'All') as string; });
  document.querySelectorAll<HTMLInputElement>('.imp-merge').forEach((el) => { if (document.activeElement !== el) el.value = cur.colors.merge as unknown as string; });
  document.querySelectorAll('.imp-merge-v').forEach((el) => { el.textContent = (cur.colors.merge ? cur.colors.merge : 'Off') as string; });
  document.querySelectorAll<HTMLInputElement>('.imp-alike').forEach((el) => { if (document.activeElement !== el) el.value = (cur.colors.alike || 0) as unknown as string; });
  document.querySelectorAll('.imp-alike-v').forEach((el) => { el.textContent = cur.colors.alike ? cur.colors.alike.toFixed(2) : 'Off'; });
  $('impAlikeFirst').checked = !!cur.colors.alikeFirst;
  $('impOutlines').checked = !!cur.colors.outlines;
  $('impRare').value = (cur.colors.rare || 0) as unknown as string;
  $('impRareV').textContent = cur.colors.rare ? `<${cur.colors.rare}%` : 'Off';
  seg('impPick', 'p', cur.colors.pick);
  drawPalette();

  const add = $('impAdd');
  if (bulk) {
    const n = includedCount();
    $('impStats').textContent = `${n} of ${B.items.length} selected`;
    $('impStats').classList.remove('error');
    add.textContent = n === 1 ? 'Add 1' : `Add ${n}`;
    add.disabled = !n || B.adding;
    return;
  }
  let beads = 0;
  if (E.level) for (let i = 0; i < E.level.target.length; i++) if (E.level.target[i]) beads++;
  $('impStats').textContent = E.error || (E.level ? `${E.level.w}×${E.level.h} · ${beads.toLocaleString()} beads · ` +
    `${E.level.palette.length / 3} colors` : '');
  $('impStats').classList.toggle('error', !!E.error);
  add.textContent = E.ctx === 'tune' ? 'Done' : 'Add';
  add.disabled = E.ctx === 'single' && (!E.level || E.busy);
}

function changed() { if (E.ctx === 'tune') { E.own = true; $('impShared').disabled = false; } }

function setGrid(patch: Partial<Grid>) {
  const g = E.s.grid;
  Object.assign(g, patch);
  const maxP = Math.max(1, Math.min(E.w, E.h));
  g.px = round2(Math.min(maxP, Math.max(1, g.px || 1))); g.py = round2(Math.min(maxP, Math.max(1, g.py || 1)));
  g.ox = round2((((g.ox || 0) % g.px) + g.px) % g.px); g.oy = round2((((g.oy || 0) % g.py) + g.py) % g.py);
  if (g.ox >= g.px) g.ox = 0;
  if (g.oy >= g.py) g.oy = 0;
  changed();
  invalidate(0);
}

function setBg(patch: Partial<ImportBg>) { Object.assign(S().bg, patch); changed(); invalidate(1); }

/** A background pick (tap, color removal, Reset areas): the change, remembered for Undo. */
function pickBg(next: ImportBg) {
  E.bgUndo.push(structuredClone(E.s.bg));
  if (E.bgUndo.length > 100) E.bgUndo.shift();
  E.s.bg = next;
  changed(); invalidate(1);
}

function undoBg() {
  const prev = E.bgUndo.pop();
  if (!prev || E.ctx === 'bulk') return;
  E.s.bg = prev;
  changed(); invalidate(1);
}
function setColors(patch: ReduceOptions) { Object.assign(S().colors, patch); changed(); invalidate(2); }

function numberField(id: 'impPx' | 'impPy' | 'impOx' | 'impOy' | 'impCols' | 'impRows', apply: (v: number) => void) {
  const el = $(id);
  el.addEventListener('change', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) apply(v); else syncControls(); });
  el.closest('.stepper')?.querySelectorAll('button').forEach((b: HTMLButtonElement) => b.addEventListener('click', () => {
    apply(round2((parseFloat(el.value) || 0) + Number(b.dataset.d)));
  }));
}

/**
 * A tap on the picture while picking the background (see tapBackground): pick a color, or remove or keep one area.
 * The Original view doesn't show removal, so there a toast says what the tap did.
 */
function pickAt(sx: number, sy: number) {
  if (!E.sampled) return;
  const bg = E.s.bg, next = tapBackground(E.sampled, bg, sx, sy, E.dirty > 1 ? E.cut : null);
  if (!next) return;
  const len = (b: ImportBg, k: 'cut' | 'keep') => (b[k] || []).length;
  const what = len(next, 'cut') > len(bg, 'cut') ? 'Removed this area' : len(next, 'keep') > len(bg, 'keep') ? 'Kept this area'
    : len(next, 'cut') < len(bg, 'cut') ? 'Brought this area back' : len(next, 'keep') < len(bg, 'keep') ? 'Removed this area again'
      : next.colors.length > bg.colors.length ? 'Picked a background color' : 'Background removal on';
  pickBg(next);
  if (E.mode === 'source') toast(what, 1500);
}

/** The Add button: add this picture (single), add every selected one (bulk), or finish tuning one (tune). */
async function add() {
  if (E.ctx === 'bulk') { addAll(E.folder); return; }
  if (E.ctx === 'tune') { backToBulk(); return; }
  if (!E.level || E.busy) return;
  const name = $('impName').value.trim().slice(0, 60) || E.name;
  E.busy = true; $('impAdd').disabled = true;
  try {
    const meta = await addLevel(name, E.level, E.folder);
    closeImporter(true);
    showFolder(E.folder);
    toast(`Added “${meta.name}” to ${E.folder} · ${meta.w}×${meta.h}, ${meta.colors} colors`, 3500);
  } catch (e) { toast('Could not save: ' + ((e as Error).message || e), 4000); }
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

/** Original on the Grid tab shows the picture as it is, with grid lines, to line the grid up. */
const gridView = () => E.mode === 'source' && settings.importAdvanced && E.tab === 'grid';

/** How source pixels are stretched on screen: as they are in the grid view, else so every cell is square. */
function squish() {
  const g = E.s && E.s.grid;
  if (!g || gridView() || g.px === g.py) return { kx: 1, ky: 1 };
  const c = Math.sqrt(g.px * g.py);
  return { kx: c / g.px, ky: c / g.py };
}

/** Keep the picture point at the middle of the screen in place when the stretch changes. */
function syncSquish() {
  const k = squish(), o = E.k, v = E.view, cv = $('impCanvas');
  if (o && (o.kx !== k.kx || o.ky !== k.ky)) {
    const mx = cv.clientWidth / 2, my = cv.clientHeight / 2;
    v.tx = mx - ((mx - v.tx) / o.kx) * k.kx; v.ty = my - ((my - v.ty) / o.ky) * k.ky;
  }
  E.k = k;
}

/** The part of the picture that becomes the board (source pixels), or the whole picture. */
function keptRect() {
  const L = E.level, sm = E.sampled, g = E.s && E.s.grid;
  if (!L || !sm || !E.cut) return { x: 0, y: 0, w: E.w, h: E.h };
  return { x: gridOrigin(sm.xs, g.px) + E.cut.x0 * g.px, y: gridOrigin(sm.ys, g.py) + E.cut.y0 * g.py,
    w: L.w * g.px, h: L.h * g.py };
}

/** Fit the board's part of the picture (background trimmed off) to the screen. */
function fitView() {
  const cv = $('impCanvas'), W = cv.clientWidth, H = cv.clientHeight, k = squish(), r = keptRect();
  const s = Math.max(0.01, Math.min((W - 24) / (r.w * k.kx), (H - 96) / (r.h * k.ky)));
  E.view = { s, tx: (W - r.w * k.kx * s) / 2 - r.x * k.kx * s, ty: (H - r.h * k.ky * s) / 2 - r.y * k.ky * s };
  E.k = k;
}

/** Where the cell grid starts if every cell were whole (edge cells can be cut off by the image border). */
function gridOrigin(spans: Float64Array, p: number) {
  return spans.length >= 4 && spans[0] === 0 && spans[1] - spans[0] < p - 1e-6 ? spans[1] - p : spans[0];
}

/** Draw a W×H RGBA picture of the cells into a canvas (cached until the step reruns). */
function cellCanvas(W: number, H: number, fill: (o: Uint32Array) => void) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(W, H);
  fill(new Uint32Array(img.data.buffer));
  ctx.putImageData(img, 0, 0);
  return cv;
}

function draw() {
  if (!E.open || !E.px) return;
  const cv = $('impCanvas'), ctx = cv.getContext('2d')!, dpr = cv.width / Math.max(1, cv.clientWidth);
  syncSquish();
  const { s, tx, ty } = E.view, g = E.s.grid, sm = E.sampled, { kx, ky } = E.k!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * s * kx, 0, 0, dpr * s * ky, dpr * tx, dpr * ty);
  ctx.imageSmoothingEnabled = false;
  if (!sm) return;
  const x0 = gridOrigin(sm.xs, g.px), y0 = gridOrigin(sm.ys, g.py);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, E.w, E.h); ctx.clip();
  if (E.mode === 'source') {
    ctx.drawImage(E.src, 0, 0); // background removal doesn't show here: the pixel art view has it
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
    const bx = x0 + E.cut!.x0 * g.px, by = y0 + E.cut!.y0 * g.py;
    ctx.drawImage(E.beads, bx, by, L.w * g.px, L.h * g.py); // one crisp pixel per cell at any zoom
  }
  ctx.restore();
  if (E.mode === 'pixels' && E.level && picking() && E.cut && E.cut.enclosed) drawEnclosed(ctx, x0, y0);
  // Grid lines (in screen pixels so they stay 1px thin)
  if (gridView() && s * Math.min(g.px, g.py) >= 5) {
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

/**
 * Stripe the enclosed areas that are in a background color but still beads (Outside can't reach them), so it's clear
 * they can be tapped away. The stripes are in screen pixels (the same at any zoom), masked to those cells.
 */
function drawEnclosed(ctx: CanvasRenderingContext2D, x0: number, y0: number) {
  const cv = ctx.canvas, sm = E.sampled!, g = E.s.grid, dpr = cv.width / Math.max(1, cv.clientWidth);
  if (!E.enclosed) E.enclosed = enclosedShape(sm.W, sm.H, E.cut!.mask!);
  const en = E.enclosed, p = Math.max(6, Math.round(9 * dpr));
  if (!E.stripes || E.stripes.p !== p) {
    const pc = document.createElement('canvas'), q = pc.getContext('2d')!;
    pc.width = pc.height = p;
    q.fillStyle = '#14161c70'; q.fillRect(0, 0, p, p);
    q.lineWidth = Math.max(1, 2 * dpr); q.strokeStyle = '#ff7a93'; // --accent
    q.beginPath();
    for (const d of [-p, 0, p]) { q.moveTo(d, p); q.lineTo(d + p, 0); }
    q.stroke();
    E.stripes = { p, fill: ctx.createPattern(pc, 'repeat')! };
  }
  // One fill of the enclosed cells' outline, with stripes anchored to the screen (the same size at any zoom)
  ctx.save();
  ctx.translate(x0, y0);
  ctx.scale(g.px, g.py);
  if (en.tint) { ctx.imageSmoothingEnabled = false; ctx.drawImage(en.tint, 0, 0); ctx.restore(); return; }
  E.stripes.fill.setTransform(ctx.getTransform().inverse());
  ctx.fillStyle = E.stripes.fill;
  ctx.fill(en.path!);
  ctx.restore();
}

/**
 * The enclosed cells (mask ENCLOSED) as one path in cell units: a rectangle per run of cells in a row, with equal runs
 * on the rows below merged in. Past MAX_RECTS (a speckled picture) a flat tinted picture of the cells is cheaper to
 * draw: returns {path} or {tint}.
 */
const MAX_RECTS = 40000;
function enclosedShape(W: number, H: number, mask: Uint8Array): Enclosed {
  const path = new Path2D(), K = W + 1;
  let open = new Map<number, number>(), next = new Map<number, number>(), rects = 0; // run (x0 * K + x1) → the row it started on
  const close = (key: number, y: number) => { const a = Math.floor(key / K); path.rect(a, open.get(key)!, key % K - a, y - open.get(key)!); rects++; };
  for (let y = 0; y <= H; y++) {
    if (y < H) {
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (mask[i] !== ENCLOSED) continue;
        const a = x;
        while (x + 1 < W && mask[i + 1] === ENCLOSED) { x++; i++; }
        const key = a * K + x + 1;
        next.set(key, open.has(key) ? open.get(key)! : y);
      }
    }
    for (const key of open.keys()) if (!next.has(key)) close(key, y);
    [open, next] = [next, open];
    next.clear();
    if (rects > MAX_RECTS) {
      return { tint: cellCanvas(W, H, (o) => { for (let i = 0; i < mask.length; i++) if (mask[i] === ENCLOSED) o[i] = 0xc0937aff; }) };
    }
  }
  return { path };
}


// ---- Pan, zoom, tap ----

function zoomAt(mx: number, my: number, f: number) {
  const v = E.view, cv = $('impCanvas');
  const q = E.k || { kx: 1, ky: 1 }, fit = Math.min(cv.clientWidth / (E.w * q.kx), cv.clientHeight / (E.h * q.ky));
  const k = Math.min(Math.max(v.s * f, fit * 0.5), 200) / v.s;
  v.tx = mx - (mx - v.tx) * k; v.ty = my - (my - v.ty) * k; v.s *= k;
  draw();
}

function initGestures() {
  const cv = $('impCanvas'), pts = new Map<number, { x: number; y: number }>();
  let tap: { x: number; y: number; t: number } | null = null, pinch: { d: number } | null = null;
  const pos = (e: PointerEvent | WheelEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, pos(e));
    if (pts.size === 1) tap = { ...pos(e), t: performance.now() };
    else { tap = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId)!, p = pos(e);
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
  const up = (e: PointerEvent) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (tap && pts.size === 0 && performance.now() - tap.t < 500 && picking()) {
      const k = E.k || { kx: 1, ky: 1 };
      pickAt((tap.x - E.view.tx) / E.view.s / k.kx, (tap.y - E.view.ty) / E.view.s / k.ky);
    }
    tap = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015)); },
    { passive: false });
  cv.addEventListener('dblclick', () => { fitView(); draw(); });
}

/** − / + buttons beside each slider in the import panel: one step per tap, for fine tuning on a phone. */
function addSliderSteps() {
  const icons: Record<number, string> = { '-1': '<svg viewBox="0 0 24 24" data-lucide="minus"><path d="M5 12h14"/></svg>',
    1: '<svg viewBox="0 0 24 24" data-lucide="plus"><path d="M5 12h14"/><path d="M12 5v14"/></svg>' };
  document.querySelectorAll<HTMLInputElement>('#importer input[type=range]').forEach((el) => {
    const box = document.createElement('span'), btn = (d: number) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn icon ghost'; b.title = d < 0 ? 'Less' : 'More'; b.innerHTML = icons[d];
      b.addEventListener('click', (e) => {
        e.preventDefault(); // inside a <label>: don't also focus or move the slider
        const step = Number(el.step) || 1, min = Number(el.min), max = Number(el.max);
        const v = Math.min(max, Math.max(min, Math.round((Number(el.value) + d * step - min) / step) * step + min));
        if (v === Number(el.value)) return;
        el.value = String(Math.round(v * 1e6) / 1e6);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return b;
    };
    box.className = 'slide-step';
    el.replaceWith(box);
    box.append(btn(-1), el, btn(1));
  });
}

export function initImportEditor() {
  addSliderSteps();
  $('impCancel').addEventListener('click', () => closeImporter(true));
  $('impBack').addEventListener('click', () => closeImporter());
  $('impAdd').addEventListener('click', add);
  $('impFolder').addEventListener('click', chooseFolder);
  $('impShared').addEventListener('click', () => {
    const it = B.items[E.ti];
    if (!it) return;
    it.own = null;
    tunePicture(E.ti);
  });
  $('impMore').addEventListener('click', () => { setAdvanced(true); openTab(E.tab); });
  $('impLess').addEventListener('click', () => setAdvanced(false));
  $('impTabs').addEventListener('click', (e) => { const t = (e.target as Element).closest('button'); if (t) openTab(t.dataset.t!); });
  $('impView').addEventListener('click', (e) => { const t = (e.target as Element).closest('button'); if (t) setMode(t.dataset.v!); });
  $('impFrames').addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('.imp-frame'); if (b) setFrame(Number(b.dataset.i)); });
  $('impFit').addEventListener('click', () => { fitView(); draw(); });
  // Grid
  const auto = () => {
    if (E.ctx === 'bulk') { B.shared.grid = 'auto'; invalidate(0); return; }
    E.square = E.auto.detect.grid.px === E.auto.detect.grid.py; setGrid({ ...E.auto.detect.grid });
  };
  const pixels = () => {
    if (E.ctx === 'bulk') { B.shared.grid = 'pixels'; invalidate(0); return; }
    E.square = true; setGrid({ ...PIXELS });
  };
  $('impGridSeg').addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b) (b.dataset.g === 'auto' ? auto : pixels)(); });
  $('impGridAuto').addEventListener('click', auto);
  $('impGridPixels').addEventListener('click', pixels);
  numberField('impPx', (v: number) => setGrid(E.square ? { px: v, py: v } : { px: v }));
  numberField('impPy', (v) => setGrid({ py: v }));
  numberField('impOx', (v) => setGrid({ ox: v }));
  numberField('impOy', (v) => setGrid({ oy: v }));
  numberField('impCols', (v) => { const p = E.w / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { px: p, ox: 0 }); });
  numberField('impRows', (v) => { const p = E.h / Math.max(1, Math.round(v)); setGrid(E.square ? { px: p, py: p, ox: 0, oy: 0 } : { py: p, oy: 0 }); });
  $('impSquare').addEventListener('change', (e) => { E.square = (e.target as HTMLInputElement).checked; if (E.square) setGrid({ py: E.s.grid.px }); else syncControls(); });
  // Background
  const bgMode = (m: string) => {
    if (m !== 'off' && E.ctx !== 'bulk' && !E.s.bg.colors.length) toast('Tap the background in the picture to pick its color');
    setBg({ mode: m });
  };
  $('impBgOn').addEventListener('change', (e) => bgMode((e.target as HTMLInputElement).checked ? 'edges' : 'off'));
  $('impBgMode').addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b) bgMode(b.dataset.m!); });
  $('impBgTol').addEventListener('input', (e) => setBg({ tol: Number((e.target as HTMLInputElement).value) }));
  document.querySelectorAll('.imp-bg-areas button').forEach((b) => b.addEventListener('click', () => pickBg({ ...E.s.bg, cut: [], keep: [] })));
  $('impUndo').addEventListener('click', undoBg);
  // Colors
  document.querySelectorAll<HTMLInputElement>('.imp-merge').forEach((el) => el.addEventListener('input', () => setColors({ merge: Number(el.value) })));
  document.querySelectorAll<HTMLInputElement>('.imp-alike').forEach((el) => el.addEventListener('input', () => setColors({ alike: Number(el.value) })));
  $('impRare').addEventListener('input', (e) => setColors({ rare: Number((e.target as HTMLInputElement).value) }));
  $('impAlikeFirst').addEventListener('change', (e) => setColors({ alikeFirst: (e.target as HTMLInputElement).checked }));
  $('impOutlines').addEventListener('change', (e) => setColors({ outlines: (e.target as HTMLInputElement).checked }));
  document.querySelectorAll<HTMLInputElement>('.imp-max').forEach((mx) => mx.addEventListener('input', () => {
    const v = Number(mx.value);
    setColors({ max: v >= Number(mx.max) ? 0 : v });
  }));
  $('impPick').addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b) setColors({ pick: b.dataset.p }); });
  initGestures();
  new ResizeObserver(() => { if (E.open && E.ctx !== 'bulk') { resize(); draw(); } }).observe($('impStage'));
  new ResizeObserver(() => { if (E.open) drawPalette(); }).observe($('impPal'));
}
