// Save file format for export and import: the whole library (levels and game states as stored) plus settings, in
// one pack() container. ui/saves.ts gzips it for files and base64 text.
import { pack } from './pack.ts';
import type { PackedArray } from './pack.ts';
import { unpackBytes, asRecord, parseMetas } from './parse.ts';
import type { LoadError } from './parse.ts';
import { ok, err, attempt } from './result.ts';
import type { Result } from './result.ts';
import { parseSettings } from './settings.ts';
import type { Settings } from './settings.ts';
import type { Meta } from './types.ts';

/** A whole library: metas, stored level and game-state bytes by board id, and the settings. */
export interface SaveData {
  metas: Meta[];
  levels: Record<string, Uint8Array>;
  states: Record<string, Uint8Array>;
  settings: Settings;
  /** Balancing test records ('B_<id>' JSON, core/balance.ts) by board id; missing in older saves. */
  balance?: Record<string, unknown>;
}

export const SAVE_FORMAT = 'bead-sorter-save';
export const SAVE_VERSION = 1;

/**
 * data: {metas, levels: {id: Uint8Array}, states: {id: Uint8Array}, settings}. Levels and states are the stored
 * 'L_<id>' and 'S_<id>' bytes; a meta without a stored level is left out, except built-in boards (`builtin`), whose
 * levels come from the code and only their progress and game state are saved.
 */
export function encodeSave({ metas, levels, states, settings, balance = {} }: SaveData) {
  const arrays: Record<string, PackedArray> = {}, kept: Meta[] = [];
  for (const m of metas) {
    const level = levels[m.id], state = states[m.id];
    if (!level && !m.builtin) continue;
    kept.push(m);
    if (level) arrays['L_' + m.id] = level;
    if (state) arrays['S_' + m.id] = state;
    if (balance[m.id] !== undefined) arrays['B_' + m.id] = new TextEncoder().encode(JSON.stringify(balance[m.id]));
  }
  return pack({ format: SAVE_FORMAT, version: SAVE_VERSION, created: Date.now(), metas: kept, settings },
    arrays);
}

/** The inverse of encodeSave. Broken library entries are dropped; anything that isn't a save is an error. */
export function decodeSave(bytes: Uint8Array): Result<SaveData, LoadError> {
  const u = unpackBytes(bytes);
  const j = u.ok ? asRecord(u.value.json) : null;
  if (!u.ok || !j || j['format'] !== SAVE_FORMAT || !Array.isArray(j['metas'])) return err({ kind: 'not-a-save' });
  const version = j['version'];
  if (typeof version !== 'number') return err({ kind: 'not-a-save' });
  if (version > SAVE_VERSION) return err({ kind: 'newer', version });
  const levels: Record<string, Uint8Array> = {}, states: Record<string, Uint8Array> = {}, metas: Meta[] = [];
  const balance: Record<string, unknown> = {};
  for (const m of parseMetas(j['metas']).metas) {
    const l = u.value.arrays['L_' + m.id];
    if (!(l instanceof Uint8Array) && !m.builtin) continue;
    metas.push(m);
    if (l instanceof Uint8Array) levels[m.id] = l.slice();
    const s = u.value.arrays['S_' + m.id];
    if (s instanceof Uint8Array) states[m.id] = s.slice();
    const b = u.value.arrays['B_' + m.id];
    const rec = b instanceof Uint8Array ? attempt(() => JSON.parse(new TextDecoder().decode(b)) as unknown) : null;
    if (rec?.ok) balance[m.id] = rec.value;
  }
  return ok({ metas, levels, states, settings: parseSettings(j['settings']), balance });
}
