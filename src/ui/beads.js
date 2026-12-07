// Bead look settings: bead shape, symbols on look-alike colors and the color vision that defines "look-alike".
import { $ } from './dom.js';
import { settings, saveSettings } from './settings.js';
import { kick } from '../play/loop.js';
import { BEAD_SHAPES } from '../render/bead-styles.js';
import { SIMILARITY, DEFAULT_SIMILARITY, VISIONS } from '../core/symbols.ts';

/** Per frame: give the renderer the current bead look. */
export function applyBeadLook(r) {
  r.shape = settings.beadShape;
  r.setSymbolRule(SIMILARITY[settings.symbols], settings.colorVision);
}

function syncBeads() {
  $('optShape').value = settings.beadShape;
  $('optSymbols').value = settings.symbols;
  $('optVision').value = settings.colorVision;
  $('optVision').disabled = settings.symbols === 'off';
}

export function initBeads() {
  // Saves from before these settings (or with a value this build doesn't know) get the defaults.
  if (!BEAD_SHAPES.includes(settings.beadShape)) settings.beadShape = BEAD_SHAPES[0];
  if (!(settings.symbols in SIMILARITY)) settings.symbols = DEFAULT_SIMILARITY;
  if (!VISIONS.includes(settings.colorVision)) settings.colorVision = VISIONS[0];
  const bind = (id, key) => $(id).addEventListener('change', (e) => { settings[key] = e.target.value; saveSettings(); syncBeads(); kick(); });
  bind('optShape', 'beadShape'); bind('optSymbols', 'symbols'); bind('optVision', 'colorVision');
  syncBeads();
}
