// "Update available" bar on the menu screen (Android app only).
import { App } from '@capacitor/app';
import { $, toast } from './dom.js';
import { updatesSupported, checkForUpdate, canInstallUpdates, openInstallSettings, downloadAndInstall }
  from '../platform/updater.js';

let pending = null, busy = false;

async function refresh() {
  pending = await checkForUpdate();
  if (pending) $('updateText').textContent = `Update available: ${pending.version} (build ${pending.build})`;
  $('updateBar').classList.toggle('show', !!pending);
}

async function update() {
  if (!pending || busy) return;
  busy = true;
  try {
    if (!(await canInstallUpdates())) {
      toast('Allow “Install unknown apps” for Bead Sorter, then tap Update again', 5000);
      await openInstallSettings();
      return;
    }
    toast('Downloading update…', 60000);
    await downloadAndInstall(pending);
    toast('Opening the installer…', 3000);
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
