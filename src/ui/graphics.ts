// Graphics settings: Low/Medium/High presets, the Advanced panel (frame-rate cap, resolution), refresh-rate detection.
import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';
import { kick } from '../play/loop.ts';
import { RES_STEPS, resStep, snapHz, medianInterval, fpsChoices, effectiveFps, renderPixelRatio, resolveGraphics,
  isGraphicsChoice } from '../core/graphics.ts';
import type { GraphicsChoice } from '../core/graphics.ts';

let hz = 60; // display refresh rate, measured from requestAnimationFrame
let advOpen = false;

const native = () => window.devicePixelRatio || 1;
const current = () => resolveGraphics(settings, native());
/** Frame-rate cap for the play loop: 0 means every display frame. */
export function fpsCap() { return effectiveFps(current().fps, hz); }
/** Device pixels per CSS pixel to render the board canvas at. */
export function pixelRatio() { return renderPixelRatio(native(), current().res); }

function measureHz(frames = 40) {
  return new Promise<number>((resolve) => {
    const ts: number[] = [];
    const step = (t: number) => { ts.push(t); if (ts.length < frames) requestAnimationFrame(step); else resolve(snapHz(medianInterval(ts))); };
    requestAnimationFrame(step);
  });
}
async function detectHz() { hz = await measureHz(); syncGraphics(); }

/** Pick a preset by name, or 'custom' with the given values. */
function setGraphics(gfx: GraphicsChoice, fps?: number, res?: number) {
  settings.gfx = gfx;
  if (gfx === 'custom' && fps !== undefined && res !== undefined) { settings.fps = fps; settings.res = res; }
  saveSettings(); syncGraphics(); kick();
}

/** Bring the graphics controls in the settings modal in line with `settings`. */
export function syncGraphics() {
  const { preset, res } = current(), cap = fpsCap(), pct = Math.round(res * 100);
  for (const b of $('gfxPreset').querySelectorAll('button')) b.classList.toggle('on', b.dataset['preset'] === preset);
  const r = pixelRatio(), px = `${Math.round(window.innerWidth * r)}×${Math.round(window.innerHeight * r)}`;
  $('gfxSummary').textContent = `${preset === 'custom' ? 'Custom · ' : ''}${cap || hz} fps · ${pct}%`;
  const sel = $('optFps');
  sel.innerHTML = fpsChoices(hz).map((c, i) => `<option value="${i ? c : 0}">${i ? c + ' fps' : `Max (${c} fps)`}</option>`).join('');
  sel.value = String(cap);
  $('optRes').value = String(resStep(res));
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
    const b = (e.target as Element).closest<HTMLElement>('button[data-preset]');
    const gfx = b?.dataset['preset'];
    if (isGraphicsChoice(gfx)) setGraphics(gfx);
  });
  $('gfxAdvBtn').addEventListener('click', () => { advOpen = !advOpen; syncGraphics(); });
  $('optFps').addEventListener('change', (e) => setGraphics('custom', Number((e.target as HTMLSelectElement).value), current().res));
  $('optRes').addEventListener('input', (e) => setGraphics('custom', current().fps, RES_STEPS[Number((e.target as HTMLInputElement).value)]));
  window.addEventListener('resize', () => { if ($('settings').classList.contains('show')) syncGraphics(); });
  syncGraphics();
}
