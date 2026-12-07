// Player settings (sound, haptics) persisted in localStorage, plus the settings modal.
import { $ } from './dom.ts';
import { setSoundEnabled } from '../platform/audio.ts';
import { setHapticsEnabled, hapticsAvailable } from '../platform/haptics.ts';
import { versionLabel, STORAGE_SUFFIX } from '../platform/build-info.ts';

const KEY = 'bs-settings' + STORAGE_SUFFIX;

/** Everything in 'bs-settings'. Saves from older builds may lack any of the optional ones. */
export interface Settings {
  sound: boolean;
  haptics: boolean;
  /** The open folder's board order (core/folders.ts BOARD_SORTS) and its direction. */
  boardSort: string;
  boardSortReverse: boolean;
  /** Graphics: a preset name or 'custom', then fps (0 = uncapped) and res (fraction of native). See ui/graphics.ts. */
  gfx?: string;
  fps?: number;
  res?: number;
  /** Bead look (ui/beads.ts): shape, which look-alike colors get symbols, and the color vision they are judged for. */
  beadShape?: string;
  symbols?: string;
  colorVision?: string;
  /** The import editor opens in its advanced view. */
  importAdvanced?: boolean;
  /** Developer mode, in previews from before it moved to sessionStorage (ui/dev.ts deletes it). */
  dev?: unknown;
}

export const settings: Settings = Object.assign({ sound: true, haptics: true, boardSort: 'default', boardSortReverse: false },
  // PR builds start from the real game's settings until they save their own.
  (() => { try { return JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('bs-settings') || '{}'); } catch { return {}; } })());

export function applySettings() {
  setSoundEnabled(settings.sound); setHapticsEnabled(settings.haptics);
  $('optSound').checked = settings.sound; $('optHaptics').checked = settings.haptics;
}
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} applySettings(); }

/** Forget this build's saved settings (reset everything; a PR build then starts from the real game's again). */
export function forgetSettings() { try { localStorage.removeItem(KEY); } catch {} }
/** Replace this build's saved settings (importing a save). Takes effect on the next load. */
export function replaceSettings(obj: unknown) { try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch {} }

export function isSettingsOpen() { return $('settings').classList.contains('show'); }
export function closeSettings() { $('settings').classList.remove('show'); }

export function initSettings() {
  $('versionInfo').textContent = versionLabel();
  $('settingsBtn').addEventListener('click', () => $('settings').classList.add('show'));
  $('settingsClose').addEventListener('click', closeSettings);
  $('settings').addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'settings') closeSettings(); });
  $('optSound').addEventListener('change', (e) => { settings.sound = (e.target as HTMLInputElement).checked; saveSettings(); });
  $('optHaptics').addEventListener('change', (e) => { settings.haptics = (e.target as HTMLInputElement).checked; saveSettings(); });
  // Haptics exist only in the Android app; the web version has no vibration at all.
  if (!hapticsAvailable) $('optHaptics').closest('label')!.style.display = 'none';

}
