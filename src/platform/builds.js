// Downloaded web builds for the Android app: fetch a web build from GitHub Pages (main's for updates, a PR preview's
// for testing) into app files and point Capacitor's local server at it, or go back to main. Only builds whose native
// fingerprint matches this app's (scripts/native-fingerprint.mjs) can run, since those need no new APK.
//
// Safety: PR builds are never persisted, so every launch of the app starts on main (a broken PR build is left by
// restarting the app). A main update is persisted only once it has booted and calls confirmBuild(); if it crashes
// before that, restarting brings back the previous build. Installing a new APK always resets to its own build.
import { Capacitor, WebView } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { BUILD } from './build-info.js';

const ROOT = 'builds'; // downloaded builds live in app files under builds/<dir>/
const BUNDLED = 'public'; // Capacitor's asset path for the web build inside the APK
const MAIN_KEY = 'bs-main-build'; // localStorage: {path, build, commit, version, native} of the last booted main update

export const buildSwitchSupported = () => Capacitor.isNativePlatform() && !!BUILD.siteUrl && !!BUILD.native;

/** Can this app run that build without a new APK? `build` is a build.json (or its entry in pr/index.json). */
export const isCompatible = (build) => !!build && !!build.native && build.native === BUILD.native;

const noCache = (url) => fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' });
async function getJSON(url) {
  const res = await noCache(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Open PR previews, newest first: [{number, title, branch, sha, updated, build, apk}]. Throws when offline. */
export async function listPreviews() {
  const list = await getJSON(new URL('pr/index.json', BUILD.siteUrl).href);
  return Array.isArray(list) ? list : [];
}

/** Path of the downloaded build being served, or null when running the build inside the APK. */
export async function runningDownload() {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { path } = await WebView.getServerBasePath();
    return path && path.includes(`/${ROOT}/`) ? path : null;
  } catch { return null; }
}

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Every asset index.html loads must be in the file list, or Pages is still publishing a newer push. */
export function missingAssets(indexHtml, files) {
  const have = new Set(files);
  return [...indexHtml.matchAll(/(?:src|href)="(?:\.\/)?([^":?#]+)"/g)].map((m) => m[1])
    .filter((f) => !have.has(f));
}

/** Download the build described by `build` (its build.json) from `base` into builds/<name>-…; returns its path. */
async function download(base, build, name, onProgress) {
  if (!isCompatible(build)) throw new Error('This build needs a new APK');
  const files = build.files || [];
  if (!files.includes('index.html')) throw new Error('The build has no index.html');
  const dir = `${ROOT}/${name}-${build.commit}-${Date.now().toString(36)}`;
  let indexHtml = '';
  for (let i = 0; i < files.length; i++) {
    const res = await noCache(base + files[i]);
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (files[i] === 'index.html') indexHtml = new TextDecoder().decode(bytes);
    await Filesystem.writeFile({ path: `${dir}/${files[i]}`, data: toB64(bytes), directory: Directory.Data, recursive: true });
    onProgress(i + 1, files.length);
  }
  if (missingAssets(indexHtml, files).length) {
    await Filesystem.rmdir({ path: dir, directory: Directory.Data, recursive: true }).catch(() => {});
    throw new Error('The build is still publishing; try again in a minute');
  }
  const { uri } = await Filesystem.getUri({ path: dir, directory: Directory.Data });
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}

/**
 * Download PR #n's web build and reload the app into it. onProgress(done, total) reports files downloaded.
 * Resolves just before the reload; rejects with a readable message.
 */
export async function switchToPreview(n, onProgress = () => {}) {
  const base = new URL(`pr/${n}/`, BUILD.siteUrl).href;
  const build = await getJSON(base + 'build.json');
  if (!isCompatible(build)) throw new Error(`PR #${n} needs a new APK`);
  await WebView.setServerBasePath({ path: await download(base, build, `pr-${n}`, onProgress) });
}

// ---------- main: updates without reinstalling ----------

/** Main's current build.json on Pages (with its file list). Throws when offline. */
export const latestMain = () => getJSON(new URL('build.json', BUILD.siteUrl).href);

/** Download a newer main web build (a build.json from latestMain()) and reload into it. Same contract as above. */
export async function installMain(build, onProgress = () => {}) {
  await WebView.setServerBasePath({ path: await download(new URL('./', BUILD.siteUrl).href, build, 'main', onProgress) });
}

/** The APK's own build number (Android versionCode). */
export async function installedBuild() {
  try { return parseInt((await App.getInfo()).build, 10) || 0; } catch { return 0; }
}

/** The main update this app last booted, if it still runs on this APK and is newer than the APK's own build. */
export async function savedMain() {
  let m = null;
  try { m = JSON.parse(localStorage.getItem(MAIN_KEY)); } catch {}
  return m && m.path && m.native === BUILD.native && m.build > await installedBuild() ? m : null;
}

/** Reload the app into main: the newest main update downloaded for this APK, or else the build inside the APK. */
export async function switchToMain() {
  const m = await savedMain();
  if (m) await WebView.setServerBasePath({ path: m.path });
  else await WebView.setServerAssetPath({ path: BUNDLED });
}

/**
 * Call once the app has booted. On main: keeps the running build for the next launch and remembers it if it is a
 * main update. PR builds are never kept, so the next launch is back on main. Then deletes other downloaded builds
 * except the main update to come back to. (For the build inside the APK the persisted path is 'public', which
 * Capacitor ignores, so it stays on the APK.)
 */
export async function confirmBuild() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (BUILD.channel === 'main') await WebView.persistServerBasePath();
    const running = await runningDownload();
    if (running && BUILD.channel === 'main') {
      const { build, commit, version, native } = BUILD;
      localStorage.setItem(MAIN_KEY, JSON.stringify({ path: running, build, commit, version, native }));
    }
    const main = await savedMain();
    if (!main) localStorage.removeItem(MAIN_KEY); // e.g. a newer APK came with a newer build of its own
    const keep = [running, main && main.path].filter(Boolean);
    const { files } = await Filesystem.readdir({ path: ROOT, directory: Directory.Data });
    for (const f of files) {
      if (keep.some((p) => p.endsWith(`/${ROOT}/${f.name}`))) continue;
      await Filesystem.rmdir({ path: `${ROOT}/${f.name}`, directory: Directory.Data, recursive: true }).catch(() => {});
    }
  } catch { /* no builds/ folder yet */ }
}
