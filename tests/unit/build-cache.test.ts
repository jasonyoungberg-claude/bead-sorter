import { describe, it, expect } from 'vitest';
import { cachedPr, prKeep, bestMain, PR_ROOT, MAIN_ROOT, parseBuildInfo, parseRemoteBuild, parseSavedInfo }
  from '../../src/platform/build-cache.ts';
import { dirOf, parsePreview } from '../../src/platform/builds.ts';
import type { CacheEntry, SavedInfo } from '../../src/platform/build-cache.ts';

const NATIVE = 'aaaaaaaaaaaa';
const pr = (name: string, pr: number, saved: number, extra = {}): CacheEntry => ({ dir: `${PR_ROOT}/${name}`, name,
  info: { pr, saved, used: saved, commit: name, native: NATIVE, ...extra } as SavedInfo });

describe('PR build cache', () => {
  const entries: CacheEntry[] = [
    pr('pr-5-old', 5, 100), pr('pr-5-new', 5, 300), pr('pr-7-a', 7, 200),
    pr('pr-8-x', 8, 400, { native: 'bbbbbbbbbbbb' }), // made for another APK
    { dir: `${PR_ROOT}/pr-9-partial`, name: 'pr-9-partial', info: null }, // unfinished download
  ];

  it('reuses the newest download of a PR that this app can run', () => {
    expect(cachedPr(entries, 5, NATIVE)!.dir).toBe(`${PR_ROOT}/pr-5-new`);
    expect(cachedPr(entries, 7, NATIVE)!.dir).toBe(`${PR_ROOT}/pr-7-a`);
    expect(cachedPr(entries, 8, NATIVE)!).toBe(null);
    expect(cachedPr(entries, 9, NATIVE)!).toBe(null);
    const reopened = [pr('pr-5-old', 5, 100, { used: 900 }), pr('pr-5-new', 5, 300)]; // the old one opened offline
    expect(cachedPr(reopened, 5, NATIVE)!.dir).toBe(`${PR_ROOT}/pr-5-new`);
  });

  it('keeps one build per PR, drops other APKs and unfinished downloads', () => {
    expect([...prKeep(entries, { native: NATIVE })].sort()).toEqual([`${PR_ROOT}/pr-5-new`, `${PR_ROOT}/pr-7-a`]);
  });

  it('keeps the most recently used PRs up to the limit, and always the running build', () => {
    expect([...prKeep(entries, { native: NATIVE, max: 1 })]).toEqual([`${PR_ROOT}/pr-5-new`]);
    const running = `/data/user/0/app/files/${PR_ROOT}/pr-5-old`;
    expect(prKeep(entries, { native: NATIVE, max: 1, running }).has(`${PR_ROOT}/pr-5-old`)).toBe(true);
  });

  it('drops closed PRs once the list of open ones is known', () => {
    expect([...prKeep(entries, { native: NATIVE, open: new Set([7]) })]).toEqual([`${PR_ROOT}/pr-7-a`]);
  });
});

describe('main update records', () => {
  const main = (name: string, build: number, extra = {}): CacheEntry => ({ dir: `${MAIN_ROOT}/${name}`, name,
    info: { channel: 'main', build, native: NATIVE, confirmed: true, ...extra } as SavedInfo });

  it('finds the newest booted main update that is newer than the APK', () => {
    const entries = [main('main-a', 90), main('main-b', 95), main('main-c', 99, { confirmed: false }),
      main('main-d', 98, { native: 'bbbbbbbbbbbb' }), main('pr-3-x', 97, { channel: 'pr-3' })];
    expect(bestMain(entries, NATIVE, 80)!.dir).toBe(`${MAIN_ROOT}/main-b`);
    expect(bestMain(entries, NATIVE, 95)!).toBe(null); // the APK's own build is as new
  });

  it('turns a build path into its folder in app files', () => {
    expect(dirOf(`/data/user/0/app/files/${MAIN_ROOT}/main-abc-1`)).toBe(`${MAIN_ROOT}/main-abc-1`);
    expect(dirOf(`/data/user/0/app/files/${PR_ROOT}/pr-5-abc-1`)).toBe(`${PR_ROOT}/pr-5-abc-1`);
  });
});

describe('parsing build.json, saved.json and pr/index.json', () => {
  const info = { version: '1.2.0', build: 300, commit: 'abc1234', channel: 'main', updateUrl: 'u', native: NATIVE };
  it('reads build info and drops what is not one', () => {
    expect(parseBuildInfo(info)).toEqual(info);
    expect(parseBuildInfo({ ...info, channel: 4, extra: 1 })).toEqual({ ...info, channel: '' });
    expect(parseBuildInfo({ ...info, build: '300' })).toBeNull();
    expect(parseBuildInfo(null)).toBeNull();
  });
  it('keeps a file list only if it is one', () => {
    expect(parseRemoteBuild({ ...info, files: ['index.html'] })?.files).toEqual(['index.html']);
    expect(parseRemoteBuild({ ...info, files: [1] })).toEqual(info);
  });
  it('reads saved.json fields of the right type', () => {
    expect(parseSavedInfo({ ...info, pr: 5, title: 'T', saved: 9, confirmed: true, used: 'x' }))
      .toEqual({ ...info, pr: 5, title: 'T', saved: 9, confirmed: true });
    expect(parseSavedInfo({ pr: 5 })).toBeNull(); // an unfinished download
  });
  it('reads pr/index.json entries', () => {
    expect(parsePreview({ number: 7, title: 'Fix', build: info, apk: true }))
      .toEqual({ number: 7, title: 'Fix', branch: '', sha: '', updated: '', build: info, apk: true });
    expect(parsePreview({ number: 7, build: null })?.build).toBeNull();
    expect(parsePreview({ title: 'no number' })).toBeNull();
  });
});
