// Player settings (sound, haptics, bead layout, bead style) persisted in localStorage, plus the settings modal.
import { $ } from './dom.js';
import { setSoundEnabled } from '../platform/audio.js';
import { setHapticsEnabled } from '../platform/haptics.js';
import { versionLabel, STORAGE_SUFFIX } from '../platform/build-info.js';

const KEY = 'bs-settings' + STORAGE_SUFFIX;

export const settings = Object.assign({ sound: true, haptics: true, layout: 'clumpy', beadStyle: 'circle', darkColors: 'edges', darkStrength: 0.3, symbols: true },
  // PR builds start from the real game's settings until they save their own.
  (() => { try { return JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('bs-settings') || '{}'); } catch { return {}; } })());

export function applySettings() {
  setSoundEnabled(settings.sound); setHapticsEnabled(settings.haptics);
  $('optSound').checked = settings.sound; $('optHaptics').checked = settings.haptics; $('optLayout').value = settings.layout;
  $('optBeadStyle').value = settings.beadStyle; $('optDark').value = settings.darkColors;
  $('optSymbols').checked = settings.symbols;
}
function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} applySettings(); }

/** PR builds: forget this build's own settings (store.resetCopy() does the same for saves). */
export function forgetSettings() { if (STORAGE_SUFFIX) try { localStorage.removeItem(KEY); } catch {} }

export function isSettingsOpen() { return $('settings').classList.contains('show'); }
export function closeSettings() { $('settings').classList.remove('show'); }

export function initSettings() {
  $('versionInfo').textContent = versionLabel();
  $('settingsBtn').addEventListener('click', () => $('settings').classList.add('show'));
  $('settingsClose').addEventListener('click', closeSettings);
  $('settings').addEventListener('click', (e) => { if (e.target.id === 'settings') closeSettings(); });
  $('optSound').addEventListener('change', (e) => { settings.sound = e.target.checked; saveSettings(); });
  $('optHaptics').addEventListener('change', (e) => { settings.haptics = e.target.checked; saveSettings(); });
  $('optLayout').addEventListener('change', (e) => { settings.layout = e.target.value; saveSettings(); });
  $('optBeadStyle').addEventListener('change', (e) => { settings.beadStyle = e.target.value; saveSettings(); });
  $('optDark').addEventListener('change', (e) => { settings.darkColors = e.target.value; saveSettings(); });
  $('optSymbols').addEventListener('change', (e) => { settings.symbols = e.target.checked; saveSettings(); });
}
