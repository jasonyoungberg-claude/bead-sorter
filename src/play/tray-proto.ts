// PROTOTYPE ONLY (not for merge): alternative tray designs for screenshots, picked with window.__trayDesign.
import { P } from './state.ts';
import type { Renderer } from '../render/renderer.ts';

export type Design = 'today' | 'bundles' | 'piles' | 'tiny';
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
