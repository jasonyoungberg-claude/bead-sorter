// Bead look settings: bead shape, symbols on look-alike colors and the color vision that defines "look-alike".
import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';
import { kick } from '../play/loop.ts';
import { BEAD_SHAPES } from '../render/bead-styles.ts';
import { SIMILARITY, DEFAULT_SIMILARITY, VISIONS } from '../core/symbols.ts';
import type { Renderer } from '../render/renderer.ts';
import type { Settings } from './settings.ts';

/** Per frame: give the renderer the current bead look. */
export function applyBeadLook(r: Renderer) {
  r.shape = settings.beadShape!;
  r.setSymbolRule(SIMILARITY[settings.symbols!], settings.colorVision!);
}

function syncBeads() {
  $('optShape').value = settings.beadShape!;
  $('optSymbols').value = settings.symbols!;
  $('optVision').value = settings.colorVision!;
  $('optVision').disabled = settings.symbols === 'off';
}

export function initBeads() {
  // Saves from before these settings (or with a value this build doesn't know) get the defaults.
  if (!BEAD_SHAPES.includes(settings.beadShape!)) settings.beadShape = BEAD_SHAPES[0];
  if (!(settings.symbols! in SIMILARITY)) settings.symbols = DEFAULT_SIMILARITY;
  if (!VISIONS.includes(settings.colorVision!)) settings.colorVision = VISIONS[0];
  const bind = (id: 'optShape' | 'optSymbols' | 'optVision', key: 'beadShape' | 'symbols' | 'colorVision') => $(id).addEventListener('change', (e) => { settings[key] = (e.target as HTMLSelectElement).value; saveSettings(); syncBeads(); kick(); });
  bind('optShape', 'beadShape'); bind('optSymbols', 'symbols'); bind('optVision', 'colorVision');
  syncBeads();
}
