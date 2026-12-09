// Shared play-screen state. Every play/ module reads and writes `P`; keep new fields documented here.
import { Renderer } from '../render/renderer.ts';
import type { Game } from '../core/game.ts';
import type { Level, Meta, Selection } from '../core/types.ts';
import { asCell } from '../core/brand.ts';
import type { CellIndex, ColorIndex } from '../core/brand.ts';
import type { Layout } from '../core/level.ts';

/** A selection on the play screen; moves from selections with the same id share a flight stream. */
export type PlaySel = Selection & { id?: number };
/** A tray color and how many of its beads the tray shows. */
export type TrayEntry = [color: ColorIndex, count: number];
/** Board → screen transform: a cell is `scale` CSS px, cell (0, 0) starts at (tx, ty). */
export interface View { tx: number; ty: number; scale: number }
export interface Rect { x: number; y: number; w: number; h: number }
/** Tray layout (view.ts layout()): top y and height, slot size s, grid size, first slot's corner, slots shown. */
export interface TrayLayout { y: number; h: number; s: number; cols: number; rows: number; ox: number; oy: number; shown: number }
/** Where a flight starts: a board cell lifted to height h, or a fixed screen point of radius r. */
export type FlightSrc = { kind: 'cell'; i: number; h: number } | { kind: 'point'; x: number; y: number; r: number };
/** Where a flight lands: a board cell or the tray. */
export type FlightDst = { kind: 'cell'; i: number } | { kind: 'tray' };
/** One bead in the air. */
export interface Flight { c: number; src: FlightSrc; dst: FlightDst; t0: number; dur: number }
export interface Sparkle { x: number; y: number; vx: number; vy: number; t0: number; life: number; r: number; rgb: number[] }
/** The color-complete ripple: a ring of width w growing from (x, y) at `speed` until radius `end`. */
export interface Flash { color: number; x: number; y: number; r: number; w: number; t0: number; speed: number; end: number;
  jump: boolean } // jump: beads leave their holes and jump as sprites (the win wave, effects.ts drawJumps)
export interface ViewAnim { from: View; to: View; t0: number; dur: number }

/** The play screen's state. While a level is open, game, level, meta, palF, pending and tray are set. */
export interface PlayState {
  game: Game; level: Level; meta: Meta; sel: PlaySel | null; palF: Float32Array;
  view: View; minScale: number; maxScale: number;
  flights: Flight[]; sparkles: Sparkle[]; flash: Flash | null; pending: Uint32Array; trayList: TrayEntry[];
  boardRect: Rect; tray: TrayLayout; t0: number;
  vel: { vx: number; vy: number } | null; viewAnim: ViewAnim | null;
  findCursor: CellIndex; seed: number; dirtyFrame: boolean; raf: number; winShown: boolean; layout: Layout | '';
  winT: number | null; winPanelAt: number | null; winPanelTimer: number;
}

export const canvas = document.getElementById('gl') as HTMLCanvasElement;

/** The WebGL renderer, created lazily on the first openLevel (a live binding: importers see the update). */
export let renderer: Renderer = null!;
export function ensureRenderer() {
  if (!renderer) renderer = new Renderer(canvas);
  return renderer;
}

export const P: PlayState = {
  game: null!,       // core/game.ts Game for the open level, or null on the menu
  level: null!,      // {w, h, palette, target}
  meta: null!,       // library entry of the open level
  sel: null,         // current selection from Game.selectBoard / selectTray
  palF: null!,       // palette as floats 0..1, index 0 unused (colors are 1-based)
  view: { tx: 0, ty: 0, scale: 10 }, minScale: 1, maxScale: 100, // board → screen transform
  flights: [],       // beads animating between board and tray
  sparkles: [],      // particle effects
  flash: null,       // color-complete ripple
  pending: null!,    // per color: tray beads still in flight (drawn as empty slots)
  trayList: [],      // [[color, count], ...] in tray order
  boardRect: { x: 0, y: 0, w: 1, h: 1 }, tray: null!, // layout rects (see view.ts layout())
  t0: performance.now(),
  vel: null, viewAnim: null, // pan inertia and animated view moves
  findCursor: asCell(0), seed: 0, dirtyFrame: true, raf: 0, winShown: false,
  layout: '',        // starting layout of the open game (core/level.ts LAYOUTS), '' for saves made before it was kept
  winT: null,        // when the win celebration started (now() clock): the top bar and tray fade away after it
  winPanelAt: null,  // when the win panel showed (now() clock), and the top bar and tray faded back
  winPanelTimer: 0,  // pending setTimeout that shows the win panel (0: none)
};

/** Seconds since startup; the clock for all animations. */
export const now = () => (performance.now() - P.t0) / 1000;

/** Does the player ask for less motion (system setting)? Flights get shorter and flatter, ripples and dips go. */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
