// Self-update for the sideloaded Android app: compare the installed build with the APK published on GitHub Pages
// (apk/version.json) and hand the download to Android's package installer. The player confirms the install.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { BUILD } from './build-info.js';

// Native side: android/app/src/main/java/com/beadsorter/app/AppUpdaterPlugin.java
const AppUpdater = registerPlugin('AppUpdater');

// Only the real app built from main updates itself; PR test builds and local builds don't.
export const updatesSupported = () => Capacitor.getPlatform() === 'android' && BUILD.channel === 'main' && !!BUILD.updateUrl;

/** {version, build, apkUrl} when a newer APK is published, otherwise null. Never throws. */
export async function checkForUpdate() {
  if (!updatesSupported()) return null;
  try {
    const [info, res] = await Promise.all([
      App.getInfo(),
      fetch(`${BUILD.updateUrl}?t=${Date.now()}`, { cache: 'no-store' }),
    ]);
    if (!res.ok) return null;
    const v = await res.json();
    if (!(Number(v.build) > (parseInt(info.build, 10) || 0))) return null;
    return { version: v.version, build: v.build, apkUrl: new URL(v.apk, BUILD.updateUrl).href };
  } catch { return null; }
}

/** Has the player allowed this app to install packages ("Install unknown apps")? */
export async function canInstallUpdates() { return (await AppUpdater.canInstall()).allowed; }
/** Open the system screen where the player allows installs from this app. */
export const openInstallSettings = () => AppUpdater.openInstallSettings();
/** Download the APK and open the installer. */
export const downloadAndInstall = (update) => AppUpdater.downloadAndInstall({ url: update.apkUrl });
