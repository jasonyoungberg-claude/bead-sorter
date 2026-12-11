// Tray balancing tests: which board and which tray start/step a new test game gets, the record a test keeps (its
// values, its move log, the player's feedback), the parser for stored records and the data export.
// A test game is a copy of a board from the "Balancing Test Boards" folder whose tray size is locked (Meta.balance).
import { asRecord } from './parse.ts';
import { ok, err } from './result.ts';
import type { Result } from './result.ts';
import type { LoadError } from './parse.ts';
import type { Level } from './types.ts';

/** Where the boards to test come from (the player fills it) and where test games go. */
export const BOARDS_FOLDER = 'Balancing Test Boards';
export const GAMES_FOLDER = 'Balancing Test Games';

// ---------- the values ----------

/** What the tray formula reads from a board: beads N, colors C and the largest color's beads L. */
export interface BoardStats { readonly N: number; readonly C: number; readonly L: number }

export function boardStats(level: Level): BoardStats {
  const n = level.palette.length / 3, count = new Uint32Array(n + 1);
  for (let i = 0; i < level.target.length; i++) count[level.target[i]!]!++;
  let N = 0, C = 0, L = 0;
  for (let c = 1; c <= n; c++) { const k = count[c]!; if (k) { N += k; C++; L = Math.max(L, k); } }
  return { N, C, L };
}

/** The board's scale for the tray: its largest color plus 3√N (the "Tray size from the board" research). */
export const scaleX = (s: BoardStats) => s.L + 3 * Math.sqrt(s.N);

/**
 * The centre of the test space and its multiples: start = a × X/12 (at least 4), step = b × 3X/(4C) (at least 1).
 * a = b = 1 is the research's recommendation; the tests spread a and b around it.
 */
export function formulaTray(s: BoardStats, a = 1, b = 1) {
  const X = scaleX(s);
  return { start: Math.max(4, Math.round(a * X / 12)), step: Math.max(1, Math.round(b * 3 * X / (4 * Math.max(1, s.C)))) };
}

/** a and b run from 2^-SPREAD to 2^SPREAD (×0.42 to ×2.38), evenly in log scale. */
export const SPREAD = 1.25;
/** A design coordinate in [0, 1) as a factor: 0.5 is ×1. */
export const factorOf = (u: number) => 2 ** ((2 * u - 1) * SPREAD);

/**
 * The k-th test's place in the (start, step) square, both in [0, 1): an R2 low-discrepancy sequence (Roberts 2018)
 * started at the centre, so the first test is the recommended values and every later prefix of tests covers the
 * square evenly, without a fixed number of tests in mind.
 */
export function designPoint(k: number): readonly [u: number, v: number] {
  const g = 1.324717957244746; // the plastic number
  const frac = (x: number) => x - Math.floor(x);
  return [frac(0.5 + k / g), frac(0.5 + k / (g * g))];
}

/** A board that can be tested: its id and name, and its stats. */
export interface TestBoard extends BoardStats { readonly id: string; readonly name: string }
/** An earlier test: which board, its size and where it sat in the square. */
export interface PastTest { readonly source: string; readonly N: number; readonly u: number; readonly v: number }

/** Board sizes are compared as log2(beads) / SIZE_SPAN (100 to 44,000 beads spans about 9). */
const SIZE_SPAN = 8;
/** A different board counts as this far apart even at the same size. */
const OTHER_BOARD = 0.25;

/**
 * The next test: the k-th design point, on one of the boards with the fewest tests so far (so every board is played
 * before any is played again: boards differ in ways no count captures). Among those, the board farthest from every
 * earlier test in the square plus board size, so similar values don't land on similar boards; then the one nearest
 * the median size. Null when there are no boards.
 */
