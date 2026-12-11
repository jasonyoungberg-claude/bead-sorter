// Entry point: wires every module's listeners, then loads the library. Keep this file thin:
// new behavior belongs in the module that owns it (see CLAUDE.md for the module map).
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { store } from './platform/storage.ts';
import { applySettings, initSettings, isSettingsOpen, closeSettings } from './ui/settings.ts';
import { initLibrary, loadLibrary, renderLibrary, metas } from './ui/library.ts';
import { initFolders, isFolderOpen, closeFolder, isPickerOpen, closePicker } from './ui/folders.ts';
import { initBoardSort } from './ui/board-sort.ts';
import { initImport, importFiles } from './ui/import.ts';
import { initUpdate } from './ui/update.ts';
import { initBuilds, isBuildsOpen, closeBuilds } from './ui/builds.ts';
import { resumeSavedMain } from './platform/builds.ts';
import { initBusy, isBusy, cancelBusy } from './ui/busy.ts';
import { initImportEditor, isImporterOpen, closeImporter } from './ui/import-editor.ts';
import { initGraphics } from './ui/graphics.ts';
import { initBeads } from './ui/beads.ts';
import { P } from './play/state.ts';
import { initSession, openLevel, goMenu, saveNow } from './play/session.ts';
import { initView } from './play/view.ts';
import { initInput } from './play/input.ts';
import { initPlayMenu } from './play/menu.ts';
import { initDev, isDevOpen, closeDev } from './ui/dev.ts';
import { initDevTap } from './ui/dev-tap.ts';
import { initDevTapPreview } from './ui/dev-tap-preview.ts';
import { initDevFeel } from './ui/dev-feel.ts';
import { initDevTray } from './ui/dev-tray.ts';
import { initSaves, isSavesOpen, closeSaves } from './ui/saves.ts';
import { initBalance, isFeedbackOpen, closeFeedback } from './ui/balance.ts';
import { initConfirm, isConfirmOpen, closeConfirm, isPopoverOpen, closePopover } from './ui/confirm.ts';
import { initUndo } from './ui/undo.ts';
import { tapProbe } from './play/tap-map.ts';

initLibrary();
initFolders();
initBoardSort();
initImport();
initImportEditor();
initSettings();
initGraphics();
initBeads();
initSession();
initView();
initInput();
initPlayMenu();
initDev();
initDevTap();
initDevTapPreview();
initDevFeel();
initDevTray();
initSaves();
initBalance();
initConfirm();
initBusy();

// Android back button
if (Capacitor.isNativePlatform()) {
  CapApp.addListener('backButton', () => {
    if (isBusy()) cancelBusy();
    else if (isConfirmOpen()) closeConfirm(false);
    else if (isPopoverOpen()) closePopover(false);
    else if (isPickerOpen()) closePicker();
    else if (isBuildsOpen()) closeBuilds();
    else if (isSavesOpen()) closeSaves();
    else if (isFeedbackOpen()) closeFeedback();
    else if (isDevOpen()) closeDev();
    else if (isSettingsOpen()) closeSettings();
    else if (isImporterOpen()) closeImporter();
    else if (P.game) goMenu();
    else if (isFolderOpen()) closeFolder();
    else CapApp.exitApp();
  });
  CapApp.addListener('pause', saveNow);
}

(async function boot() {
  if (await resumeSavedMain()) return; // Android: reloading into the downloaded main update
  applySettings();
  await store.init();
  await loadLibrary();
  renderLibrary();
  initUndo(); // offers Undo when the page reloaded after deleting everything, importing or copying saves
  initUpdate();
  initBuilds();
  window.__bs = { P, store, importFiles, openLevel, get metas() { return metas; }, tap: tapProbe }; // debug handle, used by e2e tests
})();
