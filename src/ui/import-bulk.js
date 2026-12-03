// Bulk import view: every picture as a tile, processed with shared settings; pictures that look different are
// flagged and can be tuned on their own in the editor. The shared-settings rules are core/import-bulk.js.
import { $, toast } from './dom.js';
import { addLevel, renderLibrary } from './library.js';
import { decodeBlob } from '../platform/image-files.js';
import { autoSettings, processImage } from '../core/import-pipeline.js';
import { sharedDefaults, applyShared, bulkWarnings } from '../core/import-bulk.js';
import { tunePicture, refreshPanel, viewMode, closeImporter } from './import-editor.js';

/** items: [{name, w, h, px, thumb, auto, own, include, level, sourceColors, err, warn, el}] */
export const B = { items: [], shared: null, gen: 0, maxColors: 0, adding: false };

export const settingsFor = (it) => it.own || applyShared(it.auto, B.shared);
export const includedCount = () => B.items.filter((it) => it.include && it.level).length;

/** Decode the pictures ([{name, blob}]) and pick shared defaults. Returns how many could be read. */
export async function loadBulk(list) {
  B.items = []; B.gen++;
  for (let i = 0; i < list.length; i++) {
    toast(`Reading ${i + 1} of ${list.length}…`, 60000);
    try {
      const { w, h, data } = await decodeBlob(list[i].blob);
      const px = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + w * h * 4));
      B.items.push({ name: list[i].name, w, h, px, thumb: thumbOf(w, h, px), auto: autoSettings(w, h, px), own: null,
        include: true, level: null, sourceColors: 0, err: '', warn: '', el: null });
    } catch (e) { console.warn(list[i].name, e); }
  }
  toast(B.items.length ? 'Settings apply to every picture. Tap one to tune it on its own.' : 'Could not read the pictures', 3000);
  if (B.items.length) B.shared = sharedDefaults(B.items.map((it) => it.auto));
  buildTiles();
  return B.items.length;
}

export function clearBulk() { B.items = []; B.gen++; $('impGrid').innerHTML = ''; }

function thumbOf(w, h, px) {
  const full = document.createElement('canvas');
  full.width = w; full.height = h;
  full.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer.slice(0)), w, h), 0, 0);
  const k = Math.min(1, 192 / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = k < 1;
  ctx.drawImage(full, 0, 0, cv.width, cv.height);
  return cv;
}

function process(it) {
  try {
    const r = processImage(it.w, it.h, it.px, settingsFor(it));
    it.level = r.level; it.sourceColors = r.sourceColors; it.err = '';
  } catch (e) { it.level = null; it.sourceColors = 0; it.err = e.message || String(e); }
}

/** Re-run every picture with the current settings, a few at a time so the screen stays responsive. */
export function bulkUpdate() {
  const gen = ++B.gen;
  const warns = bulkWarnings(B.items.map((it) => it.auto), B.shared);
  B.items.forEach((it, i) => { it.warn = it.own ? '' : warns[i]; });
  queueText();
  let i = 0;
  const step = () => {
    if (gen !== B.gen) return;
    const t0 = performance.now();
    while (i < B.items.length && performance.now() - t0 < 25) { process(B.items[i]); drawTile(i); i++; }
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
    t.querySelector('.t-name').textContent = it.name;
    const box = t.querySelector('input');
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('change', () => { it.include = box.checked; drawTile(i); refreshPanel(); });
    t.addEventListener('click', () => tunePicture(i));
    it.el = t;
    grid.appendChild(t);
  });
}

/** Redraw one tile (all of them when i is omitted). */
export function drawTile(i) {
  if (i === undefined) { B.items.forEach((_, k) => drawTile(k)); return; }
  const it = B.items[i];
  if (!it || !it.el) return;
  const cv = it.el.querySelector('canvas'), L = it.level;
  if (viewMode() === 'beads' && L) {
    cv.width = L.w; cv.height = L.h;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(L.w, L.h);
    for (let k = 0; k < L.target.length; k++) {
      const t = L.target[k];
      if (!t) continue;
      img.data[k * 4] = L.palette[t * 3 - 3]; img.data[k * 4 + 1] = L.palette[t * 3 - 2];
      img.data[k * 4 + 2] = L.palette[t * 3 - 1]; img.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  } else {
    cv.width = it.thumb.width; cv.height = it.thumb.height;
    cv.getContext('2d').drawImage(it.thumb, 0, 0);
  }
  cv.style.objectFit = 'contain';
  it.el.querySelector('.t-meta').textContent = L ? `${L.w}×${L.h} · ${L.palette.length / 3} colors` : it.err || '…';
  const note = it.el.querySelector('.t-note');
  note.textContent = it.own ? 'Tuned on its own' : it.warn;
  note.className = 't-note ' + (it.own ? 't-own' : it.warn ? 't-warn' : '');
  it.el.classList.toggle('warn', !!it.warn);
  it.el.classList.toggle('off', !it.include);
  it.el.querySelector('input').checked = it.include;
}

/** Add every included picture with its settings, then leave the editor. */
export async function addAll() {
  if (B.adding) return;
  B.adding = true;
  const list = B.items.filter((it) => it.include);
  let added = 0;
  try {
    for (const it of list) {
      if (!it.level && !it.err) process(it);
      if (!it.level) continue;
      await addLevel(it.name, it.level);
      added++;
      toast(`Added ${added} of ${list.length}…`, 60000);
    }
  } catch (e) { toast('Could not save: ' + (e.message || e), 4000); }
  B.adding = false;
  closeImporter(true);
  renderLibrary();
  toast(added === 1 ? 'Added 1 picture' : `Added ${added} pictures`, 3000);
}
