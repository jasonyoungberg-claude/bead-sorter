// Graphics settings: Low/Medium/High presets, the Advanced panel (frame rate, resolution, smooth edges), refresh rate.
import { $ } from './dom.js';
import { settings, saveSettings } from './settings.js';
import { kick } from '../play/loop.js';
import { RES_STEPS, resStep, snapHz, medianInterval, fpsChoices, effectiveFps, renderPixelRatio, resolveGraphics }
  from '../core/graphics.js';

let hz = 60; // display refresh rate, measured from requestAnimationFrame
let advOpen = false;

const native = () => window.devicePixelRatio || 1;
const current = () => resolveGraphics(settings, native());
/** Frame-rate cap for the play loop: 0 means every display frame. */
export function fpsCap() { return effectiveFps(current().fps, hz); }
/** Device pixels per CSS pixel to render the board canvas at. */
export function pixelRatio() { return renderPixelRatio(native(), current().res); }
/** Whether the board anti-aliases the borders between cells. */
export function smoothEdges() { return current().smooth; }

function measureHz(frames = 40) {
  return new Promise((resolve) => {
    const ts = [];
    const step = (t) => { ts.push(t); if (ts.length < frames) requestAnimationFrame(step); else resolve(snapHz(medianInterval(ts))); };
    requestAnimationFrame(step);
  });
}
async function detectHz() { hz = await measureHz(); syncGraphics(); }

/** Pick a preset by name, or 'custom' with the given values. */
function setGraphics(gfx, fps, res, smooth = current().smooth) {
  settings.gfx = gfx;
  if (gfx === 'custom') { settings.fps = fps; settings.res = res; settings.smooth = smooth; }
  saveSettings(); syncGraphics(); kick();
}

/** Bring the graphics controls in the settings modal in line with `settings`. */
export function syncGraphics() {
  const { preset, res } = current(), cap = fpsCap(), pct = Math.round(res * 100);
  for (const b of $('gfxPreset').querySelectorAll('button')) b.classList.toggle('on', b.dataset.preset === preset);
  const r = pixelRatio(), px = `${Math.round(window.innerWidth * r)}×${Math.round(window.innerHeight * r)}`;
  $('gfxSummary').textContent = `${preset === 'custom' ? 'Custom · ' : ''}${cap || hz} fps · ${pct}%`;
  const sel = $('optFps');
  sel.innerHTML = fpsChoices(hz).map((c, i) => `<option value="${i ? c : 0}">${i ? c + ' fps' : `Max (${c} fps)`}</option>`).join('');
  sel.value = String(cap);
  $('optRes').value = String(resStep(res));
  $('optSmooth').checked = current().smooth;
  $('resInfo').textContent = `${pct}% · ${px} pixels`;
  $('gfxAdv').classList.toggle('show', advOpen);
  $('gfxAdvBtn').classList.toggle('open', advOpen);
}

export function initGraphics() {
  Object.assign($('optRes'), { min: '0', max: String(RES_STEPS.length - 1), step: '1' }); // index into RES_STEPS
  $('settingsBtn').addEventListener('click', () => {
    advOpen = current().preset === 'custom';
    syncGraphics(); detectHz();
  });
  $('gfxPreset').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-preset]');
    if (b) setGraphics(b.dataset.preset);
  });
  $('gfxAdvBtn').addEventListener('click', () => { advOpen = !advOpen; syncGraphics(); });
  $('optFps').addEventListener('change', (e) => setGraphics('custom', Number(e.target.value), current().res));
  $('optRes').addEventListener('input', (e) => setGraphics('custom', current().fps, RES_STEPS[Number(e.target.value)]));
  $('optSmooth').addEventListener('change', (e) => setGraphics('custom', current().fps, current().res, e.target.checked));
  window.addEventListener('resize', () => { if ($('settings').classList.contains('show')) syncGraphics(); });
  syncGraphics();
}
