// Parsers for everything read back from storage or a save file: bytes or JSON in, a valid value or a LoadError out.
// The rest of the code trusts Level, GameState and Meta, so nothing reaches it without passing through here.
import { unpack } from './pack.ts';
import type { PackedArray, Unpacked } from './pack.ts';
import { stateFitsLevel } from './game.ts';
import { isLayout, applyTrayPlan } from './level.ts';
import { ok, err, attempt } from './result.ts';
import type { Result } from './result.ts';
import { asBoardId, asColor } from './brand.ts';
import type { Level, GameState, MoveRecord, Meta, Route, TrayLock } from './types.ts';

/** Why something stored couldn't be used. */
export type LoadError =
  /** Not a pack container, or its JSON is broken. */
  | { kind: 'unreadable'; detail: string }
  /** Readable, but a field is missing, has the wrong type or doesn't fit the rest. */
  | { kind: 'invalid'; detail: string }
  /** A file that isn't a Bead Sorter save at all. */
  | { kind: 'not-a-save' }
  /** A save from a newer version of the game, which this one can't read. */
  | { kind: 'newer'; version: number };

/** A sentence for the player (save import) or the console (a board that starts over). */
export function loadErrorMessage(e: LoadError): string {
  switch (e.kind) {
    case 'unreadable': return `Unreadable data (${e.detail})`;
    case 'invalid': return `Damaged data (${e.detail})`;
    case 'not-a-save': return "That isn't a Bead Sorter save";
    case 'newer': return 'That save comes from a newer version of the game';
  }
}

const invalid = (detail: string): Result<never, LoadError> => err({ kind: 'invalid', detail });

/** A JSON value as an object whose fields can be looked at, or null. */
export const asRecord = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** unpack() without the exception. */
export function unpackBytes(bytes: Uint8Array): Result<Unpacked, LoadError> {
  const u = attempt(() => unpack(bytes));
  return u.ok ? u : err({ kind: 'unreadable', detail: u.error });
}

/** A typed array from an unpacked container, if it's there and of the given type. */
function arrayOf<T extends PackedArray>(u: Unpacked, key: string, type: new (n: number) => T): T | null {
  const a = u.arrays[key];
  return a instanceof type ? a : null;
}

/** A stored level ('L_<id>' bytes): {w, h} and the palette and target arrays, every target color in the palette. */
export function parseLevel(bytes: Uint8Array): Result<Level, LoadError> {
  const u = unpackBytes(bytes);
  if (!u.ok) return u;
  const j = asRecord(u.value.json);
  const w = j?.['w'], h = j?.['h'];
  if (!isCount(w) || !isCount(h) || !w || !h) return invalid('board size');
  const palette = arrayOf(u.value, 'palette', Uint8Array), target = arrayOf(u.value, 'target', Uint16Array);
  if (!palette || !palette.length || palette.length % 3) return invalid('palette');
  if (!target || target.length !== w * h) return invalid('holes');
  const n = palette.length / 3;
  for (let i = 0; i < target.length; i++) if (target[i]! > n) return invalid('a hole with a color not in the palette');
  return ok({ w, h, palette, target });
}

/**
 * Move history as Game.serializeHistory() wrote it: [c, k, unlock, hasFrom, hasTo, from × k?, to × k?] per move.
 * Every color must be in the palette and every cell on the board; anything else is an error, so an undo can never
 * write outside the board.
 */
export function parseHistory(arr: Int32Array | null, level: Level): Result<MoveRecord[], LoadError> {
  const out: MoveRecord[] = [];
  if (!arr) return ok(out);
  const n = level.palette.length / 3, size = level.w * level.h;
  const cells = (from: number, k: number) => {
    const a = arr.slice(from, from + k);
    for (let i = 0; i < a.length; i++) if (a[i]! < 0 || a[i]! >= size) return null;
    return a.length === k ? a : null;
  };
  let p = 0;
  while (p < arr.length) {
    if (p + 5 > arr.length) return invalid('history ends mid-move');
    const c = arr[p++]!, k = arr[p++]!, unlock = arr[p++]!, hf = arr[p++]!, ht = arr[p++]!;
    if (c < 1 || c > n || k < 0 || unlock < -1 || (hf !== 0 && hf !== 1) || (ht !== 0 && ht !== 1) || (!hf && !ht)) {
      return invalid('a move in the history');
    }
    const from = hf ? cells(p, k) : null; if (hf) { if (!from) return invalid('a move in the history'); p += k; }
    const to = ht ? cells(p, k) : null; if (ht) { if (!to) return invalid('a move in the history'); p += k; }
    const route: Route | null = from ? { from, to } : to ? { from: null, to } : null;
    if (!route) return invalid('a move in the history');
    out.push({ c: asColor(c), k, unlock, ...route });
  }
  return ok(out);
}

