import { describe, it, expect } from 'vitest';
import {
  UPLOADS, STARTERS, folderOf, boardGroup, compareBoards, boardsIn, folderList, nextBoard, randomBoard,
  uniqueFolderName, cleanFolderName, isProtectedFolder, isProtectedBoard, starterId, debugId, splitBuiltins, DEBUG, hasProgress,
  BOARD_SORTS, isBoardSort, boardComparer, completion,
} from '../../src/core/folders.ts';
import type { Meta } from '../../src/core/types.ts';
import type { BoardSort } from '../../src/core/folders.ts';
import { parseMetas } from '../../src/core/parse.ts';
import { asBoardId } from '../../src/core/brand.ts';

let n = 0;
const board = (name: string, o: { [K in keyof Meta]?: Meta[K] | undefined } = {}) => ({ id: 'b' + n++, name, folder: 'F', progress: 0, done: false, started: false, created: n, ...o }) as Meta;

describe('board order', () => {
  it('puts in-progress boards first by highest %, then untouched, then completed', () => {
    const list = [
      board('Done A', { done: true, progress: 1, started: true }),
      board('Fresh', {}),
      board('Low', { progress: 0.2, started: true }),
      board('High', { progress: 0.9, started: true }),
      board('Opened only', { progress: 0.05, started: false }), // scrambled board looked at, never moved
    ];
    expect(list.sort(compareBoards).map((m) => m.name)).toEqual(['High', 'Low', 'Fresh', 'Opened only', 'Done A']);
  });

  it('breaks ties alphabetically, ignoring case and reading numbers as numbers', () => {
    const list = [board('pic10'), board('Pic2'), board('apple'), board('b', { done: true }), board('a', { done: true })];
    expect(list.sort(compareBoards).map((m) => m.name)).toEqual(['apple', 'Pic2', 'pic10', 'a', 'b']);
    const same = [board('x', { progress: 0.5, started: true, name: 'Zed' }), board('x', { progress: 0.5, started: true, name: 'Abe' })];
    expect(same.sort(compareBoards).map((m) => m.name)).toEqual(['Abe', 'Zed']);
  });

  it('treats old saves without `started` as started when they have progress', () => {
    expect(boardGroup({ progress: 0.3 })).toBe(0);
    expect(boardGroup({ progress: 0 })).toBe(1);
    expect(boardGroup({ progress: 1, done: true })).toBe(2);
  });

  it('has progress to reset once started or completed, not when only opened', () => {
    expect(hasProgress(board('a', { started: true, progress: 0.1 }))).toBe(true);
    expect(hasProgress(board('b', { done: true, progress: 1 }))).toBe(true);
    expect(hasProgress(board('c'))).toBe(false);
    expect(hasProgress(board('d', { progress: 0.05, started: false }))).toBe(false);
    expect(hasProgress({ progress: 0.3 })).toBe(true); // older saves
  });
});

