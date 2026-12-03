// "Update available" bar on the menu (Android only). Web updates download and restart in place; an update that
// changes the native app opens the new APK in the browser instead.
import { App } from '@capacitor/app';
import { $, toast } from './dom.js';
import { updatesSupported, checkForUpdate, installUpdate } from '../platform/updater.js';

let pending = null, busy = false;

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
  if (!pending || busy) return;
  if (pending.needsApk) { location.href = pending.apkUrl; return; } // Capacitor opens other sites in the browser
  busy = true;
  try {
    await installUpdate(pending, (done, total) => toast(`Downloading update… ${done}/${total}`, 60000));
    toast('Starting the new version…', 3000);
  } catch (e) {
    toast('Update failed: ' + (e.message || e), 4500);
  } finally { busy = false; }
}

export function initUpdate() {
  if (!updatesSupported()) return;
  $('updateBtn').addEventListener('click', update);
  App.addListener('resume', refresh);
  refresh();
}
