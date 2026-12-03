// Shared play-screen state. Every play/ module reads and writes `P`; keep new fields documented here.
import { Renderer } from '../render/renderer.js';

export const canvas = document.getElementById('gl');

/** The WebGL renderer, created lazily on the first openLevel (a live binding: importers see the update). */
export let renderer = null;
export function ensureRenderer() {
  if (!renderer) renderer = new Renderer(canvas);
  return renderer;
}

export const P = {
  game: null,        // core/game.js Game for the open level, or null on the menu
  level: null,       // {w, h, palette, target}
  meta: null,        // library entry of the open level
  sel: null,         // current selection from Game.selectBoard / selectTray
  palF: null,        // palette as floats 0..1, index 0 unused (colors are 1-based)
  view: { tx: 0, ty: 0, scale: 10 }, minScale: 1, maxScale: 100, // board → screen transform
  flights: [],       // beads animating between board and tray
  sparkles: [],      // particle effects
  flash: null,       // color-complete ripple
  pending: null,     // per color: tray beads still in flight (drawn as empty slots)
  trayList: [],      // [[color, count], ...] in tray order
  boardRect: { x: 0, y: 0, w: 1, h: 1 }, tray: null, // layout rects (see view.js layout())
  t0: performance.now(),
  vel: null, viewAnim: null, // pan inertia and animated view moves
  findCursor: 0, seed: 0, dirtyFrame: true, raf: 0, winShown: false,
  layout: '',        // starting layout of the open game (core/level.js LAYOUTS), '' for saves made before it was kept
};

/** Seconds since startup; the clock for all animations. */
export const now = () => (performance.now() - P.t0) / 1000;
