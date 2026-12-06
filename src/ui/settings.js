// Player settings (sound, haptics) persisted in localStorage, plus the settings modal.
import { $ } from './dom.js';
import { setSoundEnabled } from '../platform/audio.js';
import { setHapticsEnabled, hapticsAvailable } from '../platform/haptics.js';
import { versionLabel, STORAGE_SUFFIX } from '../platform/build-info.js';

const KEY = 'bs-settings' + STORAGE_SUFFIX;

export const settings = Object.assign({ sound: true, haptics: true, boardSort: 'default', boardSortReverse: false },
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
export function replaceSettings(obj) { try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch {} }

export function isSettingsOpen() { return $('settings').classList.contains('show'); }
export function closeSettings() { $('settings').classList.remove('show'); }

export function initSettings() {
  $('versionInfo').textContent = versionLabel();
  $('settingsBtn').addEventListener('click', () => $('settings').classList.add('show'));
  $('settingsClose').addEventListener('click', closeSettings);
  $('settings').addEventListener('click', (e) => { if (e.target.id === 'settings') closeSettings(); });
  $('optSound').addEventListener('change', (e) => { settings.sound = e.target.checked; saveSettings(); });
  $('optHaptics').addEventListener('change', (e) => { settings.haptics = e.target.checked; saveSettings(); });
  // Haptics exist only in the Android app; the web version has no vibration at all.
  if (!hapticsAvailable) $('optHaptics').closest('label').style.display = 'none';
}
