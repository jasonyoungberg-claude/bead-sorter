// Tap correction preview (Developer menu → Tap correction): where the border between two kinds of target lies for
// a bead size and tuning, measured with core/tap-resolve.ts on small made-up boards. Each pair of target types sits
// side by side (or above the tray) and a line of taps from one into the other finds where the answer changes.
import { Game } from './game.ts';
import { resolveTap, tapCells } from './tap-resolve.ts';
import type { TapTarget, TapTuning } from './tap-resolve.ts';
import type { Selection } from './types.ts';
import { asCell } from './brand.ts';

/** Target types in the preview: a lone loose bead, a big loose group, their stuck versions (their color has no free
 * hole and the tray is full), a lone empty hole the selection fits, a big area of them, the selection itself and the
 * tray. */
export const PREVIEW_TYPES = ['lone', 'group', 'stuckLone', 'stuckGroup', 'hole', 'holes', 'own', 'tray'] as const;
export type PreviewType = (typeof PREVIEW_TYPES)[number];

/** The two tables: nothing selected (pickups only) and holding a board selection. */
export const PREVIEW_TABLES = {
  free: ['lone', 'group', 'stuckLone', 'stuckGroup'],
  holding: ['hole', 'holes', 'lone', 'group', 'own', 'tray'],
} as const satisfies Record<string, readonly PreviewType[]>;
export type PreviewTable = keyof typeof PREVIEW_TABLES;

/** Where the border between a row's target and a column's lies, in beads from the edge between them: positive when
 * the row's target reaches into the column's. 'beyond' / 'before': the border is past the end of the measured line
 * (more than `at` beads into the column's target, or more than -`at` into the row's). */
export type Border =
  | { kind: 'at'; beads: number }
  | { kind: 'beyond'; at: number }
  | { kind: 'before'; at: number };

const lone = (k: PreviewType) => k === 'lone' || k === 'stuckLone' || k === 'hole';
const bead = (k: PreviewType) => k === 'lone' || k === 'group' || k === 'stuckLone' || k === 'stuckGroup';
const stuck = (k: PreviewType) => k === 'stuckLone' || k === 'stuckGroup';
const holeKind = (k: PreviewType) => k === 'hole' || k === 'holes';

/** The border for every ordered pair of a table's types (null on the diagonal, and between two kinds of hole, which
 * become one target when they touch). */
export function tapPreview(t: TapTuning, cellMm: number, table: PreviewTable): (Border | null)[][] {
  const types = PREVIEW_TABLES[table], n = types.length;
  const out: (Border | null)[][] = types.map(() => types.map(() => null));
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (holeKind(types[a]!) && holeKind(types[b]!)) continue; // touching holes are one target: no border
      // The tray only ever sits below: measure with it second and mirror.
      const [ra, rb] = types[a] === 'tray' ? [b, a] : [a, b];
      const m = measure(t, cellMm, types[ra]!, types[rb]!, table === 'holding');
      out[ra]![rb] = m;
      out[rb]![ra] = m.kind === 'at' ? { kind: 'at', beads: m.beads === 0 ? 0 : -m.beads }
        : { kind: m.kind === 'beyond' ? 'before' : 'beyond', at: -m.at };
    }
  }
  return out;
}

// Colors on the made-up boards: the selection's (1), the first and second target's beads (2, 3) and a filler (4)
// for the holes those beads sit in.
const SEL = 1, CA = 2, CB = 3, FILL = 4;

