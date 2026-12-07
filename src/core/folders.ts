// Folders and board order: which folder a board is in, the order boards show in, Next board and Play random.
// Boards are library metas ({id, name, folder, progress, done, started, created}); folders are just names on them.
import type { Meta } from './types.ts';
import { asBoardId } from './brand.ts';

/** The fields of a library meta that folders and sorting read: tests and old saves may have only some of them. */
export type Board = Pick<Meta, 'id' | 'name'> &
  Partial<Pick<Meta, 'folder' | 'progress' | 'done' | 'started' | 'created' | 'colors' | 'cells'>>;
type Compare = (a: Board, b: Board) => number;
/** A folder card: its boards (in play order), how many are done, and when its newest board was added. */
export interface FolderInfo<M extends Board = Board> { name: string; boards: M[]; done: number; total: number; newest: number }

export const UPLOADS = 'Uploads';
export const STARTERS = 'Built-in';
export const DEBUG = 'Debug';
const OLD_STARTERS = 'Starter pictures'; // the starters' folder in earlier previews of folders
export const MAX_FOLDER_NAME = 40;

export const folderOf = (m: Pick<Board, 'folder'>) => m.folder || UPLOADS;

/** Built-in (starter pictures) and Debug (developer test boards) are protected: they can't be renamed, deleted or
 * receive other pictures, and their pictures can't be renamed, moved or deleted. No other folder may take their names. */
const PROTECTED = [STARTERS, DEBUG].map((n) => n.toLowerCase());
export const isProtectedFolder = (name: string | null | undefined) => PROTECTED.includes(String(name || '').toLowerCase());
export const isProtectedBoard = (m: Pick<Board, 'folder'>) => isProtectedFolder(folderOf(m));

/** Played at least one move. Older saves have no `started`: any progress counts. */
export const isStarted = (m: Partial<Board>) => (m.started === undefined ? (m.progress || 0) > 0 : !!m.started);

/** 0 = in progress, 1 = untouched, 2 = completed. */
export const boardGroup = (m: Partial<Board>) => (m.done ? 2 : isStarted(m) ? 0 : 1);

/** Started or completed: there is progress to reset (menus hide Reset progress on untouched boards). */
export const hasProgress = (m: Partial<Board>) => boardGroup(m) !== 1;

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** In progress (highest % first), then untouched, then completed; ties alphabetical. */
export function compareBoards(a: Board, b: Board) {
  const ga = boardGroup(a), gb = boardGroup(b);
  if (ga !== gb) return ga - gb;
  if (ga === 0 && (a.progress || 0) !== (b.progress || 0)) return (b.progress || 0) - (a.progress || 0);
  return names.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** How far along a board is, 0 to 1: completed boards 1, untouched ones 0 (even if opened and looked at). */
export const completion = (m: Partial<Board>) => (m.done ? 1 : isStarted(m) ? Math.min(1, Math.max(0, m.progress || 0)) : 0);

/**
 * Ways to order a folder's boards (the sort switch on the open folder): `default` is compareBoards (in progress,
 * untouched, completed); `name` A to Z; `colors`, `beads` and `progress` (completion) smallest first. Every sort but
 * the default can be reversed; ties stay alphabetical (then by id) either way.
 */
export const BOARD_SORTS = [
  { key: 'default', label: 'Default' },
  { key: 'name', label: 'Name' },
  { key: 'colors', label: 'Colors' },
  { key: 'beads', label: 'Beads' },
  { key: 'progress', label: 'Completion' },
] as const;
export type BoardSort = (typeof BOARD_SORTS)[number]['key'];
export const isBoardSort = (key: unknown): key is BoardSort => BOARD_SORTS.some((s) => s.key === key);
const byName: Compare = (a, b) => names.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Each sort's main key; ties then go by name. */
const SORT_KEY: Partial<Record<BoardSort, Compare>> = {
  name: byName,
  colors: (a, b) => (a.colors || 0) - (b.colors || 0),
  beads: (a, b) => (a.cells || 0) - (b.cells || 0),
  progress: (a, b) => completion(a) - completion(b),
};
/** The comparator for a sort key (default: the default order), reversed with `reverse` (not the default). */
export function boardComparer(sort: BoardSort, reverse = false): Compare {
  const key = SORT_KEY[sort];
  if (!key) return compareBoards;
  const dir = reverse ? -1 : 1;
  return (a, b) => dir * key(a, b) || byName(a, b);
}

/** The boards in `folder`, in play order (`sort`: a BOARD_SORTS key; `reverse`: the other way round). */
export const boardsIn = <M extends Board>(metas: M[], folder: string, sort: BoardSort = 'default', reverse = false) =>
  metas.filter((m) => folderOf(m) === folder).sort(boardComparer(sort, reverse));

/** Uploads first, the player's other folders in between, then Built-in and Debug last. */
const folderRank = (name: string) => (name === UPLOADS ? 0 : name === STARTERS ? 2 : name === DEBUG ? 3 : 1);

/**
 * Every folder that holds a board: [{name, boards (in play order), done, total, newest}]: Uploads first, then the
 * player's folders by name, then Built-in and Debug.
 */
export function folderList<M extends Board>(metas: M[]): FolderInfo<M>[] {
  const by = new Map<string, FolderInfo<M>>();
  for (const m of metas) {
    const name = folderOf(m);
    let f = by.get(name);
    if (!f) by.set(name, (f = { name, boards: [], done: 0, total: 0, newest: 0 }));
    f.boards.push(m); f.total++;
    if (m.done) f.done++;
    f.newest = Math.max(f.newest, m.created || 0);
  }
  const list = [...by.values()];
  for (const f of list) f.boards.sort(compareBoards);
  return list.sort((a, b) => folderRank(a.name) - folderRank(b.name) || names.compare(a.name, b.name));
}

/**
 * The board to play after `current`, or null when none is left. In the default order: the first unfinished one in its
 * folder. In another sort: the next unfinished one after `current` in that order, wrapping around to the start.
 */
export function nextBoard<M extends Board>(metas: M[], current: Board, sort: BoardSort = 'default', reverse = false): M | null {
  const list = boardsIn(metas, folderOf(current), sort, reverse);
  if (boardComparer(sort) !== compareBoards) {
    const at = list.findIndex((m) => m.id === current.id);
    if (at >= 0) list.push(...list.splice(0, at + 1));
  }
  return list.find((m) => m.id !== current.id && !m.done) || null;
}

/** A random unfinished board from `boards`, or any of them when all are done. `rand` returns [0, 1). */
export function randomBoard<M extends Board>(boards: M[], rand = Math.random): M | null {
  const open = boards.filter((m) => !m.done), pool = open.length ? open : boards;
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] : null;
}

