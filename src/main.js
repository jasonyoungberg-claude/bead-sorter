// Entry point: wires every module's listeners, then loads the library. Keep this file thin:
// new behavior belongs in the module that owns it (see CLAUDE.md for the module map).
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { store } from './platform/storage.js';
import { applySettings, initSettings, isSettingsOpen, closeSettings } from './ui/settings.js';
import { initLibrary, loadLibrary, renderLibrary, metas } from './ui/library.js';
import { initFolders, isFolderOpen, closeFolder, isPickerOpen, closePicker } from './ui/folders.js';
import { initImport, importFiles } from './ui/import.js';
import { initUpdate } from './ui/update.js';
import { initBuilds, isBuildsOpen, closeBuilds } from './ui/builds.js';
import { initImportEditor, isImporterOpen, closeImporter } from './ui/import-editor.js';
import { initGraphics } from './ui/graphics.js';
import { initBeads } from './ui/beads.js';
import { P } from './play/state.js';
import { initSession, openLevel, goMenu, saveNow } from './play/session.js';
import { initView } from './play/view.js';
import { initInput } from './play/input.js';
import { initReset, isResetOpen, closeReset } from './play/reset.js';
import { initDev, isDevOpen, closeDev } from './ui/dev.js';
import { initSaves, isSavesOpen, closeSaves, isConfirmOpen, closeConfirm } from './ui/saves.js';

initLibrary();
initFolders();
initImport();
initImportEditor();
initSettings();
initGraphics();
initBeads();
initSession();
initView();
initInput();
initReset();
initDev();
initSaves();

// Android back button
if (Capacitor.isNativePlatform()) {
  CapApp.addListener('backButton', () => {
    if (isConfirmOpen()) closeConfirm(false);
    else if (isPickerOpen()) closePicker();
    else if (isBuildsOpen()) closeBuilds();
    else if (isSavesOpen()) closeSaves();
    else if (isDevOpen()) closeDev();
    else if (isSettingsOpen()) closeSettings();
    else if (isImporterOpen()) closeImporter();
    else if (isResetOpen()) closeReset();
    else if (P.game) goMenu();
    else if (isFolderOpen()) closeFolder();
    else CapApp.exitApp();
  });
  CapApp.addListener('pause', saveNow);
}

(async function boot() {
  applySettings();
  await store.init();
  await loadLibrary();
  renderLibrary();
  initUpdate();
  initBuilds();
  window.__bs = { P, store, importFiles, openLevel, get metas() { return metas; } }; // debug handle, used by e2e tests
})();
