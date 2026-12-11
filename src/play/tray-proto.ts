// PROTOTYPE ONLY (not for merge): alternative tray designs for screenshots, picked with window.__trayDesign.
import { P } from './state.ts';
import type { Renderer } from '../render/renderer.ts';

export type Design = 'today' | 'bundles' | 'piles' | 'tiny' | 'groups';
export const design = (): Design => ((window as unknown as { __trayDesign?: Design }).__trayDesign ?? 'today');
/** Beads per slot in the bundles design. */
export let K = 1;

/** Slots the bundles design shows for a tray of `cap` slots plus `extra` locked ones. */
function bundleCount(cap: number, extra: number) {
  let used = 0;
  for (const [, cnt] of P.trayList) used += Math.ceil(cnt / K);
  return Math.max(Math.ceil(cap / K), used) + Math.ceil(extra / K);
}

/** Layout for the prototype designs; returns null for today's layout. */
export function protoLayout(W: number, maxH: number, shown: number, cap: number, extra: number) {
  const d = design();
  const g = P.game;
  if (d === 'bundles') {
    const fit = (s: number) => Math.floor((W - 20) / s) * Math.floor(maxH / s);
    // One bead per slot while slots stay at least 22 px; otherwise each slot holds K = 2, 4, 8, ... beads.
    K = 1;
    if (shown > fit(18)) { K = 2; while (Math.ceil(shown / K) + g.colorCount > fit(20)) K *= 2; }
    const n = bundleCount(cap, extra);
    let s = 42;
    while (s > 20 && Math.ceil(n / Math.floor((W - 20) / s)) * s > maxH) s -= 2;
    const cols = Math.max(1, Math.floor((W - 20) / s));
    const rows = Math.min(Math.ceil(n / cols), Math.max(1, Math.floor(maxH / s)));
    return { s, cols, rows };
  }
  if (d === 'piles') {
    const s = 56; // tile width
    const cols = Math.max(1, Math.floor((W - 20) / s));
    const tiles = Math.max(1, P.trayList.length);
    const rows = Math.min(2, Math.ceil(tiles / cols));
    return { s, cols, rows, tileH: 62, barH: 26 };
  }
  if (d === 'groups') {
    const items = groupItems(cap, extra);
    // Largest bead size whose packed groups fit the tray's height (binary search; height shrinks with size).
    let lo = 0.02, hi = 42;
    for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (pack(items, mid, W - 20).h <= maxH) lo = mid; else hi = mid; }
    const pk = pack(items, lo, W - 20);
    blocks = pk.blocks;
    return { s: lo, cols: 1, rows: 1, bodyH: pk.h };
  }
  if (d === 'tiny') {
    let s = 42, cols = 1, rows = 1;
    for (;;) {
      cols = Math.max(1, Math.floor((W - 20) / s));
      rows = Math.ceil(shown / cols);
      if (rows * s <= maxH || s <= 2) break;
      s -= s > 14 ? 2 : 1;
    }
    rows = Math.min(rows, Math.max(1, Math.floor(maxH / s)));
    return { s, cols, rows };
  }
  return null;
}

// Groups design: one block per tray color (area grows with its count), then free room, then the next unlock.
type Item = { kind: 'color' | 'free' | 'lock'; c: number; n: number };
type Block = Item & { x: number; y: number; w: number; h: number };
let blocks: Block[] = [];
function groupItems(cap: number, extra: number): Item[] {
  const items: Item[] = P.trayList.map(([c, n]) => ({ kind: 'color', c, n }));
  const free = cap - P.game.trayCount;
  if (free > 0) items.push({ kind: 'free', c: 0, n: free });
  if (extra > 0) items.push({ kind: 'lock', c: 0, n: extra });
  return items;
}
const GAP = 6, MIN = 30, MINW = 46, SMALL = 8, SMALL_B = 12;
/** Shelf-pack the groups at bead size s into width W: each group a near-square grid of its beads, at least MIN px. */
function pack(items: Item[], s: number, W: number) {
  const out: Block[] = [];
  let x = 0, y = 0, rowH = 0;
  for (const it of items) {
    let cols = Math.max(1, Math.ceil(Math.sqrt(it.n * 1.6)));
    cols = Math.max(1, Math.min(cols, Math.floor(W / s)));
    const rows = Math.ceil(it.n / cols);
    // A small group (up to SMALL beads) always keeps room for readable beads, so it never turns into a tile.
    const m = it.n <= SMALL ? SMALL_B : 0;
    const w = Math.min(W, Math.max(m ? MIN : MINW, cols * Math.max(s, m))), h = Math.max(MIN, rows * Math.max(s, m));
    if (x > 0 && x + w > W) { x = 0; y += rowH + GAP; rowH = 0; }
    out.push({ ...it, x, y, w, h });
    x += w + GAP; rowH = Math.max(rowH, h);
  }
  return { blocks: out, h: y + rowH };
}
/** Largest bead size that fits n beads in a w × h block, with its grid. */
function fitBeads(n: number, w: number, h: number) {
  let b = Math.min(42, Math.max(w, h), Math.sqrt(w * h / n));
  while (b > 0.05 && Math.floor(w / b) * Math.floor(h / b) < n) b *= 0.97;
  return { b, cols: Math.max(1, Math.floor(w / b)) };
}
const FADE_LO = 8.99, FADE_HI = 9; // one switch point; a real build would animate the change over ~0.3 s // below FADE_LO px a group is a tile; above FADE_HI it is beads; between, both blend