export function pickTest(boards: readonly TestBoard[], past: readonly PastTest[], k: number) {
  if (!boards.length) return null;
  const [u, v] = designPoint(k);
  const sizes = boards.map((b) => Math.log2(Math.max(1, b.N))).sort((x, y) => x - y);
  const median = sizes[sizes.length >> 1]!;
  let best: TestBoard | null = null, bestKey: readonly number[] = [];
  for (const b of boards) {
    let near = Infinity, uses = 0;
    const size = Math.log2(Math.max(1, b.N));
    for (const p of past) {
      const same = p.source === b.id;
      if (same) uses++;
      const ds = (size - Math.log2(Math.max(1, p.N))) / SIZE_SPAN;
      near = Math.min(near, (u - p.u) ** 2 + (v - p.v) ** 2 + ds * ds + (same ? 0 : OTHER_BOARD ** 2));
    }
    const key = [-uses, near, -Math.abs(size - median)]; // bigger is better, in this order
    const at = key.findIndex((x, i) => !(x === bestKey[i] || Math.abs(x - bestKey[i]!) <= 1e-9));
    if (!best || (at >= 0 && key[at]! > bestKey[at]!)) { best = b; bestKey = key; }
  }
  const board = best!, a = factorOf(u), bb = factorOf(v);
  return { board, u, v, a, b: bb, ...formulaTray(board, a, bb) };
}

// ---------- the record ----------

export const TRAY_FEELS = ['small', 'right', 'big'] as const;
export type TrayFeel = (typeof TRAY_FEELS)[number];
const isTrayFeel = (x: unknown): x is TrayFeel => (TRAY_FEELS as readonly unknown[]).includes(x);

/** What the player said about a test game: a score from 1 to 10, how the tray felt, and free text. */
export interface Feedback { score: number | null; tray: TrayFeel | null; text: string; at: number }

/** Something that happened in a test game, at time t (ms since 1970). Moves keep their cells (as they went, so undo
 * lists them reversed) so a game can be replayed from the seed. */
export type BalanceEvent =
  | { t: number; e: 'open' | 'leave' | 'reset' | 'win' }
  /** A drop into the tray that didn't fit: `want` beads, `free` slots. */
  | { t: number; e: 'full'; want: number; free: number }
  | { t: number; e: 'move' | 'undo' | 'redo'; c: number; k: number; from: number[] | null; to: number[] | null;
    /** After it: tray slots, beads in the tray, finished colors, slots it unlocked (negative on undo). */
    cap: number; tray: number; done: number; unlocked: number };
const EVENT_KINDS = ['open', 'leave', 'reset', 'win', 'full', 'move', 'undo', 'redo'] as const;

