// Bead look settings: bead shape, symbols on look-alike colors and the color vision that defines "look-alike".
import { $ } from './dom.ts';
import { settings, saveSettings } from './settings.ts';
import { kick } from '../play/loop.ts';
import { SIMILARITY, isSimilarity, isVision } from '../core/symbols.ts';
import { isBeadShape } from '../core/settings.ts';
import type { Renderer } from '../render/renderer.ts';

/** Per frame: give the renderer the current bead look. */
export function applyBeadLook(r: Renderer) {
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
  const onChange = (id: 'optShape' | 'optSymbols' | 'optVision', set: (value: string) => void) =>
    $(id).addEventListener('change', (e) => { set((e.target as HTMLSelectElement).value); saveSettings(); syncBeads(); kick(); });
  onChange('optShape', (v) => { if (isBeadShape(v)) settings.beadShape = v; });
  onChange('optSymbols', (v) => { if (isSimilarity(v)) settings.symbols = v; });
  onChange('optVision', (v) => { if (isVision(v)) settings.colorVision = v; });
  syncBeads();
}
