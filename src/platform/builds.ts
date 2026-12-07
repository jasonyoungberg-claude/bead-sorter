// Downloaded web builds for the Android app: fetch a web build from GitHub Pages (main's for updates, a PR preview's
// for testing) into app files and point Capacitor's local server at it, or go back to main. Only builds whose native
// fingerprint matches this app's (scripts/native-fingerprint.ts) can run, since those need no new APK.
// PR builds stay cached on the device (platform/build-cache.ts), so opening one again needs no download, even offline,
// until the PR's build changes.
//
// Safety: PR builds are never persisted, so every launch of the app starts on main (a broken PR build is left by
// restarting the app). A main update is persisted only once it has booted and calls confirmBuild(); if it crashes
// before that, restarting brings back the previous build. Installing a new APK always resets to its own build.
import { Capacitor, WebView } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { BUILD } from './build-info.ts';
import { MAIN_ROOT, PR_ROOT, absPath, writeInfo, listFolders, removeFolder, pathExists, cachedPr, prKeep,
  bestMain, trimSlash, parseBuildInfo, parseRemoteBuild } from './build-cache.ts';
import { asRecord } from '../core/parse.ts';
import type { RemoteBuild, SavedInfo, CacheEntry } from './build-cache.ts';
import type { BuildInfo } from './build-info.ts';

/** An open PR's preview from pr/index.json (scripts/pages-index.ts): its build.json without the file list (null
 * before the preview was built) and whether it has a test APK. */
export interface Preview {
  number: number; title: string; branch: string; sha: string; updated: string; build: BuildInfo | null; apk: boolean;
}
/** One entry of pr/index.json, or null if it has no PR number. */
export function parsePreview(x: unknown): Preview | null {
  const o = asRecord(x), n = o?.['number'];
  if (!o || !Number.isSafeInteger(n)) return null;
  const s = (k: string) => { const v = o[k]; return typeof v === 'string' ? v : ''; };
  return { number: n as number, title: s('title'), branch: s('branch'), sha: s('sha'), updated: s('updated'),
    build: parseBuildInfo(o['build']), apk: o['apk'] === true };
}
/** The main update to come back to: where it is and which build it is. */
export interface MainRecord {
  path: string; dir: string; build: number; commit: string; version: string; native?: string | undefined;
}
type Progress = (done: number, total: number) => void;

/** A MainRecord as stored in localStorage, or null. */
function parseMainRecord(x: unknown): MainRecord | null {
  const b = parseBuildInfo(x), o = asRecord(x), path = o?.['path'], dir = o?.['dir'];
  if (!b || typeof path !== 'string') return null;
  return { path, dir: typeof dir === 'string' ? dir : '', build: b.build, commit: b.commit, version: b.version, native: b.native };
}

const BUNDLED = 'public'; // Capacitor's asset path for the web build inside the APK
// localStorage: {path, dir, build, commit, version, native} of the last booted main update. The update's own folder
// also records that (saved.json), which savedMain() falls back on; this key stays for PR builds made before that.
const MAIN_KEY = 'bs-main-build';
const TRY_KEY = 'bs-main-try'; // localStorage: folder of the saved main update the APK's build last reopened
const RESTORED_KEY = 'bs-main-restored'; // sessionStorage: this session reopened the saved update at startup
const ERROR_KEY = 'bs-build-error'; // localStorage: why the last confirmBuild() failed, for the PR builds dialog

export const buildSwitchSupported = () => Capacitor.isNativePlatform() && !!BUILD.siteUrl && !!BUILD.native;

/** Can this app run that build without a new APK? `build` is a build.json (or its entry in pr/index.json). */
export const isCompatible = (build: { native?: string | undefined } | null | undefined) => !!build && !!build.native && build.native === BUILD.native;

const LIST_TIMEOUT = 8000, FILE_TIMEOUT = 30000; // ms; offline, Android's WebView can wait a long time before failing

/** Thrown when the person cancels a download (`signal` aborted); callers can tell it from a failure by its name. */
export class Cancelled extends Error {
  constructor() { super('Cancelled'); this.name = 'Cancelled'; }
}

/**
 * fetch() without caches that gives up after `ms` ("No connection") or when `signal` aborts (Cancelled), and reads the
 * body with `read` within the same time.
 */
