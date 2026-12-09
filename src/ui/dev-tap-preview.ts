// Developer menu → Tap correction → Borders preview: tables of where the border between each pair of target types
// lies for a chosen bead size and the current tuning (core/tap-preview.ts), redrawn as the sliders move.
import { $ } from './dom.ts';
import { tapTuning } from './dev-tap.ts';
import { tapPreview, PREVIEW_TABLES } from '../core/tap-preview.ts';
import type { Border, PreviewTable, PreviewType } from '../core/tap-preview.ts';

const NAMES: Readonly<Record<PreviewType, string>> = {
  lone: 'Lone bead', group: 'Group', stuckLone: 'Stuck lone bead', stuckGroup: 'Stuck group', hole: 'Lone hole',
  holes: 'Hole area', own: 'Selection', tray: 'Tray',
};
const CAPTIONS: Readonly<Record<PreviewTable, string>> = { free: 'Nothing selected', holding: 'Holding beads' };

let timer = 0;

/** Redraw the tables soon (after a slider moves), if the Tap correction screen is open. */
export function refreshTapPreview() {
  if (!$('devTapScreen').classList.contains('show') || timer) return;
  timer = window.setTimeout(draw, 30);
}

/** A border as text, with a sign, and how strongly to tint its cell (0..1, by size). */
function show(b: Border): [text: string, sign: number, amount: number] {
  const num = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
  switch (b.kind) {
    case 'at': return [num(b.beads), Math.sign(b.beads), Math.min(1, Math.abs(b.beads) / 2)];
    case 'beyond': return ['>' + num(b.at).replace(/0$/, ''), 1, 1];
    case 'before': return ['<' + num(b.at).replace(/0$/, ''), -1, 1];
  }
}

function table(name: PreviewTable, mm: number) {
  const types = PREVIEW_TABLES[name], rows = tapPreview(tapTuning(), mm, name);
  const head = types.map((k) => `<th scope="col">${NAMES[k]}</th>`).join('');
  const body = types.map((k, r) => {
    const cells = types.map((_, c) => {
      const b = rows[r]![c];
      if (!b) return '<td class="none">·</td>';
      const [text, sign, amount] = show(b);
      const rgb = sign > 0 ? '80, 200, 120' : sign < 0 ? '255, 110, 110' : '0, 0, 0';
      return `<td style="background: rgba(${rgb}, ${(0.08 + 0.3 * amount).toFixed(2)})">${text}</td>`;
    }).join('');
    return `<tr><th scope="row">${NAMES[k]}</th>${cells}</tr>`;
  }).join('');
  return `<table><caption>${CAPTIONS[name]}</caption><thead><tr><th></th>${head}</tr></thead>` +
    `<tbody>${body}</tbody></table>`;
}

function draw() {
  timer = 0;
  const mm = Number($('devTapBead').value);
  $('devTapBeadOut').textContent = `${mm.toFixed(2)} mm`;
  $('devTapPreview').innerHTML = table('free', mm) + table('holding', mm);
}

export function initDevTapPreview() {
  $('devTapBead').addEventListener('input', refreshTapPreview);
}
