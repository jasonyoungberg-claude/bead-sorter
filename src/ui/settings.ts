// Player settings (sound, haptics, bead layout) persisted in localStorage, plus the settings modal.
import { $ } from './dom.ts';
import { setSoundEnabled } from '../platform/audio.ts';
import { setHapticsEnabled, hapticsAvailable } from '../platform/haptics.ts';
import { versionLabel, STORAGE_SUFFIX } from '../platform/build-info.ts';
import { parseSettings } from '../core/settings.ts';
import { isLayout } from '../core/level.ts';
import type { Settings } from '../core/settings.ts';

const KEY = 'bs-settings' + STORAGE_SUFFIX;

/** The settings, parsed from storage. PR builds start from the real game's settings until they save their own. */
export const settings: Settings = parseSettings(
  (() => { try { return JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('bs-settings') || '{}'); } catch { return {}; } })());

export function applySettings() {
  setSoundEnabled(settings.sound); setHapticsEnabled(settings.haptics);
  $('optSound').checked = settings.sound; $('optHaptics').checked = settings.haptics;
  $('optLayout').value = settings.layout;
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
  $('optLayout').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (isLayout(v)) { settings.layout = v; saveSettings(); }
  });
  // Haptics exist only in the Android app; the web version has no vibration at all.
  if (!hapticsAvailable) $('optHaptics').closest('label')!.style.display = 'none';

}
