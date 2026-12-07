// Import lab (prototype import): pictures open here instead of the import editor while Developer → New import is on.
// It runs the rebuilt pixelize pipeline (core/pixelize/) one picture at a time: preview, settings, play metrics,
// tap to cut or restore an area, then Add (to Uploads) or Skip.
import { $, toast, showScreen } from './dom.ts';
import { addLevel } from './library.ts';
import { showFolder } from './folders.ts';
import { UPLOADS } from '../core/folders.ts';
import { settings } from './settings.ts';
import { decodeBlob } from '../platform/image-files.ts';
import { createPixelizer } from '../core/pixelize/pixelize.ts';
import { DEFAULT_PIX_OPTIONS, isPixRoute } from '../core/pixelize/types.ts';
import type { PixelizeOptions, PixelizeResult } from '../core/pixelize/types.ts';
import type { ReadablePicture } from '../platform/image-files.ts';

type View = 'board' | 'source';
interface Lab {
  queue: ReadablePicture[]; at: number; added: number; busy: boolean;
  name: string; src: HTMLCanvasElement | null; px: ReturnType<typeof createPixelizer> | null;
  o: PixelizeOptions; res: PixelizeResult | null; error: string; view: View; timer: number;
  /** Where the board was drawn: canvas pixels per cell and the top-left corner. */
  fit: { s: number; x: number; y: number };
}
const L: Lab = {
  queue: [], at: 0, added: 0, busy: false, name: '', src: null, px: null, o: { ...DEFAULT_PIX_OPTIONS }, res: null, error: '',
  view: 'board', timer: 0, fit: { s: 1, x: 0, y: 0 },
};

export const isLabOpen = () => $('lab').classList.contains('active');

/** Open pictures in the lab, one after another. */
export async function openLab(items: ReadablePicture[]) {
  L.queue = items; L.at = 0; L.added = 0;
  showScreen('lab');
  await load();
}

/** Leave the lab; open Uploads if anything was added. */
export function closeLab() {
  clearTimeout(L.timer);
  L.queue = []; L.px = null; L.res = null; L.src = null;
  showScreen('menu');
  if (L.added) showFolder(UPLOADS);
}

async function load() {
  const it = L.queue[L.at];
  if (!it) { closeLab(); return; }
  $('labTitle').textContent = it.name + (L.queue.length > 1 ? ` (${L.at + 1} of ${L.queue.length})` : '');
  $('labStats').textContent = 'Reading…';
  L.res = null; L.px = null; draw();
  const pic = await decodeBlob(it.blob);
  if (!pic.ok) { toast(`${it.name}: ${pic.error}`, 3500); L.at++; await load(); return; }
  const { w, h, data } = pic.value;
  L.name = it.name.replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, 60) || 'Picture';
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  L.src = src;
  $('labStats').textContent = 'Working…';
  await new Promise((r) => setTimeout(r, 20)); // let "Working…" show before the first run
  L.px = createPixelizer(w, h, data);
  L.o = { ...DEFAULT_PIX_OPTIONS, vision: settings.colorVision, taps: [] };
  update();
}

/** Run the pipeline with the current options and show the result. */
function update() {
  if (!L.px) return;
  try { L.res = L.px.run(L.o); L.error = ''; } catch (e) { L.res = null; L.error = (e as Error).message || String(e); }
  sync(); draw();
}
function schedule() { clearTimeout(L.timer); L.timer = setTimeout(update, 40); }

const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

/** Controls, palette and numbers from the last result. */
function sync() {
  const r = L.res, o = L.o;
  for (const b of $('labRoute').querySelectorAll('button')) b.classList.toggle('on', b.dataset['r'] === o.route);
  for (const b of $('labDistinct').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset['d']) === o.distinct);
  for (const b of $('labView').querySelectorAll('button')) b.classList.toggle('on', b.dataset['v'] === L.view);
  $('labBg').checked = o.background;
  $('labAdd').disabled = !r || L.busy;
  if (!r) { $('labStats').textContent = L.error || 'Working…'; $('labInfo').textContent = ''; $('labPal').replaceChildren(); return; }
  const m = r.metrics, pixel = r.route === 'pixel';
  $('labSizeRow').hidden = pixel;
  $('labSize').value = String(r.width); $('labSizeV').textContent = String(r.width) + (o.width === null ? ' auto' : '');
  $('labColors').max = String(Math.max(1, r.maxColors));
  $('labColors').value = String(r.colors); $('labColorsV').textContent = String(r.colors) + (o.colors === null ? ' auto' : '');
  $('labSmooth').value = String(r.smooth); $('labSmoothV').textContent = r.smooth.toFixed(2) + (o.smooth === null ? ' auto' : '');
  $('labBlend').checked = r.blend; $('labBlend').disabled = pixel;
  $('labStats').textContent = `${m.w}×${m.h} · ${m.beads.toLocaleString()} beads · ${m.colors} colors`;
  const how = pixel
    ? (r.grid ? `Pixel art: a grid of ${r.W}×${r.H} cells, ${r.grid.size.toFixed(2)} px each.` : 'Pixel art at its own size.')
    : r.route === 'flat' ? 'Drawing: resampled by a per-cell vote.' : 'Photo: flattened (edges kept), then resampled by a per-cell vote.';
  $('labInfo').textContent = `${how}${o.route === 'auto' ? ' (Auto)' : ` Auto would pick ${r.autoRoute === 'flat' ? 'drawing' : r.autoRoute === 'pixel' ? 'pixel art' : 'photo'}.`} ` +
    `Closest pair of colors: ${m.minM === null ? '–' : m.minM.toFixed(2)} (memory distance). Single beads: ${pct(m.singles)}. ` +
    `Groups per color: ${m.groupsPerColor.toFixed(1)}. Color error: ${m.error.toFixed(3)}.`;
  const pal = $('labPal');
  pal.replaceChildren(...Array.from({ length: r.palette.length / 3 }, (_, c) => {
    const s = document.createElement('span');
    s.style.background = `rgb(${r.palette[c * 3]},${r.palette[c * 3 + 1]},${r.palette[c * 3 + 2]})`;
    return s;
  }));
}

