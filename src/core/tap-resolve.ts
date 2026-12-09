// Tap correction: what a tap on the board most likely meant. Only useful options near the touch count (holes the
// selection can drop into, loose bead groups, the selection itself, the tray). Each scores its closeness to where a
// player would aim for it times a prior for that kind of action, and a drop (or the tray, or on a long press a bead
// the selection would add or one of its own beads to put down) wins unless an option that loses the selection scores
// clearly higher. Next to the tray, cells that lie wholly within the aim margin of its edge
// don't count: that strip belongs to the tray. Soft aim: any bead of a group may be the aim, but a bead shallower than the aim
// margin counts as that much farther away, so scores change smoothly as the touch moves and the bead under the finger
// always competes. Pure: play/tap-target.ts feeds it the touch and the tuning.
import type { Game } from './game.ts';
import type { Selection } from './types.ts';
import { asCell } from './brand.ts';
import type { CellIndex } from './brand.ts';
import { buildTapField, aimAt, reachTo, KIND_DROP, KIND_PICK } from './tap-field.ts';

/** Tap correction's tuning (developer menu; everyone else gets TAP_DEFAULTS). Distances are mm on screen. */
export interface TapTuning {
  /** Off: a tap acts on the cell under the finger, as before tap correction. */
  enabled: boolean;
  /** Options farther than this from the touch don't count. */
  reachMm: number;
  /** How far inside its edge a player aims for an option (a lone bead: its center). */
  aimMarginMm: number;
  /** How much of a bead's shortfall (aim margin minus its depth) counts as extra distance: 0 aims anywhere alike. */
  shortfall: number;
  /** Spread of touch error: closeness = exp(-½ (distance to the aim / spread)²). */
  spreadMm: number;
  /** Zoom-out cap: beads smaller than this on screen are scored as if they were this big, so zooming out further
   * doesn't shrink small targets away (reach, aim margin and spread stop growing in beads). 0: no cap. */
  minBeadMm: number;
  /** Priors for each kind of action while holding a selection; only their ratios matter. */
  priorDrop: number;
  priorSwitch: number;
  priorPutDown: number;
  priorTray: number;
  /** Prior for a long press on a loose bead of the selection's color, which adds that bead to the selection. */
  priorAdd: number;
  /** Prior for a long press on one of the selection's beads, which puts just that bead down. */
  priorRemove: number;
  /** Prior factor for a bead group whose color has nowhere to go (no free hole of its color, no tray room). */
  nowhere: number;
  /** An option that loses the selection (switch, put down) must score this many times the best drop or tray. */
  loseRatio: number;
  /** Millimetres per CSS pixel: 1/160 inch on Android, close to it on most phones. */
  mmPerPx: number;
}

export const TAP_DEFAULTS: Readonly<TapTuning> = {
  enabled: true, reachMm: 4, aimMarginMm: 1.5, shortfall: 1, spreadMm: 1.5, minBeadMm: 1.5,
  priorDrop: 0.7, priorSwitch: 0.2, priorPutDown: 0.05, priorTray: 0.7, priorAdd: 0.7, priorRemove: 0.7, nowhere: 0.6,
  loseRatio: 2, mmPerPx: 25.4 / 160,
};

/** The numeric tuning values and the range each may take (the developer menu's sliders use the same ranges). */
export const TAP_NUMBERS = ['reachMm', 'aimMarginMm', 'shortfall', 'spreadMm', 'minBeadMm', 'priorDrop', 'priorSwitch',
  'priorPutDown', 'priorTray', 'priorAdd', 'priorRemove', 'nowhere', 'loseRatio', 'mmPerPx'] as const;
export type TapNumber = (typeof TAP_NUMBERS)[number];
export const TAP_RANGES: Readonly<Record<TapNumber, readonly [min: number, max: number, step: number]>> = {
  reachMm: [0, 10, 0.25], aimMarginMm: [0, 5, 0.25], shortfall: [0, 3, 0.1], minBeadMm: [0, 5, 0.25],
  spreadMm: [0.25, 5, 0.25], priorDrop: [0, 1, 0.05], priorSwitch: [0, 1, 0.05], priorPutDown: [0, 1, 0.05],
  priorTray: [0, 1, 0.05], priorAdd: [0, 1, 0.05], priorRemove: [0, 1, 0.05], nowhere: [0, 1, 0.05],
  loseRatio: [1, 5, 0.25], mmPerPx: [0.1, 0.25, 0.001],
};

