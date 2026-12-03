// Folders and board order: which folder a board is in, the order boards show in, Next board and Play random.
// Boards are library metas ({id, name, folder, progress, done, started, created}); folders are just names on them.

export const UPLOADS = 'Uploads';
export const STARTERS = 'Starter pictures';
export const MAX_FOLDER_NAME = 40;

export const folderOf = (m) => m.folder || UPLOADS;

/** The starter pictures folder is protected: it can't be renamed, deleted or receive other pictures, and its
 * pictures can't be renamed, moved or deleted. No other folder may take its name. */
export const isProtectedFolder = (name) => String(name || '').toLowerCase() === STARTERS.toLowerCase();
export const isProtectedBoard = (m) => isProtectedFolder(folderOf(m));

/** Played at least one move. Older saves have no `started`: any progress counts. */
export const isStarted = (m) => (m.started === undefined ? (m.progress || 0) > 0 : !!m.started);

/** 0 = in progress, 1 = untouched, 2 = completed. */
export const boardGroup = (m) => (m.done ? 2 : isStarted(m) ? 0 : 1);

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** In progress (highest % first), then untouched, then completed; ties alphabetical. */
export function compareBoards(a, b) {
  const ga = boardGroup(a), gb = boardGroup(b);
  if (ga !== gb) return ga - gb;
  if (ga === 0 && (a.progress || 0) !== (b.progress || 0)) return (b.progress || 0) - (a.progress || 0);
  return names.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The boards in `folder`, in play order. */
export const boardsIn = (metas, folder) => metas.filter((m) => folderOf(m) === folder).sort(compareBoards);

/**
 * Every folder that holds a board: [{name, boards (in play order), done, total, newest}], the folder with the most
 * recently added board first.
 */
export function folderList(metas) {
  const by = new Map();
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
  return list.sort((a, b) => b.newest - a.newest || names.compare(a.name, b.name));
}

/** The board to play after `current`: the first unfinished one in its folder's order, or null when none is left. */
export function nextBoard(metas, current) {
  const folder = folderOf(current);
  return boardsIn(metas, folder).find((m) => m.id !== current.id && !m.done) || null;
}

/** A random unfinished board from `boards`, or any of them when all are done. `rand` returns [0, 1). */
export function randomBoard(boards, rand = Math.random) {
  const open = boards.filter((m) => !m.done), pool = open.length ? open : boards;
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] : null;
}

/** Trimmed and shortened folder name ('' when blank). */
export const cleanFolderName = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, MAX_FOLDER_NAME);

/** `base`, or `base 2`, `base 3`… so that no existing folder has that name. */
export function uniqueFolderName(metas, base) {
  base = cleanFolderName(base) || 'New folder';
  const taken = new Set(metas.map((m) => folderOf(m).toLowerCase()).concat(STARTERS.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let k = 2; ; k++) {
    const suffix = ' ' + k, name = base.slice(0, MAX_FOLDER_NAME - suffix.length) + suffix;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Saves from before folders: starter pictures (by name) go to their folder, the rest to Uploads. Returns true if changed. */
export function migrateFolders(metas, starterNames) {
  const starters = new Set(starterNames);
  let changed = false;
  for (const m of metas) {
    if (m.folder) continue;
    m.folder = starters.has(m.name) ? STARTERS : UPLOADS;
    changed = true;
  }
  return changed;
}
