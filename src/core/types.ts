// Shared data types: levels, game state, moves, selections and library entries. Types only, no code.
// Board cells are indexed i = y * w + x. Colors are 1-based palette indices; 0 means empty hole (in beads) or
// no hole (in target). Palettes are RGB triples; pixels from images are Uint32 ABGR.
import type { BoardId, ColorIndex } from './brand.ts';

/** A picture as a board: its size, its colors and the color each hole wants (0 = no hole). */
export interface Level {
  w: number;
  h: number;
  /** RGB triples: palette.length / 3 colors, color c at (c - 1) * 3. */
  palette: Uint8Array;
  target: Uint16Array;
}

/** One move as history keeps it: k beads of color c from cells (or the tray, null) to cells (or the tray, null). */
export interface MoveRecord {
  c: ColorIndex;
  k: number;
  from: Int32Array | null;
  to: Int32Array | null;
  /** Tray slots this move unlocked by completing its color; -1 until it first completes one. */
  unlock: number;
}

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
  layout?: string;
}

/** Picked-up beads: a group on the board in flight order (with each cell's step count), or beads in the tray. */
export type Selection =
  | { src: 'board'; color: ColorIndex; cells: Int32Array; depth: Uint16Array | null; single: boolean }
  | { src: 'tray'; color: ColorIndex; count: number; single: boolean };

export type BoardSel = Extract<Selection, { src: 'board' }>;
export type TraySel = Extract<Selection, { src: 'tray' }>;

/** What applying a move changed: whether its color just completed, and tray slots unlocked (negative on undo). */
export interface MoveEffect {
  completed: boolean;
  unlocked: number;
  from: Int32Array | null;
  to: Int32Array | null;
}

/** A move made: its record and what it changed. Undo and redo say which way it ran. */
export interface MoveResult extends MoveEffect {
  rec: MoveRecord;
  reverse?: boolean;
}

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

}
