// The player's settings: their type, defaults and parseSettings(), which turns any stored JSON into valid settings.
import { isBoardSort } from './folders.ts';
import type { BoardSort } from './folders.ts';
import { DEFAULT_SIMILARITY, isSimilarity, isVision } from './symbols.ts';
import type { Similarity } from './symbols.ts';
import type { Vision } from './memory-distance.ts';
import type { GraphicsSettings } from './graphics.ts';
import { LAYOUTS, isLayout } from './level.ts';
import type { Layout } from './level.ts';

/** Bead shapes the player can pick; the index is the shader's uShape (render/bead-styles.ts). */
export const BEAD_SHAPES = ['circle', 'square', 'octagon', 'gem'] as const;
export type BeadShape = (typeof BEAD_SHAPES)[number];
export const isBeadShape = (x: unknown): x is BeadShape => (BEAD_SHAPES as readonly unknown[]).includes(x);

/**
 * Everything in 'bs-settings'. Graphics stay as stored (gfx, fps, res, each optional) because resolveGraphics()
 * maps the older forms of them; every other field always holds a valid value.
 */
export interface Settings extends GraphicsSettings {
  sound: boolean;
  haptics: boolean;
  /** The open folder's board order (core/folders.ts BOARD_SORTS) and its direction (never reversed for 'default'). */
  boardSort: BoardSort;
  boardSortReverse: boolean;
  /** Bead look (ui/beads.ts): shape, which look-alike colors get symbols, and the color vision they are judged for. */
  beadShape: BeadShape;
  symbols: Similarity;
  colorVision: Vision;
  /** The import editor opens in its advanced view. */
  importAdvanced: boolean;
  /** Starting layout for new games and Reset progress (core/level.ts LAYOUTS). */
  layout: Layout;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sound: true, haptics: true, boardSort: 'default', boardSortReverse: false,
  beadShape: 'circle', symbols: DEFAULT_SIMILARITY, colorVision: 'typical', importAdvanced: false,
  layout: LAYOUTS[0],
};

/**
 * Settings from stored JSON (any build's, or anything at all): a missing or invalid field gets its default, and
 * fields this build doesn't know are dropped.
 */
export function parseSettings(raw: unknown): Settings {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const bool = (k: string, def: boolean) => { const v = o[k]; return typeof v === 'boolean' ? v : def; };
  const pick = <T>(v: unknown, ok: (x: unknown) => x is T, def: T): T => (ok(v) ? v : def);
  const s: Settings = {
    sound: bool('sound', d.sound),
    haptics: bool('haptics', d.haptics),
    boardSort: pick(o['boardSort'], isBoardSort, d.boardSort),
    boardSortReverse: bool('boardSortReverse', d.boardSortReverse),
    beadShape: pick(o['beadShape'], isBeadShape, d.beadShape),
    symbols: pick(o['symbols'], isSimilarity, d.symbols),
    colorVision: pick(o['colorVision'], isVision, d.colorVision),
    importAdvanced: bool('importAdvanced', d.importAdvanced),
    layout: pick(o['layout'], isLayout, d.layout),
  };
  if (s.boardSort === 'default') s.boardSortReverse = false;
  const { gfx, fps, res } = o;
  if (typeof gfx === 'string') s.gfx = gfx;
  if (typeof fps === 'number' && Number.isFinite(fps)) s.fps = fps;
  if (typeof res === 'number' && Number.isFinite(res)) s.res = res;
  return s;
}
