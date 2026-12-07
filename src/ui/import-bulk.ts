// Bulk import view: every picture as a tile, processed with shared settings; pictures that look different are
// flagged and can be tuned on their own in the editor. The shared-settings rules are core/import-bulk.ts.
import { $, toast } from './dom.ts';
import { addLevel } from './library.ts';
import { showFolder } from './folders.ts';
import { decodePicture } from '../platform/image-files.ts';
import { autoSettings, processImage } from '../core/import-pipeline.ts';
import { sharedDefaults, applyShared, bulkWarnings } from '../core/import-bulk.ts';
import { tunePicture, refreshPanel, viewMode, closeImporter } from './import-editor.ts';
import type { Picture, ReadablePicture } from '../platform/image-files.ts';
import type { ImportSettings } from '../core/import-pipeline.ts';
import type { Auto, Shared } from '../core/import-bulk.ts';
import { isNonEmpty } from '../core/types.ts';
import type { Level } from '../core/types.ts';

/** One picture of a bulk import: its pixels (the current frame's), automatic and own settings, and its result. */
export interface BulkItem {
  name: string; w: number; h: number; px: Uint32Array; thumb: HTMLCanvasElement; auto: Auto;
  /** Settings tuned for this picture alone, or null to use the shared ones. */
  own: ImportSettings | null;
  include: boolean; level: Level | null;
  /** The part of the picture the beads cover, in picture pixels. */
  crop: { x: number; y: number; w: number; h: number } | null;
  sourceColors: number; err: string; warn: string; el: HTMLElement | null; anim: Picture['anim']; frame: number;
}

/** items: [{name, w, h, px, thumb, auto, own, include, level, crop, sourceColors, err, warn, el, anim, frame}] */
export const B: { items: BulkItem[]; shared: Shared; gen: number; maxColors: number; adding: boolean } =
  { items: [], shared: null!, gen: 0, maxColors: 0, adding: false };

const TILE_RES = 320; // most canvas pixels per side for a tile picture

export const settingsFor = (it: BulkItem) => it.own || applyShared(it.auto, B.shared);
export const includedCount = () => B.items.filter((it) => it.include && it.level).length;

/** Decode the pictures ([{name, blob}]) and pick shared defaults. Returns how many could be read. */
export async function loadBulk(list: ReadablePicture[]) {
  B.items = []; B.gen++;
  for (let i = 0; i < list.length; i++) {
    toast(`Reading ${i + 1} of ${list.length}…`, 60000);
    const item = list[i]!, pic = await decodePicture(item.blob);
    if (!pic.ok) { console.warn(item.name, pic.error); continue; }
    try {
      const { w, h, px, anim } = pic.value;
      B.items.push({ name: item.name, w, h, px, thumb: thumbOf(w, h, px), auto: autoSettings(w, h, px), own: null,
        include: true, level: null, crop: null, sourceColors: 0, err: '', warn: '', el: null, anim, frame: 0 });
    } catch (e) { console.warn(item.name, e); }
  }
  toast(B.items.length ? 'Settings apply to every picture. Tap one to tune it on its own.' : 'Could not read the pictures', 3000);
  const autos = B.items.map((it) => it.auto);
  if (isNonEmpty(autos)) B.shared = sharedDefaults(autos);
  buildTiles();
  return B.items.length;
}

/** Use frame i of an animated picture: its pixels px and their automatic settings. */
export function setItemFrame(it: BulkItem, i: number, px: Uint32Array, auto: Auto) {
  it.frame = i; it.px = px; it.auto = auto; it.thumb = thumbOf(it.w, it.h, px);
}

export function clearBulk() { B.items = []; B.gen++; $('impGrid').innerHTML = ''; }

function thumbOf(w: number, h: number, px: Uint32Array) {
  const full = document.createElement('canvas');
  full.width = w; full.height = h;
  full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer.slice(0) as ArrayBuffer), w, h), 0, 0);
  const k = Math.min(1, 192 / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = k < 1;
  ctx.drawImage(full, 0, 0, cv.width, cv.height);
  return cv;
}

function process(it: BulkItem) {
  try {
    const set = settingsFor(it), gr = set.grid, r = processImage(it.w, it.h, it.px, set);
    it.level = r.level; it.sourceColors = r.sourceColors; it.err = '';
    // The part of the picture the beads cover (whole cells, so partial edge cells line up too)
    const { xs, ys } = r.sampled;
    it.crop = { x: xs[2 * r.cut.x0 + 1]! - gr.px, y: ys[2 * r.cut.y0 + 1]! - gr.py, w: r.level.w * gr.px, h: r.level.h * gr.py };
  } catch (e) { it.level = null; it.crop = null; it.sourceColors = 0; it.err = (e as Error).message || String(e); }
}