/** Trimmed and shortened folder name ('' when blank). */
export const cleanFolderName = (s: string | null | undefined) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, MAX_FOLDER_NAME);

/** `base`, or `base 2`, `base 3`… so that no existing folder has that name. */
export function uniqueFolderName(metas: Pick<Board, 'folder'>[], base: string | null | undefined) {
  base = cleanFolderName(base) || 'New folder';
  const taken = new Set(metas.map((m) => folderOf(m).toLowerCase()).concat(PROTECTED));
  if (!taken.has(base.toLowerCase())) return base;
  for (let k = 2; ; k++) {
    const suffix = ' ' + k, name = base.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Id of a built-in starter picture ('starter-little-heart'). Built-in levels come from the code, never the save. */
export const starterId = (name: string) => asBoardId('starter-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
/** Id of a developer test board (core/test-boards.ts key). */
export const debugId = (key: string) => asBoardId('debug-' + key);
export const isBuiltinId = (id: string) => /^(starter|debug)-/.test(id);

/** Fields of a built-in board's meta that come from the save; everything else is rebuilt from the code. */
export const STARTER_SAVED = ['progress', 'done', 'started', 'played'] as const;

/**
 * Split the stored library into the player's own boards and saved progress for the built-in boards (`builtins`:
 * [{id, name, test?}], starters and test boards). An entry is a built-in's if it has its id or, in older saves that
 * stored them like imports: a test board with the same `test` key, or an entry in a starter folder (or no folder)
 * with a starter's name (the oldest such entry per name). Every other entry is the player's own and ends up in a
 * folder that isn't protected; broken entries are dropped.
 * Returns {own, progress: Map(built-in id → stored entry), moved: [[old id, built-in id]] for game states to carry over}.
 */
export function splitBuiltins(stored: unknown, builtins: { id: string; name: string; test?: string }[]) {
  const ids = new Set(builtins.map((s) => s.id));
  const byName = new Map(builtins.filter((s) => !s.test).map((s) => [s.name, s.id]));
  const byTest = new Map(builtins.filter((s) => s.test).map((s) => [s.test, s.id]));
  const own: Meta[] = [], progress = new Map<string, Meta>(), moved: [string, string | null][] = [];
  const legacy: [Meta, string][] = [];
  for (const m of (Array.isArray(stored) ? stored : []) as Meta[]) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id) continue;
    const inStarters = !m.folder || isProtectedFolder(m.folder) || m.folder === OLD_STARTERS;
    if (ids.has(m.id)) { if (!progress.has(m.id)) progress.set(m.id, m); }
    else if (m.test) { if (byTest.has(m.test)) legacy.push([m, byTest.get(m.test)!]); else moved.push([m.id, null]); }
    else if (inStarters && byName.has(m.name)) legacy.push([m, byName.get(m.name)!]);

    else if (!isBuiltinId(m.id)) own.push(m);
  }
  legacy.sort((a, b) => (a[0].created || 0) - (b[0].created || 0));
  for (const [m, id] of legacy) {
    if (!progress.has(id)) { progress.set(id, m); moved.push([m.id, id]); }
    else if (!m.test) own.push(m);
    else moved.push([m.id, null]); // a duplicate test board: just remove it
  }
  for (const m of own) {
    if (typeof m.name !== 'string') m.name = 'Untitled';
    if (!m.folder || isProtectedFolder(m.folder) || m.folder === OLD_STARTERS) m.folder = UPLOADS;
  }
  return { own, progress, moved };
}
