// Downloaded web builds kept on the Android device: each build folder describes itself in a saved.json (written last,
// so a folder without one is an unfinished download). PR builds are cached per PR and reused until the PR's build
// changes; the main update records whether it has booted, so it can be found again even without localStorage.
// The pure helpers (which builds to keep, which cached build to reuse) are unit-tested; the rest uses Filesystem.
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import type { FileInfo } from '@capacitor/filesystem';
import type { BuildInfo } from './build-info.ts';
import { asRecord } from '../core/parse.ts';

/** A build.json: the build info plus every file of the site (dist/build.json, written by vite.config.ts). */
export interface RemoteBuild extends BuildInfo { files?: string[] }
/** A downloaded build's saved.json: its build.json without the file list, plus what the device knows about it. */
export interface SavedInfo extends Omit<RemoteBuild, 'files'> {
  pr?: number; title?: string; branch?: string; saved?: number; used?: number; confirmed?: boolean;
}
/** A folder under a builds root; info is null for an unfinished or pre-cache download. */
export interface CacheEntry { dir: string; name: string; info: SavedInfo | null }
type Ready = CacheEntry & { info: SavedInfo };

export const MAIN_ROOT = 'builds'; // main updates (and PR builds downloaded before the cache existed)
// PR builds. A folder of its own, so a PR build made before the cache existed (whose cleanup empties builds/) leaves
// the cache alone; its path still contains /builds/, which is how every version spots a downloaded build running.
export const PR_ROOT = 'pr-cache/builds';
export const MAX_PR_BUILDS = 10; // about 250 KB each
const INFO = 'saved.json';

const fsOpts = (path: string) => ({ path, directory: Directory.Data });

/** A path without its trailing '/'. The Filesystem plugin ends a folder's URI with '/', but Capacitor's server path
 * and the folder names here have none, and comparing the two would never match (so the running build was deleted). */
export const trimSlash = (path: string) => path.replace(/\/+$/, '');