/** The border between target types A and B (B may be the tray; A never is), A on the left of B or above the tray. */
function measure(t: TapTuning, cellMm: number, A: PreviewType, B: PreviewType, holding: boolean): Border {
  const { margin, reach } = tapCells(t, cellMm);
  // A big group is deeper than the aim margin; nothing past the reach plus the margin can change the answer.
  const S = 2 * Math.ceil(margin) + 4, K = Math.ceil(reach) + Math.ceil(margin) + 3, H = 2 * Math.ceil(margin) + 5;
  const tray = B === 'tray';
  const W = 2 * K + 2 * S + 3, X0 = K + S; // the edge between A and B (columns), or the middle column above the tray
  const rows = tray ? S + K : H, m = tray ? rows - 1 : (H - 1) >> 1; // the row the line of taps runs along
  const target = new Uint16Array(W * rows), beads = new Uint16Array(W * rows);
  const cellsA = new Set<number>(), own: number[] = [];
  const put = (k: PreviewType, c: number, x: number, y: number, mine: Set<number> | null) => {
    const i = y * W + x;
    if (k === 'hole' || k === 'holes') target[i] = SEL;
    else { target[i] = FILL; beads[i] = k === 'own' ? SEL : c; }
    if (k === 'own') own.push(i);
    mine?.add(i);
  };
  // A: on the left of the edge, or along the bottom rows above the tray.
  if (tray) {
    if (lone(A)) put(A, CA, X0, rows - 1, cellsA);
    else for (let y = rows - S; y < rows; y++) for (let x = X0 - S; x <= X0 + S; x++) put(A, CA, x, y, cellsA);
  } else {
    if (lone(A)) put(A, CA, X0 - 1, m, cellsA);
    else for (let y = 0; y < H; y++) for (let x = X0 - S; x < X0; x++) put(A, CA, x, y, cellsA);
    if (lone(B)) put(B, CB, X0, m, null);
    else for (let y = 0; y < H; y++) for (let x = X0; x < X0 + S; x++) put(B, CB, x, y, null);
  }
  // Out of reach in the far corner: the selection (unless it is one of the targets) and a free hole for each bead
  // color that isn't stuck.
  const far = (k: number) => (rows - 1 - (k % rows)) * W + W - 1 - Math.floor(k / rows);
  let used = 0;
  if (holding && !own.length) { const i = far(used++); target[i] = FILL; beads[i] = SEL; own.push(i); }
  for (const [k, c] of [[A, CA], [B, CB]] as const) if (bead(k) && !stuck(k)) target[far(used++)] = c;
  const g = new Game({ w: W, h: rows, palette: new Uint8Array(FILL * 3), target },
    { beads, tray: new Uint32Array(FILL + 1), capacity: stuck(A) || stuck(B) ? 0 : 4, step: 2, maxCap: 8 });
  const sel: Selection | null = holding && own.length ? g.selectBoard(asCell(own[0]!), false) : null;
  const inSel = new Set(sel?.src === 'board' ? sel.cells : []);

  const isA = (d: TapTarget) => {
    switch (A) {
      case 'own': return d.kind === 'own';
      case 'hole': case 'holes': return d.kind === 'drop' && cellsA.has(d.cell);
      default: return d.kind === 'pick' && cellsA.has(d.cell);
    }
  };
  // Taps along the line: from inside A (its far edge, or the middle of a big one) to the far side of B.
  const edge = tray ? rows : X0, deep = Math.min(S / 2, Math.ceil(reach) + 1);
  const s0 = edge - (lone(A) ? 1 : deep) + 0.001;
  const s1 = edge + (tray ? Math.ceil(reach) + 2 : lone(B) ? 1 : deep) - 0.001;
  const at = (s: number) => isA(resolveTap(g, {
    u: tray ? X0 + 0.5 : s, v: tray ? s : m + 0.5, cellMm, sel, inSel: (i) => inSel.has(i),
    trayMm: tray && sel?.src === 'board' ? (rows - s) * cellMm : null,
  }, t).target);
  if (!at(s0)) return { kind: 'before', at: round(s0 - edge) };
  // Coarse steps to the first tap that isn't A, then halve the gap down to a few thousandths of a bead.
  let lo = s0, hi = NaN;
  for (let s = Math.min(s1, s0 + STEP); Number.isNaN(hi); s = Math.min(s1, s + STEP)) {
    if (!at(s)) hi = s;
    else if (s >= s1) return { kind: 'beyond', at: round(s1 - edge) };
    else lo = s;
  }
  for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (at(mid)) lo = mid; else hi = mid; }
  return { kind: 'at', beads: round((lo + hi) / 2 - edge) };
}

/** Coarse step along the line of taps, in beads. */
const STEP = 0.1;

const round = (v: number) => Math.round(v * 100) / 100;