describe('folders', () => {
  it('lists Uploads first, then folders by name, then Built-in and Debug; boards in play order', () => {
    const metas = [
      board('a', { folder: 'Old', created: 1 }),
      board('b', { folder: 'New', created: 5, done: true }),
      board('c', { folder: 'New', created: 4 }),
      board('d', { created: 3, folder: undefined }),
    ];
    const list = folderList(metas);
    expect(list.map((f) => f.name)).toEqual([UPLOADS, 'New', 'Old']);
    expect(list[1]!.boards.map((m) => m.name)).toEqual(['c', 'b']);
    expect([list[1]!.done, list[1]!.total]).toEqual([1, 2]);
    const more = folderList([...metas, board('e', { folder: DEBUG }), board('f', { folder: STARTERS, created: 99 }),
      board('g', { folder: 'art 10' }), board('h', { folder: 'Art 2' }), board('i', { folder: 'zoo' })]);
    expect(more.map((f) => f.name)).toEqual([UPLOADS, 'Art 2', 'art 10', 'New', 'Old', 'zoo', STARTERS, DEBUG]);
    expect(folderOf(metas[3]!)).toBe(UPLOADS);
    expect(boardsIn(metas, 'Old').map((m) => m.name)).toEqual(['a']);
  });

  it('picks unique names for new folders', () => {
    const metas = [board('a', { folder: 'Cats' }), board('b', { folder: 'cats 2' })];
    expect(uniqueFolderName(metas, 'Dogs')).toBe('Dogs');
    expect(uniqueFolderName(metas, 'Cats')).toBe('Cats 3');
    expect(uniqueFolderName(metas, '   ')).toBe('New folder');
    expect(uniqueFolderName([board('a', { folder: 'x'.repeat(40) })], 'x'.repeat(50))).toBe('x'.repeat(38) + ' 2');
    expect(cleanFolderName('  two   words ')).toBe('two words');
    expect(uniqueFolderName([], 'built-IN')).toBe('built-IN 2'); // kept for the built-in folders
    expect(uniqueFolderName([], 'Debug')).toBe('Debug 2');
  });

  it('protects the Built-in and Debug folders', () => {
    expect(STARTERS).toBe('Built-in');
    expect(isProtectedFolder(STARTERS)).toBe(true);
    expect(isProtectedFolder('built-in')).toBe(true);
    expect(isProtectedFolder(DEBUG)).toBe(true);
    expect(isProtectedFolder(UPLOADS)).toBe(false);
    expect(isProtectedBoard(board('Cactus', { folder: STARTERS }))).toBe(true);
    expect(isProtectedBoard(board('2 beads', { folder: DEBUG }))).toBe(true);
    expect(isProtectedBoard(board('Mine', { folder: undefined }))).toBe(false);
  });

  it('separates built-in progress from the player\'s own boards', () => {
    const builtins = [{ id: starterId('Little heart'), name: 'Little heart' }, { id: starterId('Cactus'), name: 'Cactus' },
      { id: debugId('pair'), name: '2 beads', test: 'pair' }];
    expect(builtins[0]!.id).toBe('starter-little-heart');
    expect(builtins[2]!.id).toBe('debug-pair');
    const stored = [
      { id: 'u1', name: 'Mine', folder: 'Art', created: 9 },
      { id: 'old2', name: 'Cactus', created: 5, progress: 0.4 }, // a second "Cactus" before folders: the player's own
      { id: 'old1', name: 'Cactus', created: 1, progress: 0.7 }, // the seeded starter from an older save
      { id: 'u2', name: 'Loose', created: 3 }, // before folders: goes to Uploads
      { id: 'u3', name: 'Sneaky', folder: 'Built-in', created: 4 }, // not a starter: out of the protected folder
      { id: 'u4', name: 'Older preview', folder: 'Starter pictures', created: 2 }, // the starters' earlier folder name
      { id: 'starter-little-heart', name: 'Broken name', progress: 0.2, done: false, started: true },
      { id: 'starter-gone', name: 'Removed starter' },
      { id: 't1', name: '2 beads', test: 'pair', created: 6, done: true }, // a stored test board from before Debug
      { id: 't2', name: 'Old test', test: 'removed', created: 7 }, // a test board the code no longer has
      null, 'junk', { name: 'no id' },
    ];
    const parsed = parseMetas(stored);
    expect(parsed.dropped).toBe(3);
    const { own, progress, moved } = splitBuiltins(parsed.metas, builtins);
    expect(own.map((m) => `${m.id} ${m.folder}`)).toEqual(['u1 Art', 'u2 Uploads', 'u3 Uploads', 'u4 Uploads', 'old2 Uploads']);
    expect(progress.get(asBoardId('starter-cactus'))!.progress).toBe(0.7);
    expect(progress.get(asBoardId('starter-little-heart'))!.started).toBe(true);
    expect(progress.get(asBoardId('debug-pair'))!.done).toBe(true);
    expect(moved).toEqual([['t2', null], ['old1', 'starter-cactus'], ['t1', 'debug-pair']]);
    expect(splitBuiltins(parseMetas(null).metas, builtins)).toEqual({ own: [], progress: new Map(), moved: [] });
  });
});

describe('next and random board', () => {
  const metas = [
    board('Won', { done: true, progress: 1, started: true }),
    board('Half', { progress: 0.5, started: true }),
    board('Untouched'),
    board('Elsewhere', { folder: 'Other' }),
  ];

  it('goes to the first unfinished board in the same folder', () => {
    expect(nextBoard(metas, metas[0]!)!.name).toBe('Half');
    expect(nextBoard(metas, metas[1]!)!.name).toBe('Untouched');
    expect(nextBoard(metas, metas[3]!)!).toBeNull();
    expect(nextBoard([metas[0]!], metas[0]!)!).toBeNull();
  });

  it('chooses unfinished boards when there are any', () => {
    const f = boardsIn(metas, 'F');
    for (const r of [0, 0.3, 0.6, 0.999]) expect(randomBoard(f, () => r)!.done).toBe(false);
    expect(randomBoard(f, () => 0)!.name).toBe('Half');
    expect(randomBoard(f, () => 0.99)!.name).toBe('Untouched');
    expect(randomBoard([metas[0]!], () => 0.5)!.name).toBe('Won');
    expect(randomBoard([], () => 0.5)!).toBeNull();
  });
});

