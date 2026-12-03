// Graphics settings: Low/Medium/High presets, the Advanced panel (frame-rate cap, resolution), refresh-rate detection.
import { $ } from './dom.js';
import { settings, saveSettings } from './settings.js';
import { kick } from '../play/loop.js';
import { PRESETS, DEFAULT_PRESET, RES_MIN, snapHz, medianInterval, fpsChoices, effectiveFps, renderPixelRatio, presetOf }
  from '../core/graphics.js';

let hz = 60; // display refresh rate, measured from requestAnimationFrame
let advOpen = false;

/** Frame-rate cap for the play loop: 0 means every display frame. */
export function fpsCap() { return effectiveFps(settings.fps, hz); }
/** Device pixels per CSS pixel to render the board canvas at. */
export function pixelRatio() { return renderPixelRatio(window.devicePixelRatio || 1, settings.res); }

function measureHz(frames = 40) {
  return new Promise((resolve) => {
    const ts = [];
    const step = (t) => { ts.push(t); if (ts.length < frames) requestAnimationFrame(step); else resolve(snapHz(medianInterval(ts))); };
    requestAnimationFrame(step);
  });
}
async function detectHz() { hz = await measureHz(); syncGraphics(); }

function setGraphics(fps, res) {
  settings.fps = fps; settings.res = res;
  saveSettings(); syncGraphics(); kick();
}

/** Bring the graphics controls in the settings modal in line with `settings`. */
export function syncGraphics() {
  const preset = presetOf(settings.fps, settings.res), cap = fpsCap(), pct = Math.round(settings.res * 100);
  for (const b of $('gfxPreset').querySelectorAll('button')) b.classList.toggle('on', b.dataset.preset === preset);
  const r = pixelRatio(), px = `${Math.round(window.innerWidth * r)}×${Math.round(window.innerHeight * r)}`;
  $('gfxSummary').textContent = `${preset === 'custom' ? 'Custom · ' : ''}${cap || hz} fps · ${pct}%`;
  const sel = $('optFps');
  sel.innerHTML = fpsChoices(hz).map((c, i) => `<option value="${i ? c : 0}">${i ? c + ' fps' : `Max (${c} fps)`}</option>`).join('');
  sel.value = String(cap);
  $('optRes').value = String(pct);
  $('resInfo').textContent = `${pct}% · ${px} pixels`;
  $('gfxAdv').classList.toggle('show', advOpen);
  $('gfxAdvBtn').classList.toggle('open', advOpen);
}

export function initGraphics() {
  // Saves from before graphics settings start on the default preset.
  if (!(settings.fps >= 0) || !(settings.res > 0)) Object.assign(settings, PRESETS[DEFAULT_PRESET]);
  $('optRes').min = String(RES_MIN * 100);
  $('settingsBtn').addEventListener('click', () => {
    advOpen = presetOf(settings.fps, settings.res) === 'custom';
    syncGraphics(); detectHz();
  });
  $('gfxPreset').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-preset]');
    if (b) { const p = PRESETS[b.dataset.preset]; setGraphics(p.fps, p.res); }
  });
  $('gfxAdvBtn').addEventListener('click', () => { advOpen = !advOpen; syncGraphics(); });
  $('optFps').addEventListener('change', (e) => setGraphics(Number(e.target.value), settings.res));
  $('optRes').addEventListener('input', (e) => setGraphics(settings.fps, Number(e.target.value) / 100));
  window.addEventListener('resize', () => { if ($('settings').classList.contains('show')) syncGraphics(); });
  syncGraphics();
}