/** Draw the board (full grid, gaps see-through) or the original picture, fitted to the stage. */
function draw() {
  const cv = $('labCanvas'), dpr = window.devicePixelRatio || 1, W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.imageSmoothingEnabled = false;
  const r = L.res;
  let img: CanvasImageSource | null = null, iw = 0, ih = 0;
  if (L.view === 'board' && r) {
    const c = document.createElement('canvas');
    c.width = r.W; c.height = r.H;
    const data = new ImageData(r.W, r.H);
    for (let i = 0; i < r.labels.length; i++) {
      const l = r.labels[i]!;
      if (!l) continue;
      data.data[i * 4] = r.palette[(l - 1) * 3]!; data.data[i * 4 + 1] = r.palette[(l - 1) * 3 + 1]!;
      data.data[i * 4 + 2] = r.palette[(l - 1) * 3 + 2]!; data.data[i * 4 + 3] = 255;
    }
    c.getContext('2d')!.putImageData(data, 0, 0);
    img = c; iw = r.W; ih = r.H;
  } else if (L.src) { img = L.src; iw = L.src.width; ih = L.src.height; }
  if (!img || !iw || !ih) return;
  const s = Math.min(W / iw, H / ih) * 0.94, x = (W - iw * s) / 2, y = (H - ih * s) / 2;
  g.drawImage(img, x, y, iw * s, ih * s);
  L.fit = { s, x, y };
}

function setOption<K extends keyof PixelizeOptions>(key: K, value: PixelizeOptions[K], now = false) {
  L.o = { ...L.o, [key]: value };
  if (now) update(); else schedule();
}

async function add() {
  const r = L.res, it = L.queue[L.at];
  if (!r || !it || L.busy) return;
  L.busy = true; $('labAdd').disabled = true;
  try {
    const meta = await addLevel(L.name, r.level, UPLOADS);
    L.added++;
    toast(`Added “${meta.name}” to ${UPLOADS} · ${meta.w}×${meta.h}, ${meta.colors} colors`, 2500);
    L.at++;
  } catch (e) { toast('Could not save: ' + ((e as Error).message || e), 4000); }
  L.busy = false;
  await load();
}

export function initImportLab() {
  $('labClose').addEventListener('click', closeLab);
  $('labSkip').addEventListener('click', () => { L.at++; load(); });
  $('labAdd').addEventListener('click', add);
  $('labRoute').addEventListener('click', (e) => {
    const r = (e.target as HTMLElement).closest('button')?.dataset['r'];
    if (r === 'auto' || isPixRoute(r)) { L.o = { ...L.o, route: r, width: null, colors: null, taps: [] }; update(); }
  });
  $('labDistinct').addEventListener('click', (e) => {
    const d = (e.target as HTMLElement).closest('button')?.dataset['d'];
    if (d !== undefined) { L.o = { ...L.o, distinct: Number(d), colors: null }; update(); }
  });
  $('labView').addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset['v'];
    if (v === 'board' || v === 'source') { L.view = v; sync(); draw(); }
  });
  $('labSize').addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    $('labSizeV').textContent = String(v); L.o = { ...L.o, taps: [] }; setOption('width', v);
  });
  $('labColors').addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    $('labColorsV').textContent = String(v); setOption('colors', v);
  });
  $('labSmooth').addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    $('labSmoothV').textContent = v.toFixed(2); setOption('smooth', v);
  });
  $('labBlend').addEventListener('change', (e) => setOption('blend', (e.target as HTMLInputElement).checked, true));
  $('labBg').addEventListener('change', (e) => setOption('background', (e.target as HTMLInputElement).checked, true));
  $('labTapsReset').addEventListener('click', () => setOption('taps', [], true));
  $('labAuto').addEventListener('click', () => {
    L.o = { ...DEFAULT_PIX_OPTIONS, vision: settings.colorVision, taps: [] }; update();
  });
  $('labCanvas').addEventListener('click', (e) => {
    const r = L.res;
    if (!r || L.view !== 'board') return;
    const dpr = window.devicePixelRatio || 1, { s, x, y } = L.fit;
    const cx = Math.floor((e.offsetX * dpr - x) / s), cy = Math.floor((e.offsetY * dpr - y) / s);
    if (cx < 0 || cy < 0 || cx >= r.W || cy >= r.H) return;
    setOption('taps', [...L.o.taps, r.tapAt(cx, cy)], true);
  });
  window.addEventListener('resize', () => { if (isLabOpen()) draw(); });
}
