// Tap correction: what a tap on the board most likely meant. Only useful options near the touch count (holes the
// selection can drop into, loose bead groups, the selection itself, the tray). Each scores its closeness to where a
// player would aim for it (well inside a big group, the middle line of a thin arm, the center of a lone bead) times a
// prior for that kind of action, and a drop wins unless an option that loses the selection scores clearly higher. A
// touch in the middle of a useful cell always means that cell. Pure: play/tap-target.ts feeds it the touch and tuning.
import type { Game } from './game.ts';
import type { Selection } from './types.ts';
import { asCell } from './brand.ts';
import type { CellIndex } from './brand.ts';

/** Tap correction's tuning (developer menu; everyone else gets TAP_DEFAULTS). Distances are mm on screen. */
export interface TapTuning {
  /** Off: a tap acts on the cell under the finger, as before tap correction. */
  enabled: boolean;
  /** Options farther than this from the touch don't count. */
  reachMm: number;
  /** A touch in this middle fraction of a useful cell takes that cell as is. */
  directZone: number;
  /** Once beads are this big on screen, any touch on a useful cell takes that cell. */
  directBigMm: number;
  /** How far inside its edge a player aims for an option (a lone bead: its center). */
  aimMarginMm: number;
  /** Spread of touch error: closeness = exp(-½ (distance to the aim / spread)²). */
  spreadMm: number;
  /** Priors for each kind of action while holding a selection; only their ratios matter. */
  priorDrop: number;
  priorSwitch: number;
  priorPutDown: number;
  priorTray: number;
  /** Prior factor for a bead group whose color has nowhere to go (no free hole of its color, no tray room). */
  nowhere: number;
  /** An option that loses the selection (switch, put down, tray) must score this many times the best drop. */
  loseRatio: number;
  /** Millimetres per CSS pixel: 1/160 inch on Android, close to it on most phones. */
  mmPerPx: number;
}

export const TAP_DEFAULTS: Readonly<TapTuning> = {
  enabled: true, reachMm: 4, directZone: 0.6, directBigMm: 7, aimMarginMm: 1.5, spreadMm: 1.5,
  priorDrop: 0.7, priorSwitch: 0.2, priorPutDown: 0.05, priorTray: 0.05, nowhere: 0.3, loseRatio: 2, mmPerPx: 25.4 / 160,
};

/** The numeric tuning values and the range each may take (the developer menu's sliders use the same ranges). */
export const TAP_NUMBERS = ['reachMm', 'directZone', 'directBigMm', 'aimMarginMm', 'spreadMm', 'priorDrop', 'priorSwitch',
  'priorPutDown', 'priorTray', 'nowhere', 'loseRatio', 'mmPerPx'] as const;
export type TapNumber = (typeof TAP_NUMBERS)[number];
export const TAP_RANGES: Readonly<Record<TapNumber, readonly [min: number, max: number, step: number]>> = {
  reachMm: [0, 10, 0.25], directZone: [0, 1, 0.05], directBigMm: [1, 15, 0.5], aimMarginMm: [0, 5, 0.25],
  spreadMm: [0.25, 5, 0.25], priorDrop: [0, 1, 0.05], priorSwitch: [0, 1, 0.05], priorPutDown: [0, 1, 0.05],
  priorTray: [0, 1, 0.05], nowhere: [0, 1, 0.05], loseRatio: [1, 5, 0.25], mmPerPx: [0.1, 0.25, 0.001],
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
export interface TapDecision { target: TapTarget; how: 'off' | 'direct' | 'scored' | 'none'; options: TapOption[] }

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
}

// Cell classes in the window: 0 = no use, OWN = the selection's beads, holeCode(c) / beadCode(c) for color c.
const OWN = 1;
const holeCode = (c: number) => 2 * c + 2, beadCode = (c: number) => 2 * c + 3;
const isHoleCode = (k: number) => k >= 2 && k % 2 === 0;
/** Window radius cap in cells: on beads too small to see, the search stays bounded (at most 193 × 193 cells). */
const MAX_CELLS = 96;

