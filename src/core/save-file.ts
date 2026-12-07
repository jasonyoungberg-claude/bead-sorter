// Save file format for export and import: the whole library (levels and game states as stored) plus settings, in
// one pack() container. ui/saves.ts gzips it for files and base64 text.
import { pack, unpack } from './pack.ts';
import type { PackedArray } from './pack.ts';
import type { Meta } from './types.ts';

/** A whole library: metas, stored level and game-state bytes by board id, and the settings object. */
export interface SaveData {
  metas: Meta[];
  levels: Record<string, Uint8Array>;
  states: Record<string, Uint8Array>;
  settings: Record<string, unknown>;
}

export const SAVE_FORMAT = 'bead-sorter-save';
export const SAVE_VERSION = 1;

/**
 * data: {metas, levels: {id: Uint8Array}, states: {id: Uint8Array}, settings}. Levels and states are the stored
 * 'L_<id>' and 'S_<id>' bytes; a meta without a stored level is left out, except built-in boards (`builtin`), whose
 * levels come from the code and only their progress and game state are saved.
 */
export function encodeSave({ metas, levels, states, settings }: SaveData) {
  const arrays: Record<string, PackedArray> = {}, kept: Meta[] = [];
  for (const m of metas) {
    if (!levels[m.id] && !m.builtin) continue;
    kept.push(m);
    if (levels[m.id]) arrays['L_' + m.id] = levels[m.id];
    if (states[m.id]) arrays['S_' + m.id] = states[m.id];
  }
  return pack({ format: SAVE_FORMAT, version: SAVE_VERSION, created: Date.now(), metas: kept, settings: settings || {} },
    arrays);
}

/** The inverse of encodeSave. Throws an Error with a readable message for anything that isn't a save. */
export function decodeSave(bytes: Uint8Array): SaveData {
  let u;
  try { u = unpack(bytes); } catch { throw new Error("That isn't a Bead Sorter save"); }
  const j = u.json;
  if (!j || j.format !== SAVE_FORMAT || !Array.isArray(j.metas)) throw new Error("That isn't a Bead Sorter save");
  if (!(j.version <= SAVE_VERSION)) throw new Error('That save comes from a newer version of the game');
  const levels: Record<string, Uint8Array> = {}, states: Record<string, Uint8Array> = {}, metas: Meta[] = [];

  for (const m of j.metas) {
    if (!m || typeof m.id !== 'string') continue;
    const l = u.arrays['L_' + m.id];
    if (!(l instanceof Uint8Array) && !m.builtin) continue;
    metas.push(m);
    if (l instanceof Uint8Array) levels[m.id] = l.slice();
    const s = u.arrays['S_' + m.id];
    if (s instanceof Uint8Array) states[m.id] = s.slice();
  }
  return { metas, levels, states, settings: j.settings && typeof j.settings === 'object' ? j.settings : {} };
}