/** Tuning from stored JSON: a missing or invalid value gets its default, numbers are clamped to their range. */
export function parseTapTuning(raw: unknown): TapTuning {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const t: TapTuning = { ...TAP_DEFAULTS };
  const en = o['enabled'];
  if (typeof en === 'boolean') t.enabled = en;
  for (const k of TAP_NUMBERS) {
    const v = o[k], [min, max] = TAP_RANGES[k];
    if (typeof v === 'number' && Number.isFinite(v)) t[k] = Math.min(max, Math.max(min, v));
  }
  return t;
}

/** What a tap means. */
export type TapTarget =
  /** Drop the selection into the empty hole at cell (it fills that hole's region from there). */
  | { kind: 'drop'; cell: CellIndex }
  /** Pick up the group of the loose bead at cell (with a selection held: switch to it). */
  | { kind: 'pick'; cell: CellIndex }
  /** A bead of the current board selection (a tap puts the selection down). */
  | { kind: 'own'; cell: CellIndex }
  /** The tray, for a board selection. */
  | { kind: 'tray' }
  /** Nothing useful in reach: the cell under the finger, as without tap correction. */
  | { kind: 'none' };
export type TapKind = TapTarget['kind'];

/** One option the tap was weighed against: its prior, its closeness (0..1) and their product. */
export interface TapOption { target: Exclude<TapTarget, { kind: 'none' }>; prior: number; closeness: number; score: number }
/** The chosen target, how it was chosen, and every option in reach, best first. */
export interface TapDecision { target: TapTarget; how: 'off' | 'scored' | 'none'; options: TapOption[] }

export interface TapQuery {
  /** The touch in board cells: cell (x, y) covers [x, x + 1) × [y, y + 1). */
  u: number;
  v: number;
  /** One cell's size on screen, in mm. */
  cellMm: number;
  sel: Selection | null;
  /** Whether board cell i is one of the current selection's beads, still on the board. */
  inSel: (i: number) => boolean;
  /** For a board selection: how far above the tray's top edge the touch is, in mm (negative inside it); else null. */
  trayMm: number | null;
  /** A long press: a loose bead of a board selection's color would join the selection rather than replace it. */
  long?: boolean | undefined;
}

/** Window radius cap in cells: on beads too small to see, the search stays bounded. */
export const MAX_CELLS = 96;

/** A kind's prior share: while holding a selection each kind has its own; with nothing selected only pickups count.
 * Not split among options: two groups in reach are each as likely as one alone would be. */
export function tapShare(kind: TapKind, sel: Selection | null, t: TapTuning) {
  if (!sel) return kind === 'pick' ? 1 : 0;
  switch (kind) {
    case 'drop': return t.priorDrop;
    case 'pick': return t.priorSwitch;
    case 'own': return t.priorPutDown;
    case 'tray': return t.priorTray;
    case 'none': return 0;
    default: { const never: never = kind; return never; }
  }
}

/** The reach and aim margin in cells for beads cellMm big, capped so the work stays bounded. cm is the bead size
 * scoring uses: the real one, or the zoom-out cap when beads are smaller. */
export function tapCells(t: TapTuning, cellMm: number) {
  const cm = Math.max(1e-6, cellMm, t.minBeadMm);
  const margin = Math.min(MAX_CELLS / 4, t.aimMarginMm / cm);
  return { cm, margin, reach: Math.min(MAX_CELLS, t.reachMm / cm) };
}

/** Whether picking cell i on this tap adds it to the selection (a long press on a bead of a board selection's color
 * that isn't selected yet) instead of replacing the selection. */
function addsTo(g: Game, q: TapQuery, i: CellIndex) {
  const sel = q.sel;
  return !!q.long && sel?.src === 'board' && g.beads[i] === sel.color && !q.inSel(i);
}

/** The prior for an option of this kind at cell i: on a long press, adding a bead or putting one of the selection's
 * down has its own. */
function longShare(g: Game, q: TapQuery, kind: 'drop' | 'pick' | 'own', i: CellIndex, t: TapTuning) {
  if (kind === 'pick' && addsTo(g, q, i)) return t.priorAdd;
  if (kind === 'own' && q.long && q.sel?.src === 'board') return t.priorRemove;
  return tapShare(kind, q.sel, t);
}

/** Whether a target keeps the selection going: a drop, the tray, and on a long press adding or putting down a bead. */
function keeps(g: Game, q: TapQuery, d: TapTarget) {
  switch (d.kind) {
    case 'drop': case 'tray': return true;
    case 'pick': return addsTo(g, q, d.cell);
    case 'own': return !!q.long;
    case 'none': return false;
    default: { const never: never = d; return never; }
  }
}

