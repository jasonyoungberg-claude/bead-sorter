// "Update available" bar on the menu (Android only). Web updates download and restart in place; an update that
// changes the native app opens the new APK in the browser instead.
import { App } from '@capacitor/app';
import { $, toast } from './dom.js';
import { withBusy } from './busy.js';
import { updatesSupported, checkForUpdate, installUpdate } from '../platform/updater.ts';

let pending = null;

async function refresh() {
  pending = await checkForUpdate();
  if (pending) {
    $('updateText').textContent = pending.needsApk
      ? `Version ${pending.version} (build ${pending.build}) needs a new APK`
      : `Update available: ${pending.version} (build ${pending.build})`;
    $('updateBtn').textContent = pending.needsApk ? 'Download' : 'Update';
  }
  $('updateBar').classList.toggle('show', !!pending);
}

async function update() {
  if (!pending) return;
  if (pending.needsApk) { location.href = pending.apkUrl; return; } // Capacitor opens other sites in the browser
  const up = pending;
  try { // behind the download lock (Cancel stops it), which stays up until the app reloads into the update
    await withBusy(`Updating to ${up.version} (build ${up.build})`, (signal, progress) => installUpdate(up, {
      signal, onProgress: (done, total) => progress(`Downloading… ${done} of ${total} files`, done, total) }), () => true);
  } catch (e) {
    if (e && e.name === 'Cancelled') toast('Update cancelled', 1800);
    else toast('Update failed: ' + ((e && e.message) || e), 4500);
  }
}

export function initUpdate() {
  if (!updatesSupported()) return;
  $('updateBtn').addEventListener('click', update);
  App.addListener('resume', refresh);
  refresh();
}