/** Re-run every picture with the current settings, a few at a time so the screen stays responsive. */
export function bulkUpdate() {
  const gen = ++B.gen;
  const warns = bulkWarnings(B.items.map((it) => it.auto), B.shared);
  B.items.forEach((it, i) => { it.warn = it.own ? '' : warns[i] ?? ''; });
  queueText();
  let i = 0;
  const step = () => {
    if (gen !== B.gen) return;
    const t0 = performance.now();
    while (i < B.items.length && performance.now() - t0 < 25) { process(B.items[i]!); drawTile(i); i++; }
    if (i < B.items.length) { setTimeout(step, 0); return; }
    B.maxColors = Math.max(0, ...B.items.map((it) => it.sourceColors));
    refreshPanel();
  };
  step();
}

function queueText() {
  const n = B.items.filter((it) => it.warn).length, el = $('impQueueText');
  el.textContent = n ? `${n} ${n > 1 ? 'pictures look' : 'picture looks'} different: tap to tune ${n > 1 ? 'them' : 'it'} on ${n > 1 ? 'their' : 'its'} own` :
    'Settings apply to every picture. Tap one to tune it on its own.';
  el.classList.toggle('warn', n > 0);
}

function buildTiles() {
  const grid = $('impGrid');
  grid.innerHTML = '';
  B.items.forEach((it, i) => {
    const t = document.createElement('div');
    t.className = 'imp-tile';
    t.innerHTML = '<canvas></canvas><input type="checkbox" checked title="Include this picture" />' +
      '<div class="t-info"><div class="t-name"></div><div class="t-meta"></div><div class="t-note"></div></div>';
    t.querySelector('.t-name')!.textContent = it.name;
    const box = t.querySelector('input')!;
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('change', () => { it.include = box.checked; drawTile(i); refreshPanel(); });
    t.addEventListener('click', () => tunePicture(i));
    it.el = t;
    grid.appendChild(t);
  });
}

/** Redraw one tile (all of them when i is omitted). */
export function drawTile(i?: number) {
  if (i === undefined) { B.items.forEach((_, k) => drawTile(k)); return; }
  const it = B.items[i];
  if (!it || !it.el) return;
  const cv = it.el.querySelector('canvas')!, L = it.level, c = it.crop;
  if (L && c) {
    // Both views show the same area at the same size, so switching between them lines up.
    const q = Math.min(1, TILE_RES / Math.max(c.w, c.h));
    const W = Math.max(L.w, Math.round(c.w * q)), H = Math.max(L.h, Math.round(c.h * q));
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d')!, img = ctx.createImageData(W, H), o = new Uint32Array(img.data.buffer);
    if (viewMode() === 'pixels') {
      for (let y = 0; y < H; y++) {
        const row = Math.floor((y + 0.5) * L.h / H) * L.w;
        for (let x = 0; x < W; x++) {
          const t = L.target[row + Math.floor((x + 0.5) * L.w / W)];
          if (t) o[y * W + x] = (0xff000000 | (L.palette[t * 3 - 1]! << 16) | (L.palette[t * 3 - 2]! << 8) | L.palette[t * 3 - 3]!) >>> 0;
        }
      }
    } else {
      for (let y = 0; y < H; y++) {
        const sy = Math.floor(c.y + (y + 0.5) * c.h / H);
        if (sy < 0 || sy >= it.h) continue;
        for (let x = 0; x < W; x++) {
          const sx = Math.floor(c.x + (x + 0.5) * c.w / W);
          if (sx >= 0 && sx < it.w) o[y * W + x] = it.px[sy * it.w + sx]!;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    cv.width = it.thumb.width; cv.height = it.thumb.height;
    cv.getContext('2d')!.drawImage(it.thumb, 0, 0);
  }
  cv.style.objectFit = 'contain';
  it.el.querySelector('.t-meta')!.textContent = L ? `${L.w}×${L.h} · ${L.palette.length / 3} colors` : it.err || '…';
  const note = it.el.querySelector('.t-note')!;
  note.textContent = it.own ? 'Tuned on its own' : it.warn;
  note.className = 't-note ' + (it.own ? 't-own' : it.warn ? 't-warn' : '');
  it.el.classList.toggle('warn', !!it.warn);
  it.el.classList.toggle('off', !it.include);
  it.el.querySelector('input')!.checked = it.include;
}

/** Add every included picture with its settings into `folder`, then leave the editor and open that folder. */
export async function addAll(folder: string) {
  if (B.adding) return;
  B.adding = true;
  const list = B.items.filter((it) => it.include);
  let added = 0;
  try {
    for (const it of list) {
      if (!it.level && !it.err) process(it);
      if (!it.level) continue;
      await addLevel(it.name, it.level, folder);
      added++;
      toast(`Added ${added} of ${list.length}…`, 60000);
    }
  } catch (e) { toast('Could not save: ' + ((e as Error).message || e), 4000); }
  B.adding = false;
  closeImporter(true);
  showFolder(added ? folder : null);
  toast((added === 1 ? 'Added 1 picture' : `Added ${added} pictures`) + (added ? ` to ${folder}` : ''), 3000);
}
