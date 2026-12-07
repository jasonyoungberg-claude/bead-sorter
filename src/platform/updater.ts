// Android self-update without reinstalling: when main's web build on GitHub Pages is newer and runs on this APK,
// download it and run it (platform/builds.js). Needs no permissions. Only when the new version changes the native app
// does it point to the new APK, which the player installs from the browser.
import { Capacitor } from '@capacitor/core';
import { BUILD } from './build-info.ts';
import { latestMain, isCompatible, installMain } from './builds.ts';
import type { RemoteBuild } from './build-cache.ts';

/** A newer main build on Pages, and whether it needs a new APK (then apkUrl is where to get it). */
export interface Update { version: string; build: number; needsApk: boolean; apkUrl: string; info: RemoteBuild }

// Only the real app running main updates itself; PR builds, test APKs and local builds don't.
export const updatesSupported = () => Capacitor.getPlatform() === 'android' && BUILD.channel === 'main'
  && !!BUILD.siteUrl && !!BUILD.native;

/** {version, build, needsApk, apkUrl} when main on Pages is newer than the running build, otherwise null. Never throws. */
export async function checkForUpdate(): Promise<Update | null> {
  if (!updatesSupported()) return null;
  try {
    const info = await latestMain();
    if (!(Number(info.build) > BUILD.build)) return null;
    const apkUrl = new URL('bead-sorter.apk', BUILD.updateUrl || new URL('apk/', BUILD.siteUrl)).href;
    return { version: info.version, build: info.build, needsApk: !isCompatible(info), apkUrl, info };
  } catch { return null; }
}

/** Download the update's web files and reload into them: options {onProgress(done, total), signal} (cancels). */
export const installUpdate = (update: Update, opts: Parameters<typeof installMain>[1]) =>
 installMain(update.info, opts);
