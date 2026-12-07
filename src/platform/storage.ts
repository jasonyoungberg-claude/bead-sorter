// Persistence: IndexedDB on the web (persistent storage requested), app-private files on Android.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import type { FileInfo } from '@capacitor/filesystem';
import { STORAGE_SUFFIX } from './build-info.ts';

const native = Capacitor.isNativePlatform();
// PR builds keep their saves apart from the real game, also when the Android app runs one (platform/builds.ts).
// They start empty; store.copyFromMain() replaces them with a one-way copy of the real saves.
const MAIN_DIR = 'beads', MAIN_DB = 'bead-sorter';
const DIR = MAIN_DIR + STORAGE_SUFFIX;
const PR_DIR = /^beads-pr-\d+$/, PR_DB = /^bead-sorter-pr-\d+$/; // every PR build's saves (store.deletePrSaves())
const PENDING = '_copy-pending'; // Android: marker for a copy from main that has not finished; the next launch redoes it

/** One saved entry from dumpAll(): its key (a file name on Android), its data, and whether it is JSON. */
export type DumpEntry = [key: string, data: unknown, json?: boolean];

function toB64(u8: Uint8Array) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}
function fromB64(b64: string) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

// ---------- IndexedDB ----------
let dbp: Promise<IDBDatabase> | null = null;
function openDB(name: string, create: boolean) {
  return new Promise<IDBDatabase>((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('no idb'));
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      if (!create) { r.transaction!.abort(); return; } // don't create the main database just to read it
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const done = <T>(req: IDBRequest<T>) => new Promise<T>((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function copyMainDB(d: IDBDatabase) {
  let main: IDBDatabase | null = null;
  try { main = await openDB(MAIN_DB, false); } catch { /* no real saves on this site yet */ }
  const src = main && main.transaction('kv').objectStore('kv');
  const [keys, values]: [IDBValidKey[], unknown[]] =
    src ? await Promise.all([done(src.getAllKeys()), done(src.getAll())]) : [[], []];
  if (main) main.close();
  const tx = d.transaction('kv', 'readwrite'), kv = tx.objectStore('kv');
  kv.clear(); // one transaction: the PR's saves are replaced all at once or not at all
  keys.forEach((k, i) => kv.put(values[i], k));
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
}
function db() {
  if (!dbp) dbp = openDB(MAIN_DB + STORAGE_SUFFIX, true);
  return dbp;
}
const deleteDB = (name: string) => new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = res; });
const mem = new Map<IDBValidKey, unknown>(); // fallback when IndexedDB is unavailable (e.g. sandboxed previews)
let useMem = false;
/** Run one request on the 'kv' store (or the in-memory fallback, which has get, put and delete). */
async function idb(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | undefined): Promise<unknown> {
  let d: IDBDatabase;
  if (!useMem) { try { d = await db(); } catch { useMem = true; } }
  if (useMem) {
    const fake = { get: (k: IDBValidKey) => ({ result: mem.get(k) }),
      put: (v: unknown, k: IDBValidKey) => { mem.set(k, v); return {}; }, delete: (k: IDBValidKey) => { mem.delete(k); return {}; } };

    const r = fn(fake as unknown as IDBObjectStore); return r && r.result;
  }
  return new Promise((res, rej) => {
    const tx = d!.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

// Android: copy beads/ into this PR build's folder (store.copyFromMain(), or the next launch after an interrupted copy).
async function copyMainFiles(force: boolean) {
  const fs = { directory: Directory.Data };
  let pending = false;
  try { await Filesystem.stat({ path: `${DIR}/${PENDING}`, ...fs }); pending = true; } catch {}
  if (!force && !pending) return;
  await Filesystem.rmdir({ path: DIR, ...fs, recursive: true }).catch(() => {});
  await Filesystem.writeFile({ path: `${DIR}/${PENDING}`, data: '', ...fs, encoding: Encoding.UTF8, recursive: true });
  let files: FileInfo[] = [];
  try { files = (await Filesystem.readdir({ path: MAIN_DIR, ...fs })).files; } catch { /* no real saves yet */ }
  for (const f of files) {
    if (f.type === 'directory') continue;
    await Filesystem.copy({ from: `${MAIN_DIR}/${f.name}`, to: `${DIR}/${f.name}`, directory: Directory.Data, toDirectory: Directory.Data });
  }
  await Filesystem.deleteFile({ path: `${DIR}/${PENDING}`, ...fs });
}

export const store = {
  async init() {
    if (!native && navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch {} }
    if (native && STORAGE_SUFFIX) { try { await copyMainFiles(false); } catch { /* the next launch tries again */ } }
  },
  /** PR builds only: replace this build's saves with a copy of the real ones. Reload afterwards. */
  async copyFromMain() {
    if (!STORAGE_SUFFIX) return;
    if (native) await copyMainFiles(true);
    else if (!useMem) await copyMainDB(await db());
  },
  /** Delete every save of this build (the main game's, or this PR build's). Reload afterwards. */
  async clear() {
    if (native) await Filesystem.rmdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {});
    else if (useMem) mem.clear();
    else await idb('readwrite', (s) => s.clear());
  },
  /** Delete the saves of every PR build (web previews and PR builds in the app). Returns how many were deleted. */
  async deletePrSaves() {
    let n = 0;
    if (native) {
      let dirs: FileInfo[] = [];
      try { dirs = (await Filesystem.readdir({ path: '', directory: Directory.Data })).files; } catch {}
      for (const f of dirs) {
        if (f.type !== 'directory' || !PR_DIR.test(f.name)) continue;
        await Filesystem.rmdir({ path: f.name, directory: Directory.Data, recursive: true }).catch(() => {});
        n++;
      }
    } else if (typeof indexedDB !== 'undefined' && indexedDB.databases) {
      if (STORAGE_SUFFIX) { try { (await dbp)?.close(); } catch {} dbp = null; }
      for (const { name } of await indexedDB.databases()) if (PR_DB.test(name!)) { await deleteDB(name!); n++; }
    }
    return n;
  },
  /** Every save of this build as raw entries ('_undo' left out), for restoreAll(): the Undo after whole-save actions. */
  async dumpAll(): Promise<DumpEntry[]> {
    if (native) {
      let files: FileInfo[] = [];
      try { files = (await Filesystem.readdir({ path: DIR, directory: Directory.Data })).files; } catch { return []; }
      const out: DumpEntry[] = [];
      for (const f of files) {
        if (f.type === 'directory' || f.name.startsWith('_')) continue;
        const json = f.name.endsWith('.json');
        const r = await Filesystem.readFile({ path: `${DIR}/${f.name}`, directory: Directory.Data,
          ...(json ? { encoding: Encoding.UTF8 } : {}) });
        out.push([f.name, typeof r.data === 'string' ? r.data : toB64(new Uint8Array(await r.data.arrayBuffer())), json]);
      }
      return out;
    }
    if (useMem) return ([...mem.entries()] as DumpEntry[]).filter(([k]) => !k.startsWith('_'));
    const d = await db(), src = d.transaction('kv').objectStore('kv');
    const [keys, values] = await Promise.all([done(src.getAllKeys()), done(src.getAll())]);
    return keys.map((k, i) => [k, values[i]] as DumpEntry).filter(([k]) => !String(k).startsWith('_'));
  },
  /** Write back entries from dumpAll() (after clear()). */
  async restoreAll(entries: DumpEntry[]) {
    if (native) {
      for (const [name, data, json] of entries) {
        await Filesystem.writeFile({ path: `${DIR}/${name}`, data: data as string, directory: Directory.Data, recursive: true,
          ...(json ? { encoding: Encoding.UTF8 } : {}) });
      }
      return;
    }
    for (const [k, v] of entries) await idb('readwrite', (s) => s.put(v, k));
  },
  async getBytes(key: string): Promise<Uint8Array | null> {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `${DIR}/${key}.bin`, directory: Directory.Data });
        return typeof r.data === 'string' ? fromB64(r.data) : new Uint8Array(await r.data.arrayBuffer());
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v ? new Uint8Array(v as ArrayBuffer) : null;
  },
  async putBytes(key: string, u8: Uint8Array) {
    if (native) {
      await Filesystem.writeFile({ path: `${DIR}/${key}.bin`, data: toB64(u8), directory: Directory.Data, recursive: true });
      return;
    }
    const copy = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    await idb('readwrite', (s) => s.put(copy, key));
  },
  /** Stored JSON as it was written (null when missing): callers check its shape. */
  async getJSON(key: string): Promise<unknown> {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `${DIR}/${key}.json`, directory: Directory.Data, encoding: Encoding.UTF8 });
        return JSON.parse(r.data as string);
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v === undefined ? null : v;
  },
  async putJSON(key: string, obj: unknown) {
    if (native) {
      await Filesystem.writeFile({ path: `${DIR}/${key}.json`, data: JSON.stringify(obj), directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
      return;
    }
    await idb('readwrite', (s) => s.put(obj, key));
  },
  async del(key: string) {

    if (native) {
      for (const ext of ['bin', 'json']) { try { await Filesystem.deleteFile({ path: `${DIR}/${key}.${ext}`, directory: Directory.Data }); } catch {} }
      return;
    }
    await idb('readwrite', (s) => s.delete(key));
  },
};
