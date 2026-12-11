// Shared data types: levels, game state, moves, selections and library entries. Types, and tiny helpers for them.
// Board cells are indexed i = y * w + x. Colors are 1-based palette indices; 0 means empty hole (in beads) or
// no hole (in target). Palettes are RGB triples; pixels from images are Uint32 ABGR.
import type { BoardId, ColorIndex } from './brand.ts';
import type { Layout } from './level.ts';

/** A picture as a board: its size, its colors and the color each hole wants (0 = no hole). */
export interface Level {
  readonly w: number;
  readonly h: number;
  /** RGB triples: palette.length / 3 colors, color c at (c - 1) * 3. */
  readonly palette: Uint8Array;
  readonly target: Uint16Array;
}

/** Where a move's beads go, as cells or the tray (null): board to board, board to tray or tray to board. */
export type Route =
  | Readonly<{ from: Int32Array; to: Int32Array }> | Readonly<{ from: Int32Array; to: null }> | Readonly<{ from: null; to: Int32Array }>;

/** Three numbers: an RGB color, or a color in another space (OKLab, linear RGB). */
export type Triple = [number, number, number];

/** A list with at least one element (check with isNonEmpty). */
export type NonEmpty<T> = readonly [T, ...T[]];
export const isNonEmpty = <T>(a: readonly T[]): a is NonEmpty<T> => a.length > 0;

/** Just the route of a record or effect (a copy of its from and to). */
export const routeOf = (r: Route): Route =>
  (r.from === null ? { from: null, to: r.to } : r.to === null ? { from: r.from, to: null } : { from: r.from, to: r.to });
/** The same route run backwards (undo). */
export const reverseRoute = (r: Route): Route =>
  (r.from === null ? { from: r.to, to: null } : r.to === null ? { from: null, to: r.from } : { from: r.to, to: r.from });

/** One move as history keeps it: k beads of color c along its route. */
export type MoveRecord = Route & {
  readonly c: ColorIndex;
  readonly k: number;
  /** Tray slots this move unlocked by completing its color; -1 until it first completes one. */
  unlock: number;
};

/** What a Game is built from and what a save keeps (core/level.ts scramble makes new ones). */
export interface GameState {
  beads: Uint16Array;
  /** Beads in the tray per color, index 0 unused. */
  tray: Uint32Array;
  capacity: number;
  step: number;
  maxCap: number;
  moves?: number;
  /** Missing in saves made before history was kept. */
  undo?: MoveRecord[];
  redo?: MoveRecord[];
  seed?: number;
  layout?: Layout;
}

/** Picked-up beads: a group on the board in flight order (with each cell's step count), or beads in the tray. */
export type Selection =
  | Readonly<{ src: 'board'; color: ColorIndex; cells: Int32Array; depth: Uint16Array | null; single: boolean }>
  | Readonly<{ src: 'tray'; color: ColorIndex; count: number; single: boolean }>;

export type BoardSel = Extract<Selection, { src: 'board' }>;
export type TraySel = Extract<Selection, { src: 'tray' }>;

/** What applying a move changed: whether its color just completed, tray slots unlocked (negative on undo), and
 * the route the beads took (reversed on undo). */
export type MoveEffect = Route & {
  completed: boolean;
  unlocked: number;
};

/** A move made: its record, what it changed, and whether it was a new move, an undo or a redo. */
export type MoveResult = MoveEffect & {
  rec: MoveRecord;
  how: 'move' | 'undo' | 'redo';
};

/** Library entry ('meta' key). Built-in boards are stored as their progress fields only. */
export interface Meta {
  id: BoardId;
  name: string;
  folder?: string;
  w: number;
  h: number;
  colors: number;
  cells: number;
  progress: number;
  done: boolean;
  /** At least one move played; an untouched board reshuffles each time it opens. Missing in old saves. */
  started?: boolean;
  created: number;
  played?: number;
  thumb: string;
  /** A starter picture or a developer test board: its level comes from the code. */
  builtin?: boolean;
  /** Older saves stored test boards like imports, marked with their test-boards key. */
  test?: string;
  /** A tray balancing test game (core/balance.ts): its tray size and starting seed, fixed for good. */
  balance?: TrayLock;

}

/** A tray size fixed for one game (a balancing test): it starts at `start` slots and every finished color adds `step`,
 * whatever the current tray plan says; the board is laid out from `seed`. */
export interface TrayLock {
  readonly start: number;
  readonly step: number;
  readonly seed: number;
}