async function fetchFresh<T = ArrayBuffer>(url: string, { signal, ms = LIST_TIMEOUT,
  read = (res: Response) => res.arrayBuffer() as Promise<T> }: { signal?: AbortSignal | undefined; ms?: number;
  read?: (res: Response) => Promise<T> } = {}): Promise<T> {
  if (signal && signal.aborted) throw new Cancelled();
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
  const stop = () => ctl.abort();
  if (signal) signal.addEventListener('abort', stop);
  try {
    const fresh = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
    const res = await fetch(fresh, { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await read(res);
  } catch (e) {
    if (signal && signal.aborted) throw new Cancelled();
    if (timedOut) throw new Error('No connection (timed out)');
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}
/** JSON from the site, as it is there: callers check its shape. */
const getJSON = (url: string, signal?: AbortSignal) => fetchFresh<unknown>(url, { signal, read: (res) => res.json() });

/** A downloaded build's folder can be served only while its index.html is there: Capacitor answers a missing one
 * with "Webpage not available (ERR_CONNECTION_REFUSED)". */
const hasIndex = (dir: string) => pathExists(`${dir}/index.html`);

/** Reload into a downloaded build's folder, after checking that its files are still there. */
async function serveFolder(dir: string) {
  if (!await hasIndex(dir)) throw new Error("That build's files are missing; download it again");
  await WebView.setServerBasePath({ path: await absPath(dir) });
}

/** Open PR previews, newest first: [{number, title, branch, sha, updated, build, apk}]. Throws when offline. */
export async function listPreviews(signal?: AbortSignal): Promise<Preview[]> {
  const list = await getJSON(new URL('pr/index.json', BUILD.siteUrl).href, signal);
  return (Array.isArray(list) ? list : []).map(parsePreview).filter((p) => p !== null);
}

/** Path of the downloaded build being served (no trailing '/'), or null when running the build inside the APK.
 * Builds before this fix were opened with a trailing '/', which Capacitor keeps. */
export async function runningDownload() {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { path } = await WebView.getServerBasePath();
    return path && path.includes(`/${MAIN_ROOT}/`) ? trimSlash(path) : null;
  } catch { return null; }
}

/** The folder in app files (e.g. builds/main-…) of an absolute build path. */
export function dirOf(path: string) {
  path = trimSlash(path);
  const i = path.indexOf(`/${PR_ROOT}/`);
  return i >= 0 ? path.slice(i + 1) : path.slice(path.lastIndexOf(`/${MAIN_ROOT}/`) + 1);
}

function toB64(u8: Uint8Array) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}

/** Every asset index.html loads must be in the file list, or Pages is still publishing a newer push. */
export function missingAssets(indexHtml: string, files: string[]) {
  const have = new Set(files);
  return [...indexHtml.matchAll(/(?:src|href)="(?:\.\/)?([^":?#]+)"/g)].map((m) => m[1]!)
    .filter((f) => !have.has(f));
}

/**
 * Download the build described by `build` (its build.json) from `base` into <root>/<name>-…, finishing with its
 * saved.json (`build` plus `extra`); returns the folder's absolute path.
 */
async function download(base: string, build: RemoteBuild, root: string, name: string, extra: Partial<SavedInfo>,
  onProgress: Progress, signal?: AbortSignal) {
  if (!isCompatible(build)) throw new Error('This build needs a new APK');
  const files = build.files || [];
  if (!files.includes('index.html')) throw new Error('The build has no index.html');
  const dir = `${root}/${name}-${build.commit}-${Date.now().toString(36)}`;
  try {
    let indexHtml = '';
    for (let i = 0; i < files.length; i++) {
      let bytes;
      try { bytes = new Uint8Array(await fetchFresh(base + files[i], { signal, ms: FILE_TIMEOUT })); } catch (e) {
        throw e instanceof Cancelled ? e : new Error(`Download failed: ${(e as Error).message || e}`);
      }
      if (files[i] === 'index.html') indexHtml = new TextDecoder().decode(bytes);
      await Filesystem.writeFile({ path: `${dir}/${files[i]}`, data: toB64(bytes), directory: Directory.Data,
        recursive: true });
      onProgress(i + 1, files.length);
    }
    if (missingAssets(indexHtml, files).length) throw new Error('The build is still publishing; try again in a minute');
    if (signal && signal.aborted) throw new Cancelled();
    await writeInfo(dir, build, extra); // last: a folder without it is an unfinished download
  } catch (e) {
    await removeFolder(dir);
    throw e;
  }
  return absPath(dir);
}

// ---------- PR builds ----------

/** PR builds cached on this device that this app can run, most recently used first: [{number, title, branch, commit,
 * build, used}]. Works offline. */
export async function cachedPreviews() {
  if (!Capacitor.isNativePlatform()) return [];
  const entries = await listFolders(PR_ROOT);
  const keep = prKeep(entries, { native: BUILD.native });
  // Without `running`, prKeep keeps only folders that have their saved.json.
  return (entries.filter((e) => keep.has(e.dir)) as (CacheEntry & { info: SavedInfo })[]).map(({ info }) => ({
    number: info.pr!, title: info.title || '', branch: info.branch || '', commit: info.commit, build: info.build,
    used: info.used || 0 }))

    .sort((a, b) => b.used - a.used);
}

/** Delete cached builds of PRs that are no longer open (`open`: their numbers, from listPreviews()). */
export async function forgetClosedPreviews(open: Iterable<number>) {
  if (!Capacitor.isNativePlatform()) return;
  const entries = await listFolders(PR_ROOT);
  const keep = prKeep(entries, { native: BUILD.native, running: await runningDownload(), open: new Set(open) });
  for (const e of entries) if (!keep.has(e.dir)) await removeFolder(e.dir);
}

/**
 * Reload the app into PR #n's web build: the cached one if it is still the PR's latest build (or the PR's build
 * can't be checked because the device is offline), otherwise a fresh download. `about` ({title, branch}) is kept
 * with the cached build for the offline list. onProgress(done, total) reports files downloaded; aborting `signal`
 * cancels (rejects with Cancelled, nothing changes). Resolves with {cached, offline} just before the reload; rejects
 * with a readable message.
 */
export async function switchToPreview(n: number, { onProgress = () => {}, about = {}, signal }:
  { onProgress?: Progress; about?: { title?: string; branch?: string }; signal?: AbortSignal } = {}) {
  const base = new URL(`pr/${n}/`, BUILD.siteUrl).href;
  let cached = cachedPr(await listFolders(PR_ROOT), n, BUILD.native);
  if (cached && !await hasIndex(cached.dir)) cached = null;
  let build: RemoteBuild | null = null;
  try {
    build = parseRemoteBuild(await getJSON(base + 'build.json', signal));
    if (!build) throw new Error("The build's build.json is damaged");
  } catch (e) {
    if (!cached || e instanceof Cancelled) throw e;
  }
  if (build && !isCompatible(build)) throw new Error(`PR #${n} needs a new APK`);
  const was: Partial<SavedInfo> = cached ? cached.info : {};
  const extra: Partial<SavedInfo> = { pr: n, title: about.title || was.title || '', branch: about.branch || was.branch || '',
    used: Date.now() };
  if (cached && (!build || build.commit === cached.info.commit)) {
    if (signal && signal.aborted) throw new Cancelled();
    await writeInfo(cached.dir, cached.info, extra).catch(() => {}); // most recently used: cached the longest
    await serveFolder(cached.dir);
    return { cached: true, offline: !build };
  }
  extra.saved = Date.now(); // the newest download of a PR is the one it keeps
  const path = await download(base, build!, PR_ROOT, `pr-${n}`, extra, onProgress, signal);
  if (signal && signal.aborted) throw new Cancelled();
  await WebView.setServerBasePath({ path });
  return { cached: false, offline: false };
}

// ---------- main: updates without reinstalling ----------

/** Main's current build.json on Pages (with its file list). Throws when offline. */
export async function latestMain(signal?: AbortSignal): Promise<RemoteBuild> {
  const build = parseRemoteBuild(await getJSON(new URL('build.json', BUILD.siteUrl).href, signal));
  if (!build) throw new Error("Main's build.json is damaged");
  return build;
}

/** Download a newer main web build (a build.json from latestMain()) and reload into it. Same options and contract
 * as switchToPreview(). */
export async function installMain(build: RemoteBuild,
  { onProgress = () => {}, signal }: { onProgress?: Progress; signal?: AbortSignal } = {}) {
  const path = await download(new URL('./', BUILD.siteUrl).href, build, MAIN_ROOT, 'main', {}, onProgress, signal);
  if (signal && signal.aborted) throw new Cancelled();
  await WebView.setServerBasePath({ path });
}

/** The APK's own build number (Android versionCode). */
export async function installedBuild() {
  try { return parseInt((await App.getInfo()).build, 10) || 0; } catch { return 0; }
}

/**
 * The main update this app last booted, if its files are still there, it runs on this APK and it is newer than the
 * APK's own build: {path, dir, build, commit, version, native}. Read from localStorage, or else from the update
 * folders themselves, so it is not lost with the WebView's storage.
 */
export async function savedMain(): Promise<MainRecord | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const installed = await installedBuild();
  let m: MainRecord | null = null;
  try { m = parseMainRecord(JSON.parse(localStorage.getItem(MAIN_KEY)!)); } catch {}
  if (m && m.path && m.native === BUILD.native && m.build > installed) {
    const dir = dirOf(m.path); // also mends records saved with a trailing '/'
    if (await hasIndex(dir)) return { ...m, path: trimSlash(m.path), dir };
  }
  const best = bestMain(await listFolders(MAIN_ROOT), BUILD.native, installed);
  if (!best || !await hasIndex(best.dir)) return null;
  const { build, commit, version, native } = best.info;
  return { path: await absPath(best.dir), dir: best.dir, build, commit, version, native };
}

/** Reload the app into main: the newest main update downloaded for this APK, or else the build inside the APK. */
export async function switchToMain() {
  const m = await savedMain();
  if (m) await WebView.setServerBasePath({ path: m.path });
  else await WebView.setServerAssetPath({ path: BUNDLED });
}

/**
 * Reload the page (after importing saves, copying them from main, …). In the Android app, if the downloaded build
 * that is running has lost its files, a reload would end on "Webpage not available", so it goes back to main instead.
 */
export async function reloadApp() {
  try {
    const running = await runningDownload();
    if (running && !await hasIndex(dirOf(running))) { await switchToMain(); return; }
  } catch { /* reload as usual */ }
  location.reload();
}

/**
 * Call once the app has booted. On main: keeps the running build for the next launch and, if it is a main update,
 * records that it booted (in localStorage and in its folder). PR builds are never kept, so the next launch is back on
 * main. Then deletes downloads that are no longer needed: everything in builds/ except the running build and the main
 * update to come back to, and PR builds the cache doesn't keep (older builds of a PR, ones this APK can't run, past
 * the size limit). (For the build inside the APK the persisted path is 'public', which Capacitor ignores, so it stays
 * on the APK.)
 */
export async function confirmBuild() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (BUILD.channel === 'main') await WebView.persistServerBasePath();
    const running = await runningDownload();
    if (running && BUILD.channel === 'main') {
      const { build, commit, version, native } = BUILD, dir = dirOf(running);
      localStorage.setItem(MAIN_KEY, JSON.stringify({ path: running, dir, build, commit, version, native }));
      localStorage.removeItem(TRY_KEY);
      await writeInfo(dir, BUILD, { confirmed: true });
    }
    const main = await savedMain();
    if (!main) localStorage.removeItem(MAIN_KEY); // e.g. a newer APK came with a newer build of its own
    for (const e of await listFolders(MAIN_ROOT)) {
      if ((running && running.endsWith(`/${e.dir}`)) || (main && main.dir === e.dir)) continue; // both trimmed
      await removeFolder(e.dir);
    }
    const prs = await listFolders(PR_ROOT);
    const keep = prKeep(prs, { native: BUILD.native, running });
    for (const e of prs) if (!keep.has(e.dir)) await removeFolder(e.dir);
    localStorage.removeItem(ERROR_KEY);
  } catch (e) { // try again next launch; the PR builds dialog shows why
    try { localStorage.setItem(ERROR_KEY, String((e && (e as Error).message) || e)); } catch {}
  }
}