/** Decide what a tap means (see the file comment). Work is bounded by the window around the touch, not the board. */
export function resolveTap(g: Game, q: TapQuery, t: TapTuning): TapDecision {
  if (!t.enabled) return { target: { kind: 'none' }, how: 'off', options: [] };
  const { w, h, beads, target } = g, sel = q.sel, anyHole = g.rules.anyHole;
  const cm = Math.max(1e-6, q.cellMm);
  const margin = Math.min(MAX_CELLS / 4, t.aimMarginMm / cm);
  const reach = Math.min(MAX_CELLS - margin - 2, t.reachMm / cm);
  const cx = Math.floor(q.u), cy = Math.floor(q.v), E = Math.ceil(reach + margin + 2);
  const x0 = Math.max(0, cx - E), x1 = Math.min(w - 1, cx + E), y0 = Math.max(0, cy - E), y1 = Math.min(h - 1, cy + E);
  const W = Math.max(0, x1 - x0 + 1), H = Math.max(0, y1 - y0 + 1), n = W * H;

  // Classify the window's cells.
  const code = new Int32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const j = (y0 + y) * w + x0 + x, b = beads[j], tg = target[j];
      let k = 0;
      if (!tg) k = 0;
      else if (b === 0) k = sel && (anyHole || tg === sel.color) ? holeCode(tg) : 0;
      else if (b === tg) k = 0; // locked
      else if (sel && sel.src === 'board' && q.inSel(j)) k = OWN;
      else k = beadCode(b);
      code[y * W + x] = k;
    }
  }

  // Groups: 8-connected cells of one class (what selectBoard and a drop's fill treat as one).
  const label = new Int32Array(n).fill(-1), queue = new Int32Array(n), labelCode: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!code[s] || label[s] >= 0) continue;
    const L = labelCode.length, k = code[s];
    labelCode.push(k);
    let head = 0, tail = 0;
    queue[tail++] = s; label[s] = L;
    while (head < tail) {
      const i = queue[head++], x = i % W, y = (i - x) / W;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const jj = ny * W + nx;
          if (label[jj] < 0 && code[jj] === k) { label[jj] = L; queue[tail++] = jj; }
        }
      }
    }
  }

  // Depth of each cell inside its group, in cells: from its center to the group's edge. The board's edge is an edge;
  // the window's edge is not (the group may go on past it). Two chamfer passes within each group.
  const dep = new Float32Array(n).fill(Infinity);
  const other = (x: number, y: number, L: number) => {
    const bx = x0 + x, by = y0 + y;
    if (bx < 0 || by < 0 || bx >= w || by >= h) return true;
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    return label[y * W + x] !== L;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const L = label[y * W + x];
      if (L < 0) continue;
      if (other(x - 1, y, L) || other(x + 1, y, L) || other(x, y - 1, L) || other(x, y + 1, L)) dep[y * W + x] = 0.5;
      else if (other(x - 1, y - 1, L) || other(x + 1, y - 1, L) || other(x - 1, y + 1, L) || other(x + 1, y + 1, L)) {
        dep[y * W + x] = Math.SQRT1_2;
      }
    }
  }
  const relax = (i: number, x: number, y: number, step: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const jj = y * W + x;
    if (label[jj] === label[i] && dep[jj] + step < dep[i]) dep[i] = dep[jj] + step;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (label[i] < 0) continue;
      relax(i, x - 1, y, 1); relax(i, x - 1, y - 1, Math.SQRT2); relax(i, x, y - 1, 1); relax(i, x + 1, y - 1, Math.SQRT2);
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (label[i] < 0) continue;
      relax(i, x + 1, y, 1); relax(i, x + 1, y + 1, Math.SQRT2); relax(i, x, y + 1, 1); relax(i, x - 1, y + 1, Math.SQRT2);
    }
  }

  // A ridge cell is at least as deep as every neighbour in its group: the middle line of a thin arm or a lone bead.
  const ridge = (i: number, x: number, y: number) => {
    for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
        const jj = ny * W + nx;
        if (label[jj] === label[i] && dep[jj] > dep[i] + 1e-6) return false;
      }
    }
    return true;
  };

  // Per group: deepest cell, then the nearest aim point and the group's cell nearest the touch (where a drop fills
  // from, or a pickup starts). Aim points are the cells at least `margin` deep (or as deep as the group gets), and
  // the ridge cells: a player aims at the middle of a thin arm, not at the thick part of its group far away.
  const G = labelCode.length;
  const maxDep = new Float32Array(G), aimD2 = new Float64Array(G).fill(Infinity);
  const near = new Float64Array(G).fill(Infinity), nearC = new Float64Array(G).fill(Infinity), nearCell = new Int32Array(G);
  for (let i = 0; i < n; i++) { const L = label[i]; if (L >= 0 && dep[i] > maxDep[L]) maxDep[L] = dep[i]; }
  for (let i = 0; i < n; i++) {
    const L = label[i];
    if (L < 0) continue;
    const x = i % W, y = (i - x) / W, bx = x0 + x, by = y0 + y;
    const ex = q.u - (bx + 0.5), ey = q.v - (by + 0.5), d2 = ex * ex + ey * ey;
    if (d2 < aimD2[L] && (dep[i] >= Math.min(margin, maxDep[L]) - 1e-6 || ridge(i, x, y))) aimD2[L] = d2;
    const rx = Math.max(bx - q.u, 0, q.u - bx - 1), ry = Math.max(by - q.v, 0, q.v - by - 1), r = Math.hypot(rx, ry);
    if (r < near[L] || (r === near[L] && d2 < nearC[L])) { near[L] = r; nearC[L] = d2; nearCell[L] = by * w + bx; }
  }

  // Options in reach. The selection's own beads are one option however they're split.
  type Raw = { target: TapOption['target']; dAimMm: number; weight: number };
  const raw: Raw[] = [];
  let own: Raw | null = null, ownNear = Infinity;
  const somewhere = (c: number) => (anyHole ? g.freeTotal > 0 : g.free[c] > 0) || g.trayFree() > 0;
  for (let L = 0; L < G; L++) {
    if (near[L] > reach) continue;
    const k = labelCode[L], cell = asCell(nearCell[L]), dAimMm = Math.sqrt(aimD2[L]) * cm;
    if (k === OWN) {
      if (!own) own = { target: { kind: 'own', cell }, dAimMm, weight: 1 };
      else own.dAimMm = Math.min(own.dAimMm, dAimMm);
      if (near[L] < ownNear) { ownNear = near[L]; own.target = { kind: 'own', cell }; }
    } else if (isHoleCode(k)) raw.push({ target: { kind: 'drop', cell }, dAimMm, weight: 1 });
    else raw.push({ target: { kind: 'pick', cell }, dAimMm, weight: somewhere((k - 3) / 2) ? 1 : t.nowhere });
  }
  if (own) raw.push(own);
  if (q.trayMm !== null && Math.max(0, q.trayMm) <= t.reachMm) {
    raw.push({ target: { kind: 'tray' }, dAimMm: Math.max(0, q.trayMm + t.aimMarginMm), weight: 1 });
  }

  // Priors: each kind's share, split among that kind's options by weight.
  const share = (kind: TapKind) => {
    if (!sel) return kind === 'pick' ? 1 : 0;
    return kind === 'drop' ? t.priorDrop : kind === 'pick' ? t.priorSwitch : kind === 'own' ? t.priorPutDown : t.priorTray;
  };
  const sums = new Map<TapKind, number>();
  for (const r of raw) sums.set(r.target.kind, (sums.get(r.target.kind) ?? 0) + r.weight);
  const s = Math.max(1e-6, t.spreadMm);
  const options: TapOption[] = raw.map((r) => {
    const prior = share(r.target.kind) * r.weight / (sums.get(r.target.kind) ?? 1);
    const closeness = Math.exp(-0.5 * (r.dAimMm / s) ** 2);
    return { target: r.target, prior, closeness, score: prior * closeness };
  });
  options.sort((a, b) => b.score - a.score);

  // A touch in the middle of a useful cell (or anywhere on one, once beads are big) takes that cell.
  if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) {
    const i = (cy - y0) * W + (cx - x0), k = code[i], half = t.directZone / 2;
    const fu = q.u - cx - 0.5, fv = q.v - cy - 0.5;
    if (k && (q.cellMm >= t.directBigMm || (Math.abs(fu) <= half && Math.abs(fv) <= half))) {
      const cell = asCell(cy * w + cx);
      const target: TapTarget =
        k === OWN ? { kind: 'own', cell } : isHoleCode(k) ? { kind: 'drop', cell } : { kind: 'pick', cell };
      return { target, how: 'direct', options };
    }
  }

  const best = options[0];
  if (!best || best.score <= 0) return { target: { kind: 'none' }, how: 'none', options };
  const drop = options.find((o) => o.target.kind === 'drop');
  const ratio = anyHole ? 1 : t.loseRatio; // with wrong-color moves on, a wrong drop is a real mistake too
  const pick = drop && best.target.kind !== 'drop' && best.score <= ratio * drop.score ? drop : best;
  return { target: pick.target, how: 'scored', options };
}