/** Decide what a tap means (see the file comment). Work is bounded by the window around the touch, not the board. */
export function resolveTap(g: Game, q: TapQuery, t: TapTuning): TapDecision {
  if (!t.enabled) return { target: { kind: 'none' }, how: 'off', options: [] };
  const sel = q.sel, { cm, margin, reach } = tapCells(t, q.cellMm);
  // Rows from here down lie wholly within the aim margin above the tray's edge: they belong to the tray.
  const trayRow = q.trayMm === null ? Infinity : q.v + (q.trayMm - t.aimMarginMm) / Math.max(1e-6, q.cellMm);
  // Cells within reach are scored; the field reaches the aim margin and two cells further, so their depth is right.
  const cx = Math.floor(q.u), cy = Math.floor(q.v), R = Math.ceil(reach) + 1, E = R + Math.ceil(margin) + 2;
  const f = buildTapField(g, sel, q.inSel, cx - E, cy - E, cx + E, cy + E);
  const s = Math.max(1e-6, t.spreadMm), wShort = Math.max(0, t.shortfall);

  // Each cell in reach is a possible aim; a group's option is its best one (every cell of a group has the same prior,
  // so that is the smallest soft aim distance). The selection's own beads are one option however they're split. A
  // drop or a pickup starts at the group's cell nearest the touch.
  const aim = new Float64Array(f.groups).fill(Infinity), near = new Float64Array(f.groups).fill(Infinity);
  const nearAt = new Int32Array(f.groups).fill(-1);
  for (let y = Math.max(0, cy - R - f.y0); y <= Math.min(f.H - 1, cy + R - f.y0); y++) {
    for (let x = Math.max(0, cx - R - f.x0); x <= Math.min(f.W - 1, cx + R - f.x0); x++) {
      const i = y * f.W + x, L = f.group[i];
      if (L < 0 || f.y0 + y >= trayRow) continue;
      const r = reachTo(f, i, q.u, q.v);
      if (r > reach) continue;
      const a = aimAt(f, i, q.u, q.v, margin, wShort);
      if (a < aim[L]) aim[L] = a;
      if (r < near[L]) { near[L] = r; nearAt[L] = i; }
    }
  }
  const options: TapOption[] = [];
  let own: TapOption | null = null, ownNear = Infinity;
  for (let L = 0; L < f.groups; L++) {
    const i = nearAt[L];
    if (i < 0) continue;
    const x = i % f.W, cell = asCell((f.y0 + (i - x) / f.W) * g.w + f.x0 + x), k = f.kind[i];
    const kind = k === KIND_DROP ? 'drop' : k === KIND_PICK ? 'pick' : 'own';
    const prior = longShare(g, q, kind, cell, t) * (f.stuck[i] ? t.nowhere : 1);
    const closeness = Math.exp(-0.5 * (aim[L] * cm / s) ** 2);
    const o: TapOption = { target: { kind, cell }, prior, closeness, score: prior * closeness };
    if (kind !== 'own') { options.push(o); continue; }
    if (!own) { own = o; ownNear = near[L]; continue; }
    if (o.score > own.score) { own.score = o.score; own.closeness = o.closeness; }
    if (near[L] < ownNear) { ownNear = near[L]; own.target = o.target; }
  }
  if (own) options.push(own);
  if (q.trayMm !== null && Math.max(0, q.trayMm) <= t.reachMm) {
    const prior = tapShare('tray', sel, t);
    const closeness = Math.exp(-0.5 * (Math.max(0, q.trayMm + t.aimMarginMm) / s) ** 2);
    options.push({ target: { kind: 'tray' }, prior, closeness, score: prior * closeness });
  }
  options.sort((a, b) => b.score - a.score);

  const best = options[0];
  if (!best || best.score <= 0) return { target: { kind: 'none' }, how: 'none', options };
  // Drops and the tray are both moves that keep the beads going somewhere (Undo reverses either one); adding a bead
  // or putting one down on a long press keeps the selection too.
  const drop = options.find((o) => keeps(g, q, o.target));
  const ratio = g.rules.anyHole ? 1 : t.loseRatio; // with wrong-color moves on, a wrong drop is a real mistake too
  const pick = drop && best !== drop && best.score <= ratio * drop.score ? drop : best;
  return { target: pick.target, how: 'scored', options };
}