/** One test game's record ('B_<id>' in storage). */
export interface BalanceRecord {
  /** Which test this was (its design point). */
  k: number;
  source: { id: string; name: string };
  created: number;
  start: number; step: number;
  a: number; b: number; u: number; v: number;
  stats: BoardStats;
  seed: number;
  layout: string;
  feedback: Feedback | null;
  events: BalanceEvent[];
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const cellList = (x: unknown): number[] | null | undefined =>
  (x === null ? null : Array.isArray(x) && x.every(isCount) ? (x as number[]) : undefined);

function parseEvent(raw: unknown): BalanceEvent | null {
  const o = asRecord(raw);
  const t = o?.['t'], e = o?.['e'];
  if (!o || !isNum(t) || !(EVENT_KINDS as readonly unknown[]).includes(e)) return null;
  switch (e as (typeof EVENT_KINDS)[number]) {
    case 'open': case 'leave': case 'reset': case 'win': return { t, e: e as 'open' };
    case 'full': {
      const want = o['want'], free = o['free'];
      return isNum(want) && isNum(free) ? { t, e: 'full', want, free } : null;
    }
    case 'move': case 'undo': case 'redo': {
      const { c, k, cap, tray, done, unlocked } = o, from = cellList(o['from']), to = cellList(o['to']);
      if (!isCount(c) || !isCount(k) || !isNum(cap) || !isNum(tray) || !isNum(done) || !isNum(unlocked)) return null;
      if (from === undefined || to === undefined) return null;
      return { t, e: e as 'move', c, k, from, to, cap, tray, done, unlocked };
    }
  }
}

export function parseFeedback(raw: unknown): Feedback | null {
  const o = asRecord(raw);
  if (!o) return null;
  const score = o['score'], tray = o['tray'], text = o['text'], at = o['at'];
  return {
    score: isNum(score) && score >= 1 && score <= 10 ? Math.round(score) : null,
    tray: isTrayFeel(tray) ? tray : null,
    text: typeof text === 'string' ? text : '',
    at: isNum(at) ? at : 0,
  };
}

/** A stored record. The values must be there; a broken event is dropped rather than losing the rest of the log. */
export function parseBalanceRecord(raw: unknown): Result<BalanceRecord, LoadError> {
  const o = asRecord(raw);
  const bad = (detail: string) => err<LoadError>({ kind: 'invalid', detail });
  if (!o) return bad('balancing record');
  const { k, created, start, step, a, b, u, v, seed, layout } = o;
  const src = asRecord(o['source']), stats = asRecord(o['stats']);
  if (!isCount(k) || !isNum(created) || !isCount(start) || !isCount(step) || !isNum(seed)) return bad('balancing values');
  if (!isNum(a) || !isNum(b) || !isNum(u) || !isNum(v)) return bad('balancing values');
  const N = stats?.['N'], C = stats?.['C'], L = stats?.['L'];
  if (!isCount(N) || !isCount(C) || !isCount(L)) return bad('board stats');
  const events: BalanceEvent[] = [];
  for (const x of Array.isArray(o['events']) ? o['events'] : []) { const ev = parseEvent(x); if (ev) events.push(ev); }
  return ok({
    k, created, start, step, a, b, u, v, seed, layout: typeof layout === 'string' ? layout : '',
    source: { id: typeof src?.['id'] === 'string' ? src['id'] : '', name: typeof src?.['name'] === 'string' ? src['name'] : '' },
    stats: { N, C, L }, feedback: parseFeedback(o['feedback']), events,
  });
}

// ---------- export ----------

/** Time spent playing: the gaps between events, each counted up to `idle` ms (a longer gap is a break). */
export function activeMs(events: readonly BalanceEvent[], idle = 60000) {
  let ms = 0;
  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1]!;
    if (prev.e === 'leave') continue;
    ms += Math.min(idle, Math.max(0, events[i]!.t - prev.t));
  }
  return ms;
}

/** How a test game ended up (from the open game state, or the saved one). */
export interface Outcome { won: boolean; moves: number; progress: number; colorsDone: number; capacity: number }

/** One test game in the export: its record, its board (so the data stands alone) and how it ended. */
export interface ExportGame { id: string; name: string; rec: BalanceRecord; level: Level; outcome: Outcome | null;
  /** The game's normal tray plan for this board at export time, for comparison. */
  current: { start: number; step: number } }

export const EXPORT_FORMAT = 'bead-sorter-balancing';
export const EXPORT_VERSION = 1;

const hex = (p: Uint8Array, c: number) => '#' + [0, 1, 2].map((j) => p[c * 3 + j]!.toString(16).padStart(2, '0')).join('');

/** Every test game as plain JSON data, for analysing the tray formula. */
export function balanceExport(games: readonly ExportGame[], app: Record<string, unknown>, now = Date.now()) {
  return {
    format: EXPORT_FORMAT, version: EXPORT_VERSION, exported: new Date(now).toISOString(), app,
    design: {
      formula: 'X = L + 3*sqrt(N); start = max(4, round(a*X/12)); step = max(1, round(b*3*X/(4*C)))',
      factors: [factorOf(0), factorOf(1)], sequence: 'R2 from the centre (k = 0 is a = b = 1)',
      events: 'move/undo/redo cells are board indices y*w+x as the beads went (null = the tray); t is ms since 1970',
    },
    games: games.map(({ id, name, rec, level, outcome, current }) => ({
      id, name, k: rec.k, created: new Date(rec.created).toISOString(), source: rec.source,
      values: { start: rec.start, step: rec.step, a: rec.a, b: rec.b, u: rec.u, v: rec.v },
      centre: formulaTray(rec.stats), current,
      board: { ...rec.stats, X: scaleX(rec.stats), w: level.w, h: level.h,
        palette: Array.from({ length: level.palette.length / 3 }, (_, c) => hex(level.palette, c)), target: Array.from(level.target) },
      seed: rec.seed, layout: rec.layout, outcome, playMs: activeMs(rec.events), feedback: rec.feedback, events: rec.events,
    })),
  };
}
