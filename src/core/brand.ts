// Newtypes: numbers and strings that mean one thing (a cell, a color, a board id) and can't be mixed up. Free at run time.

declare const brand: unique symbol;
/** T, marked as meaning B: only a constructor below (or a parser) makes one, so a plain T doesn't fit by accident. */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** A board cell, i = y * w + x. */
export type CellIndex = Brand<number, 'CellIndex'>;
/** A palette color, 1-based (color c's RGB is at palette[(c - 1) * 3]). 0 (empty hole, no hole) is not one. */
export type ColorIndex = Brand<number, 'ColorIndex'>;
/** A library board's id: storage keys are 'L_' + id (level) and 'S_' + id (game state). */
export type BoardId = Brand<string, 'BoardId'>;

/** The cell at (x, y) on a board w cells wide. */
export const cellAt = (w: number, x: number, y: number) => (y * w + x) as CellIndex;
/** A cell index that came from a typed array or a loop over cells (no check: hot paths call this). */
export const asCell = (i: number) => i as CellIndex;
/** A color read from target, beads or the tray, known not to be 0 (no check: hot paths call this). */
export const asColor = (c: number) => c as ColorIndex;
/** An id from a trusted source: a new board, a built-in's name, or a parsed save. */
export const asBoardId = (id: string) => id as BoardId;