const pos = (k: number) => {
  const t = P.tray;
  return { x: t.ox + (k % t.cols) * t.s + t.s / 2, y: t.oy + Math.floor(k / t.cols) * t.s + t.s / 2 };
};

/** Draws the tray for a prototype design; false for today's design (loop.ts draws it). */
export function protoDraw(r: Renderer, ta: number, extra: number): boolean {
  const d = design();
  const g = P.game, pal = P.palF, tr = P.tray;
  if (d === 'bundles') {
    if (K === 1) return false;
    const rad = tr.s / 2;
    let k = 0;
    for (const [c, cnt] of P.trayList) {
      const vis = cnt - P.pending[c]!;
      const nb = Math.ceil(cnt / K);
      for (let b = 0; b < nb; b++, k++) {
        const inB = Math.max(0, Math.min(K, vis - b * K));
        const p = pos(k);
        if (inB < K) r.sprite(p.x, p.y, rad, [0, 0, 0], 1, 0, ta);
        if (inB > 0) {
          const f = inB / K;
          // A partly filled slot shows a smaller bead that grows as beads land; a full slot shows a full bead.
          r.sprite(p.x, p.y, inB === K ? rad : rad * (0.3 + 0.62 * Math.sqrt(f)), pal.subarray(c * 3, c * 3 + 3), 0, 0, ta, r.symbols[c]);
        }
      }
    }
    const free = Math.max(Math.ceil(g.capacity / K), k);
    for (; k < free; k++) { const p = pos(k); r.sprite(p.x, p.y, rad, [0, 0, 0], 1, 0, ta); }
    const locked = free + Math.ceil(extra / K);
    for (; k < locked && k < tr.cols * tr.rows; k++) { const p = pos(k); r.sprite(p.x, p.y, rad, [0, 0, 0], 2, 0, ta); }
    return true;
  }
  if (d === 'groups') {
    const ox = (innerWidth - (innerWidth - 20)) / 2, oy = tr.oy;
    let html = '';
    const lockSvg = '<svg viewBox="0 0 24 24" data-lucide="lock" width="13" height="13" style="vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
    for (const bl of blocks) {
      const { b, cols } = fitBeads(bl.n, bl.w, bl.h);
      const ov0 = (window as unknown as { __groupsAlpha?: number }).__groupsAlpha;
      const a0 = Math.max(0, Math.min(1, (b - FADE_LO) / (FADE_HI - FADE_LO)));
      const a = ov0 !== undefined && b > 3 && bl.n > SMALL ? ov0 : a0;
      const bx = ox + bl.x, by = oy + bl.y;
      const rowsUsed = Math.ceil(bl.n / cols);
      const gx = bx + (bl.w - cols * b) / 2, gy = by + (bl.h - rowsUsed * b) / 2;
      if (a > 0) {
        const kind = bl.kind === 'color' ? 0 : bl.kind === 'free' ? 1 : 2;
        const rgb = bl.kind === 'color' ? pal.subarray(bl.c * 3, bl.c * 3 + 3) : [0, 0, 0];
        const sym = bl.kind === 'color' ? r.symbols[bl.c] : undefined;
        for (let j = 0; j < bl.n; j++) {
          r.sprite(gx + (j % cols) * b + b / 2, gy + Math.floor(j / cols) * b + b / 2, b / 2, rgb, kind, 0, ta * a, sym);
        }
      }
      if (a < 1) {
        const op = (1 - a).toFixed(2);
        const big = bl.w >= 40 && bl.h >= 20;
        const label = bl.n.toLocaleString();
        const box = `position:absolute;left:${bx}px;top:${by}px;width:${bl.w}px;height:${bl.h}px;border-radius:${Math.min(10, bl.h / 3)}px;opacity:${op};display:flex;align-items:center;justify-content:center;font:600 12px system-ui;overflow:hidden;`;
        if (bl.kind === 'color') {
          const R = pal[bl.c * 3]! * 255, G = pal[bl.c * 3 + 1]! * 255, B = pal[bl.c * 3 + 2]! * 255;
          const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
          const pitch = Math.max(5, b);
          html += `<div style="${box}background:radial-gradient(circle at 50% 45%,rgba(255,255,255,.22) 0 28%,rgba(0,0,0,.16) 46%,transparent 50%) 0 0/${pitch}px ${pitch}px,linear-gradient(160deg,rgba(255,255,255,.18),rgba(0,0,0,.18)),rgb(${R},${G},${B});box-shadow:inset 0 0 0 1px rgba(255,255,255,.12),0 2px 4px rgba(0,0,0,.35);color:${lum > 150 ? '#14151c' : '#fff'}">${big ? `<span style="background:${lum > 150 ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.35)'};padding:1px 6px;border-radius:8px">${label}</span>` : ''}</div>`;
        } else if (bl.kind === 'free') {
          html += `<div style="${box}background:#1c1e27;box-shadow:inset 0 0 0 1.5px #343849;color:#8d93a8">${big ? label + ' free' : ''}</div>`;
        } else {
          html += `<div style="${box}background:repeating-linear-gradient(135deg,#20222c 0 5px,#191a22 5px 10px);box-shadow:inset 0 0 0 1px #2c2f3c;color:#7d8399;gap:4px">${lockSvg}${big ? '+' + label : ''}</div>`;
        }
      }
    }
    let ov = document.getElementById('protoOverlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'protoOverlay'; ov.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5'; document.body.appendChild(ov); }
    ov.innerHTML = html;
    return true;
  }
  if (d === 'piles') {
    const L = protoLayout(innerWidth, 0, 0, 0, 0)!;
    const tileH = L.tileH!, barH = L.barH!;
    const rows = tr.rows, cols = tr.cols;
    const used = P.trayList.length;
    const ox = (innerWidth - Math.min(cols, Math.max(1, used)) * tr.s) / 2;
    let k = 0;
    const br = 8.5; // bead radius in a pile
    // Heap shapes: positions in bead diameters from the tile's base center.
    const heaps: [number, number][][] = [
      [[0, 0]],
      [[-0.5, 0], [0.5, 0]],
      [[-0.5, 0], [0.5, 0], [0, -0.85]],
      [[-1, 0], [0, 0], [1, 0], [-0.5, -0.85]],
      [[-1, 0], [0, 0], [1, 0], [-0.5, -0.85], [0.5, -0.85]],
      [[-1, 0], [0, 0], [1, 0], [-0.5, -0.85], [0.5, -0.85], [0, -1.7]],
    ];
    const labels: string[] = [];
    for (const [c, cnt] of P.trayList) {
      if (k >= rows * cols) break;
      const cx = ox + (k % cols) * tr.s + tr.s / 2, by = tr.oy + barH + Math.floor(k / cols) * tileH + 34;
      const m = cnt >= 200 ? 6 : cnt >= 40 ? 5 : cnt >= 10 ? 4 : Math.min(cnt, 3);
      for (const [hx, hy] of heaps[m - 1]!) r.sprite(cx + hx * br * 2, by + hy * br * 2, br, pal.subarray(c * 3, c * 3 + 3), 0, 0, ta, r.symbols[c]);
      labels.push(`<div style="position:absolute;left:${cx - 28}px;width:56px;top:${by + br + 3}px;text-align:center;font:600 11px system-ui;color:#cfd3e0">${cnt.toLocaleString()}</div>`);
      k++;
    }
    let ov = document.getElementById('protoOverlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'protoOverlay'; ov.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5'; document.body.appendChild(ov); }
    // Capacity bar: each color's share, then free room, then the next unlock (hatched).
    const total = g.capacity + extra, bw = innerWidth - 32, bx = 16, byy = tr.oy + 2;
    let segs = '';
    for (const [c, cnt] of P.trayList) {
      const w = cnt / total * bw;
      segs += `<div style="width:${w}px;height:100%;background:rgb(${pal[c * 3]! * 255},${pal[c * 3 + 1]! * 255},${pal[c * 3 + 2]! * 255})"></div>`;
    }
    segs += `<div style="width:${(g.capacity - g.trayCount) / total * bw}px;height:100%;background:#2a2e3d"></div>`;
    segs += `<div style="flex:1;height:100%;background:repeating-linear-gradient(135deg,#232633 0 4px,#1a1c26 4px 8px)"></div>`;
    ov.innerHTML = `<div style="position:absolute;left:${bx}px;top:${byy}px;width:${bw}px;height:10px;border-radius:5px;overflow:hidden;display:flex;box-shadow:inset 0 0 0 1px #3a3f52">${segs}</div>` + labels.join('');
    return true;
  }
  return false;
}

import { renderer } from './state.ts';
import { refreshTray } from './tray.ts';
import { layout, fitView } from './view.ts';
import { kick } from './loop.ts';
import { updateHud } from './hud.ts';
(window as unknown as { __proto: unknown }).__proto = { refreshTray, layout, fitView, updateHud, get K() { return K; }, get renderer() { return renderer; }, kick };
