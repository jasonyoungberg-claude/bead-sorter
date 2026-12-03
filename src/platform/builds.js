// Build switcher for the Android app: download a PR's web build from its GitHub Pages preview into app files and
// point Capacitor's local server at it, or go back to the build inside the APK. Only builds whose native fingerprint
// matches this app's (scripts/native-fingerprint.mjs) are offered, since those need no new APK.
//
// Safety: a switch is not persisted until the new build has booted and calls confirmBuild(). If a PR build crashes
// before that, restarting the app brings back the previous build. Installing a new APK always resets to its own build.
import { Capacitor, WebView } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { BUILD } from './build-info.js';

const ROOT = 'builds'; // downloaded builds live in app files under builds/<dir>/
const BUNDLED = 'public'; // Capacitor's asset path for the web build inside the APK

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

/**
 * Download PR #n's web build and reload the app into it. onProgress(done, total) reports files downloaded.
 * Resolves just before the reload; rejects with a readable message.
 */
export async function switchToPreview(n, onProgress = () => {}) {
  const base = new URL(`pr/${n}/`, BUILD.siteUrl).href;
  const build = await getJSON(base + 'build.json');
  if (!isCompatible(build)) throw new Error(`PR #${n} needs a new APK`);
  const files = build.files || [];
  if (!files.includes('index.html')) throw new Error('The preview has no index.html');

  const dir = `${ROOT}/pr-${n}-${build.commit}-${Date.now().toString(36)}`;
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
    throw new Error('The preview is still publishing; try again in a minute');
  }
  const { uri } = await Filesystem.getUri({ path: dir, directory: Directory.Data });
  await WebView.setServerBasePath({ path: decodeURIComponent(uri.replace(/^file:\/\//, '')) });
}

/** Reload the app into the build that came with the APK. */
export async function switchToInstalled() {
  await WebView.setServerAssetPath({ path: BUNDLED });
}

/**
 * Call once the app has booted: keeps the running build for the next launch and deletes other downloaded builds.
 * (For the build inside the APK the persisted path is 'public', which Capacitor ignores, so it stays on the APK.)
 */
export async function confirmBuild() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await WebView.persistServerBasePath();
    const running = await runningDownload();
    const { files } = await Filesystem.readdir({ path: ROOT, directory: Directory.Data });
    for (const f of files) {
      if (running && running.endsWith(`/${ROOT}/${f.name}`)) continue;
      await Filesystem.rmdir({ path: `${ROOT}/${f.name}`, directory: Directory.Data, recursive: true }).catch(() => {});
    }
  } catch { /* no builds/ folder yet */ }
}
