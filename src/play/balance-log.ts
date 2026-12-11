// The open balancing test game's record (core/balance.ts, 'B_<id>' in storage): loaded when the game opens, and
// every move, undo, redo, full-tray drop, open, leave, reset and win appended to its log; saved with the game.
import { store } from '../platform/storage.ts';
import { parseBalanceRecord } from '../core/balance.ts';
import type { BalanceEvent, BalanceRecord, Feedback } from '../core/balance.ts';
import type { Meta, MoveResult } from '../core/types.ts';
import type { Game } from '../core/game.ts';

/** The open test game: its id, its record, and whether the record changed since it was saved. */
let cur: { id: string; rec: BalanceRecord; dirty: boolean } | null = null;

export const balanceKey = (id: string) => 'B_' + id;

/** A test game's stored record, or null (not a test game, or the record is missing or broken). */
export async function readBalance(id: string): Promise<BalanceRecord | null> {
  let raw: unknown = null;
  try { raw = await store.getJSON(balanceKey(id)); } catch (e) { console.warn('Unreadable balancing record', e); }
  if (raw === null || raw === undefined) return null;
  const rec = parseBalanceRecord(raw);
  if (!rec.ok) { console.warn('Balancing record', rec.error); return null; }
  return rec.value;
}

/** The open game's record, while a test game is open. */
export const openRecord = () => cur?.rec ?? null;

function log(ev: BalanceEvent) {
  if (!cur) return;
  cur.rec.events.push(ev);
  cur.dirty = true;
}

/** A test game opens (session.ts openLevel): load its record and log the open. `moves` is the game's move count: a
 * game that starts over with moves in its log was reset from the library, which the log notes. */
export async function openBalance(meta: Meta, moves: number) {
  closeBalance();
  if (!meta.balance) return;
  const rec = await readBalance(meta.id);
  if (!rec) return;
  cur = { id: meta.id, rec, dirty: false };
  const lastReset = rec.events.findLastIndex((e) => e.e === 'reset');
  if (!moves && rec.events.slice(lastReset + 1).some((e) => e.e === 'move')) log({ t: Date.now(), e: 'reset' });
  log({ t: Date.now(), e: 'open' });
}

/** The open test game was reset (session.ts resetLevel). */
export function logReset() { log({ t: Date.now(), e: 'reset' }); }

/** A drop into the tray that didn't fit. */
export function logTrayFull(want: number, free: number) { log({ t: Date.now(), e: 'full', want, free }); }

/** A move, undo or redo as it was applied (moves.ts afterMove); a winning move also logs the win. */
export function logMove(g: Game, res: MoveResult) {
  if (!cur) return;
  const { rec, how } = res;
  log({ t: Date.now(), e: how, c: rec.c, k: rec.k, from: res.from ? Array.from(res.from) : null,
    to: res.to ? Array.from(res.to) : null, cap: g.capacity, tray: g.trayCount, done: g.doneColors, unlocked: res.unlocked });
  if (res.completed && g.won) log({ t: Date.now(), e: 'win' });
}

/** Store the player's feedback on the open test game, and save. */
export function setFeedback(f: Feedback) {
  if (!cur) return;
  cur.rec.feedback = f;
  cur.dirty = true;
  saveBalance();
}

/** Write the record if it changed (session.ts saveNow). */
export function saveBalance() {
  if (!cur || !cur.dirty) return;
  cur.dirty = false;
  store.putJSON(balanceKey(cur.id), cur.rec).catch((e: Error) => console.warn('Balancing record not saved', e));
}

/** Leaving the test game: log it, save, and forget it. */
export function closeBalance() {
  if (!cur) return;
  log({ t: Date.now(), e: 'leave' });
  saveBalance();
  cur = null;
}
