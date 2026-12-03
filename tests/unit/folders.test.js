import { describe, it, expect } from 'vitest';
import {
  UPLOADS, STARTERS, folderOf, boardGroup, compareBoards, boardsIn, folderList, nextBoard, randomBoard,
  uniqueFolderName, cleanFolderName, migrateFolders, isProtectedFolder, isProtectedBoard,
} from '../../src/core/folders.js';

let n = 0;
const board = (name, o = {}) => ({ id: 'b' + n++, name, folder: 'F', progress: 0, done: false, started: false, created: n, ...o });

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
});

describe('folders', () => {
  it('lists folders newest first with their boards in play order', () => {
    const metas = [
      board('a', { folder: 'Old', created: 1 }),
      board('b', { folder: 'New', created: 5, done: true }),
      board('c', { folder: 'New', created: 4 }),
      board('d', { created: 3, folder: undefined }),
    ];
    const list = folderList(metas);
    expect(list.map((f) => f.name)).toEqual(['New', UPLOADS, 'Old']);
    expect(list[0].boards.map((m) => m.name)).toEqual(['c', 'b']);
    expect([list[0].done, list[0].total]).toEqual([1, 2]);
    expect(folderOf(metas[3])).toBe(UPLOADS);
    expect(boardsIn(metas, 'Old').map((m) => m.name)).toEqual(['a']);
  });

  it('picks unique names for new folders', () => {
    const metas = [board('a', { folder: 'Cats' }), board('b', { folder: 'cats 2' })];
    expect(uniqueFolderName(metas, 'Dogs')).toBe('Dogs');
    expect(uniqueFolderName(metas, 'Cats')).toBe('Cats 3');
    expect(uniqueFolderName(metas, '   ')).toBe('New folder');
    expect(uniqueFolderName([board('a', { folder: 'x'.repeat(40) })], 'x'.repeat(50))).toBe('x'.repeat(38) + ' 2');
    expect(cleanFolderName('  two   words ')).toBe('two words');
    expect(uniqueFolderName([], 'starter Pictures')).toBe('starter Pictures 2'); // kept for the starters
  });

  it('protects the starter pictures folder', () => {
    expect(isProtectedFolder(STARTERS)).toBe(true);
    expect(isProtectedFolder('starter pictures')).toBe(true);
    expect(isProtectedFolder(UPLOADS)).toBe(false);
    expect(isProtectedBoard(board('Cactus', { folder: STARTERS }))).toBe(true);
    expect(isProtectedBoard(board('Mine', { folder: undefined }))).toBe(false);
  });

  it('moves boards from older saves into folders', () => {
    const metas = [{ name: 'Cactus' }, { name: 'My art' }, { name: 'Kept', folder: 'Mine' }];
    expect(migrateFolders(metas, ['Cactus', 'Sunset'])).toBe(true);
    expect(metas.map((m) => m.folder)).toEqual([STARTERS, UPLOADS, 'Mine']);
    expect(migrateFolders(metas, ['Cactus'])).toBe(false);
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
    expect(nextBoard(metas, metas[0]).name).toBe('Half');
    expect(nextBoard(metas, metas[1]).name).toBe('Untouched');
    expect(nextBoard(metas, metas[3])).toBeNull();
    expect(nextBoard([metas[0]], metas[0])).toBeNull();
  });

  it('chooses unfinished boards when there are any', () => {
    const f = boardsIn(metas, 'F');
    for (const r of [0, 0.3, 0.6, 0.999]) expect(randomBoard(f, () => r).done).toBe(false);
    expect(randomBoard(f, () => 0).name).toBe('Half');
    expect(randomBoard(f, () => 0.99).name).toBe('Untouched');
    expect(randomBoard([metas[0]], () => 0.5).name).toBe('Won');
    expect(randomBoard([], () => 0.5)).toBeNull();
  });
});