describe('sort modes', () => {
  const metas = [
    board('pic10', { colors: 3, cells: 50, progress: 0.5, started: true }),
    board('Apple', { colors: 8, cells: 20, done: true, progress: 1, started: true }),
    board('pic2', { colors: 3, cells: 900 }),
    board('banana', { colors: 1, cells: 50 }),
    board('Other', { folder: 'G', colors: 1, cells: 1 }),
  ];
  const order = (sort?: BoardSort) => boardsIn(metas, 'F', sort).map((m) => m.name);

  it('offers Default, Name, Colors, Beads and Completion', () => {
    expect(BOARD_SORTS.map((s) => s.label)).toEqual(['Default', 'Name', 'Colors', 'Beads', 'Completion']);
    expect(isBoardSort('beads')).toBe(true);
    expect(isBoardSort('size')).toBe(false);
    expect(boardComparer('default')).toBe(compareBoards);
  });

  it('orders by progress, name, fewest colors or fewest beads, ties alphabetical', () => {
    expect(order()).toEqual(['pic10', 'banana', 'pic2', 'Apple']);
    expect(order('default')).toEqual(order());
    expect(order('name')).toEqual(['Apple', 'banana', 'pic2', 'pic10']);
    expect(order('colors')).toEqual(['banana', 'pic2', 'pic10', 'Apple']);
    expect(order('beads')).toEqual(['Apple', 'banana', 'pic10', 'pic2']);
    expect(order('progress')).toEqual(['banana', 'pic2', 'pic10', 'Apple']);
  });

  it('reverses every sort but the default, keeping ties alphabetical', () => {
    const rev = (sort: BoardSort) => boardsIn(metas, 'F', sort, true).map((m) => m.name);
    expect(rev('default')).toEqual(order('default'));
    expect(rev('name')).toEqual(['pic10', 'pic2', 'banana', 'Apple']);
    expect(rev('colors')).toEqual(['Apple', 'pic2', 'pic10', 'banana']);
    expect(rev('beads')).toEqual(['pic2', 'banana', 'pic10', 'Apple']);
    expect(rev('progress')).toEqual(['Apple', 'pic10', 'banana', 'pic2']);
  });

  it('counts completion: done is 100%, untouched is 0% even when looked at', () => {
    expect(completion(board('x', { done: true, progress: 0.99 }))).toBe(1);
    expect(completion(board('x', { started: true, progress: 0.4 }))).toBe(0.4);
    expect(completion(board('x', { started: false, progress: 0.05 }))).toBe(0);
    expect(completion({ progress: 0.3 })).toBe(0.3); // old saves without `started`
  });

  it('puts boards without counts first instead of failing', () => {
    const list = [board('b', { colors: 2, cells: 2 }), board('a')];
    expect(list.sort(boardComparer('colors')).map((m) => m.name)).toEqual(['a', 'b']);
  });

  it('plays the next unfinished board after the current one in the chosen order, wrapping around', () => {
    const [p10, apple, p2, banana] = metas as [Meta, Meta, Meta, Meta];
    expect(nextBoard(metas, banana, 'name')!.name).toBe('pic2');
    expect(nextBoard(metas, p2, 'name')!.name).toBe('pic10');
    expect(nextBoard(metas, p10, 'name')!.name).toBe('banana'); // past the end: wraps, skipping the finished Apple
    expect(nextBoard(metas, apple, 'beads')!.name).toBe('banana');
    expect(nextBoard(metas, p2, 'beads')!.name).toBe('banana');
    expect(nextBoard([apple], apple, 'name')!).toBeNull();
    expect(nextBoard(metas, apple)!.name).toBe('pic10'); // default: first unfinished, as before
    expect(nextBoard(metas, p2, 'name', true)!.name).toBe('banana');
    expect(nextBoard(metas, banana, 'name', true)!.name).toBe('pic10'); // wraps past the finished Apple
  });
});
