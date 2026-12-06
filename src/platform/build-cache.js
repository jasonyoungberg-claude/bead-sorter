// Downloaded web builds kept on the Android device: each build folder describes itself in a saved.json (written last,
// so a folder without one is an unfinished download). PR builds are cached per PR and reused until the PR's build
// changes; the main update records whether it has booted, so it can be found again even without localStorage.
// The pure helpers (which builds to keep, which cached build to reuse) are unit-tested; the rest uses Filesystem.
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

export const MAIN_ROOT = 'builds'; // main updates (and PR builds downloaded before the cache existed)
// PR builds. A folder of its own, so a PR build made before the cache existed (whose cleanup empties builds/) leaves
// the cache alone; its path still contains /builds/, which is how every version spots a downloaded build running.
export const PR_ROOT = 'pr-cache/builds';
export const MAX_PR_BUILDS = 10; // about 250 KB each
const INFO = 'saved.json';

const fsOpts = (path) => ({ path, directory: Directory.Data });

/** A path without its trailing '/'. The Filesystem plugin ends a folder's URI with '/', but Capacitor's server path
 * and the folder names here have none, and comparing the two would never match (so the running build was deleted). */
export const trimSlash = (path) => path.replace(/\/+$/, '');

/** Absolute path of a folder in app files, as Capacitor's WebView.setServerBasePath wants it (no trailing '/'). */
export async function absPath(path) {
  const { uri } = await Filesystem.getUri(fsOpts(path));
  return trimSlash(decodeURIComponent(uri.replace(/^file:\/\//, '')));
}

/** Write a build folder's saved.json: its build.json without the file list, plus `extra` (pr, saved and used times,
 * confirmed). */
export async function writeInfo(dir, build, extra = {}) {
  const { files, ...info } = build;
  await Filesystem.writeFile({ ...fsOpts(`${dir}/${INFO}`), data: JSON.stringify({ ...info, ...extra }),
    encoding: Encoding.UTF8, recursive: true });
}

async function readInfo(dir) {
  try { return JSON.parse((await Filesystem.readFile({ ...fsOpts(`${dir}/${INFO}`), encoding: Encoding.UTF8 })).data); }
  catch { return null; }
}

/** Every folder under root: [{dir, name, info}], info null for an unfinished or pre-cache download. */
export async function listFolders(root) {
  let files = [];
  try { ({ files } = await Filesystem.readdir(fsOpts(root))); } catch { return []; } // no folder yet
  const out = [];
  for (const f of files) {
    if (f.type === 'file') continue;
    out.push({ dir: `${root}/${f.name}`, name: f.name, info: await readInfo(`${root}/${f.name}`) });
  }
  return out;
}

export const removeFolder = (dir) => Filesystem.rmdir({ ...fsOpts(dir), recursive: true }).catch(() => {});
export const pathExists = (dir) => Filesystem.stat(fsOpts(dir)).then(() => true, () => false);

// ---------- pure helpers ----------

const bySaved = (a, b) => (b.info.saved || 0) - (a.info.saved || 0);
const byUsed = (a, b) => (b.info.used || 0) - (a.info.used || 0);

/** The cached build of PR #n that this app can run (the newest download if there are several), or null. */
export function cachedPr(entries, n, native) {
  return entries.filter((e) => e.info && e.info.pr === n && e.info.native === native).sort(bySaved)[0] || null;
}

/**
 * Which PR cache folders to keep: the newest runnable download of each PR, the most recently used `max` of those,
 * without PRs known to be closed (`open`: a Set of open PR numbers, or null when the list couldn't load), plus the
 * folder that is running. Everything else (older builds of a PR, other native fingerprints, unfinished downloads)
 * goes.
 */
export function prKeep(entries, { native, running = null, open = null, max = MAX_PR_BUILDS }) {
  const newest = new Map(); // PR number → its newest download
  for (const e of entries.filter((e) => e.info && e.info.native === native && Number.isInteger(e.info.pr)
    && (!open || open.has(e.info.pr))).sort(bySaved)) if (!newest.has(e.info.pr)) newest.set(e.info.pr, e);
  const keep = new Set([...newest.values()].sort(byUsed).slice(0, max).map((e) => e.dir));
  for (const e of entries) if (running && trimSlash(running).endsWith(`/${e.dir}`)) keep.add(e.dir);
  return keep;
}

/** The newest main update in builds/ that has booted, runs on this APK and is newer than the APK's own build. */
export function bestMain(entries, native, installed) {
  return entries.filter((e) => e.info && e.info.confirmed && e.info.channel === 'main' && e.info.native === native
    && e.info.build > installed).sort((a, b) => b.info.build - a.info.build)[0] || null;
}