/** A stored game state ('S_<id>' bytes) for `level`: it must fit the level (see stateFitsLevel), history included.
 * Its tray sizes are replaced by the current plan's (applyTrayPlan), or the `lock`'s for a balancing test game. */
export function parseGameState(bytes: Uint8Array, level: Level, lock?: TrayLock): Result<GameState, LoadError> {
  const u = unpackBytes(bytes);
  if (!u.ok) return u;
  const j = asRecord(u.value.json);
  if (!j) return invalid('not an object');
  const { capacity, step, maxCap, moves, seed, layout } = j;
  if (!isCount(capacity) || !isCount(step) || !isCount(maxCap)) return invalid('tray size');
  const beads = arrayOf(u.value, 'beads', Uint16Array), tray = arrayOf(u.value, 'tray', Uint32Array);
  if (!beads || !tray) return invalid('beads');
  const undo = parseHistory(arrayOf(u.value, 'undo', Int32Array), level);
  if (!undo.ok) return undo;
  const redo = parseHistory(arrayOf(u.value, 'redo', Int32Array), level);
  if (!redo.ok) return redo;
  const st: GameState = { beads, tray, capacity, step, maxCap, undo: undo.value, redo: redo.value };
  if (isCount(moves)) st.moves = moves;
  if (isNum(seed)) st.seed = seed;
  if (isLayout(layout)) st.layout = layout;
  if (!stateFitsLevel(level, st)) return invalid("the beads don't fit the picture");
  return ok(applyTrayPlan(level, st, lock)); // saves made under an older tray plan get the current one
}

/**
 * One library entry ('meta' list, or a save file's metas). Only the id is required; other fields that are missing
 * or of the wrong type get defaults (built-in boards store only their progress, and older saves lack newer fields).
 */
export function parseMeta(raw: unknown): Result<Meta, LoadError> {
  const o = asRecord(raw);
  if (!o) return invalid('library entry');
  const { id, name, folder, started, played, builtin, test, thumb, balance } = o;
  if (typeof id !== 'string' || !id) return invalid('library entry without an id');
  const num = (k: string) => { const v = o[k]; return isNum(v) ? v : 0; };
  const m: Meta = {
    id: asBoardId(id), name: typeof name === 'string' ? name : 'Untitled',
    w: num('w'), h: num('h'), colors: num('colors'), cells: num('cells'),
    progress: Math.min(1, Math.max(0, num('progress'))), done: o['done'] === true,
    created: num('created'), thumb: typeof thumb === 'string' ? thumb : '',
  };
  if (typeof folder === 'string') m.folder = folder;
  if (typeof started === 'boolean') m.started = started;
  if (isNum(played)) m.played = played;
  if (builtin === true) m.builtin = true;
  if (typeof test === 'string') m.test = test;
  const lock = parseTrayLock(balance);
  if (lock) m.balance = lock;
  return ok(m);
}

/** A balancing test's fixed tray (Meta.balance), or null when it's missing or broken (the game is then a normal one). */
export function parseTrayLock(raw: unknown): TrayLock | null {
  const o = asRecord(raw);
  const start = o?.['start'], step = o?.['step'], seed = o?.['seed'];
  return isCount(start) && start > 0 && isCount(step) && isNum(seed) ? { start, step, seed } : null;
}

/** A stored library list: its valid entries, and how many were dropped (rather than hiding the whole library). */
export function parseMetas(raw: unknown): { metas: Meta[]; dropped: number } {
  const metas: Meta[] = [];
  let dropped = 0;
  for (const x of Array.isArray(raw) ? raw : []) {
    const m = parseMeta(x);
    if (m.ok) metas.push(m.value); else dropped++;
  }
  return { metas, dropped };
}