/** Absolute path of a folder in app files, as Capacitor's WebView.setServerBasePath wants it (no trailing '/'). */
export async function absPath(path: string) {
  const { uri } = await Filesystem.getUri(fsOpts(path));
  return trimSlash(decodeURIComponent(uri.replace(/^file:\/\//, '')));
}

/** Write a build folder's saved.json: its build.json without the file list, plus `extra` (pr, saved and used times,
 * confirmed). */
export async function writeInfo(dir: string, build: RemoteBuild, extra: Partial<SavedInfo> = {}) {
  const { files, ...info } = build;
  await Filesystem.writeFile({ ...fsOpts(`${dir}/${INFO}`), data: JSON.stringify({ ...info, ...extra }),
    encoding: Encoding.UTF8, recursive: true });
}

async function readInfo(dir: string): Promise<SavedInfo | null> {
  try {
    return parseSavedInfo(JSON.parse((await Filesystem.readFile({ ...fsOpts(`${dir}/${INFO}`), encoding: Encoding.UTF8 })).data as string));
  }
  catch { return null; }
}

const str = (x: unknown) => (typeof x === 'string' ? x : undefined);
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/** A build.json's build info (from Pages, pr/index.json or a saved.json), or null if it isn't one. */
export function parseBuildInfo(x: unknown): BuildInfo | null {
  const o = asRecord(x);
  if (!o) return null;
  const { version, build, commit, channel, updateUrl, siteUrl, native } = o;
  if (typeof version !== 'string' || !Number.isSafeInteger(build) || typeof commit !== 'string') return null;
  const b: BuildInfo = { version, build: build as number, commit, channel: str(channel) ?? '', updateUrl: str(updateUrl) ?? '' };
  if (typeof siteUrl === 'string') b.siteUrl = siteUrl;
  if (typeof native === 'string') b.native = native;
  return b;
}

/** A build.json from Pages, with its file list when it has one. */
export function parseRemoteBuild(x: unknown): RemoteBuild | null {
  const b = parseBuildInfo(x), files = asRecord(x)?.['files'];
  if (!b) return null;
  return Array.isArray(files) && files.every((f) => typeof f === 'string') ? { ...b, files } : b;
}

/** A saved.json, or null if it isn't one (an unfinished download then). */
export function parseSavedInfo(x: unknown): SavedInfo | null {
  const b = parseBuildInfo(x), o = asRecord(x);
  if (!b || !o) return null;
  const s: SavedInfo = b;
  const pr = num(o['pr']), title = str(o['title']), branch = str(o['branch']), saved = num(o['saved']), used = num(o['used']);
  if (pr !== undefined) s.pr = pr;
  if (title !== undefined) s.title = title;
  if (branch !== undefined) s.branch = branch;
  if (saved !== undefined) s.saved = saved;
  if (used !== undefined) s.used = used;
  if (typeof o['confirmed'] === 'boolean') s.confirmed = o['confirmed'];
  return s;
}

/** Every folder under root: [{dir, name, info}], info null for an unfinished or pre-cache download. */
export async function listFolders(root: string): Promise<CacheEntry[]> {
  let files: FileInfo[] = [];
  try { ({ files } = await Filesystem.readdir(fsOpts(root))); } catch { return []; } // no folder yet
  const out: CacheEntry[] = [];
  for (const f of files) {
    if (f.type === 'file') continue;
    out.push({ dir: `${root}/${f.name}`, name: f.name, info: await readInfo(`${root}/${f.name}`) });
  }
  return out;
}

export const removeFolder = (dir: string) => Filesystem.rmdir({ ...fsOpts(dir), recursive: true }).catch(() => {});
export const pathExists = (dir: string) => Filesystem.stat(fsOpts(dir)).then(() => true, () => false);

// ---------- pure helpers ----------

const bySaved = (a: Ready, b: Ready) => (b.info.saved || 0) - (a.info.saved || 0);
const byUsed = (a: Ready, b: Ready) => (b.info.used || 0) - (a.info.used || 0);

/** The cached build of PR #n that this app can run (the newest download if there are several), or null. */
export function cachedPr(entries: CacheEntry[], n: number, native: string | undefined): Ready | null {
  return (entries.filter((e) => e.info && e.info.pr === n && e.info.native === native) as Ready[])
    .sort(bySaved)[0] || null;
}

/**
 * Which PR cache folders to keep: the newest runnable download of each PR, the most recently used `max` of those,
 * without PRs known to be closed (`open`: a Set of open PR numbers, or null when the list couldn't load), plus the
 * folder that is running. Everything else (older builds of a PR, other native fingerprints, unfinished downloads)
 * goes.
 */
export function prKeep(entries: CacheEntry[], { native, running = null, open = null, max = MAX_PR_BUILDS }:
  { native: string | undefined; running?: string | null; open?: Set<number> | null; max?: number }) {
  const newest = new Map<number, Ready>(); // PR number → its newest download
  for (const e of (entries.filter((e) => e.info && e.info.native === native && Number.isInteger(e.info.pr)
    && (!open || open.has(e.info.pr!))) as Ready[]).sort(bySaved)) {
    if (!newest.has(e.info.pr!)) newest.set(e.info.pr!, e);
  }

  const keep = new Set([...newest.values()].sort(byUsed).slice(0, max).map((e) => e.dir));
  for (const e of entries) if (running && trimSlash(running).endsWith(`/${e.dir}`)) keep.add(e.dir);
  return keep;
}

/** The newest main update in builds/ that has booted, runs on this APK and is newer than the APK's own build. */
export function bestMain(entries: CacheEntry[], native: string | undefined, installed: number): Ready | null {
  return (entries.filter((e) => e.info && e.info.confirmed && e.info.channel === 'main' && e.info.native === native
    && e.info.build > installed) as Ready[]).sort((a, b) => b.info.build - a.info.build)[0] || null;

}