/**
 * Call first thing at boot. When the build inside the APK starts although a newer main update has booted before
 * (Capacitor normally reopens the update itself, but has been seen not to), reload into that update and resolve true:
 * the caller stops booting. If the update was reopened this way and never confirmed, it is not tried again and gets
 * deleted, so a broken update can't trap the app.
 */
export async function resumeSavedMain() {
  if (!buildSwitchSupported() || BUILD.channel !== 'main') return false;
  try {
    if (await runningDownload()) return false;
    const m = await savedMain();
    if (!m || !(m.build > BUILD.build)) return false;
    if (localStorage.getItem(TRY_KEY) === m.dir) { // reopened last time and didn't boot: forget it
      localStorage.removeItem(TRY_KEY);
      localStorage.removeItem(MAIN_KEY);
      await writeInfo(m.dir, m as unknown as RemoteBuild, { confirmed: false });
      return false;
    }
    localStorage.setItem(TRY_KEY, m.dir);
    sessionStorage.setItem(RESTORED_KEY, String(m.build));
    await WebView.setServerBasePath({ path: m.path });
    return true;
  } catch { return false; }
}

/** For the PR builds dialog: did this session reopen the saved update at startup, and the last confirmBuild error. */
export function startupReport() {
  let restored: string | null = null, error: string | null = null;

  try { restored = sessionStorage.getItem(RESTORED_KEY); error = localStorage.getItem(ERROR_KEY); } catch {}
  return { restored: restored ? Number(restored) : 0, error: error || '' };
}
