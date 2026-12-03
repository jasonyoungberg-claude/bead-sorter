// Persistence: IndexedDB on the web (persistent storage requested), app-private files on Android.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { STORAGE_SUFFIX } from './build-info.js';

const native = Capacitor.isNativePlatform();
// PR builds keep their saves apart from the real game, also when the Android app runs one (platform/builds.js).
// On first launch they start from a one-way copy of the real saves; store.resetCopy() deletes theirs to copy again.
const MAIN_DIR = 'beads', MAIN_DB = 'bead-sorter';
const DIR = MAIN_DIR + STORAGE_SUFFIX;
const PENDING = '_copy-pending'; // marker for a copy that has not finished; the next launch redoes it

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

// ---------- IndexedDB ----------
let dbp = null;
function openDB(name, create) {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('no idb'));
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = (e) => {
      if (!create) { r.transaction.abort(); return; } // don't create the main database just to read it
      const kv = r.result.createObjectStore('kv');
      if (STORAGE_SUFFIX && e.oldVersion === 0) kv.put(true, PENDING); // new PR database: copy the real saves
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const done = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function copyMainDB(d) {
  let main = null;
  try { main = await openDB(MAIN_DB, false); } catch { /* no real saves on this site yet */ }
  const src = main && main.transaction('kv').objectStore('kv');
  const [keys, values] = src ? await Promise.all([done(src.getAllKeys()), done(src.getAll())]) : [[], []];
  if (main) main.close();
  const tx = d.transaction('kv', 'readwrite'), kv = tx.objectStore('kv');
  keys.forEach((k, i) => kv.put(values[i], k));
  kv.delete(PENDING);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
}
// Web: a new PR database starts as a copy of the main site's (same origin), marked PENDING until the copy commits.
function db() {
  if (!dbp) dbp = openDB(MAIN_DB + STORAGE_SUFFIX, true).then(async (d) => {
    try {
      if (STORAGE_SUFFIX && await done(d.transaction('kv').objectStore('kv').get(PENDING))) await copyMainDB(d);
    } catch { /* PENDING stays: the next launch tries again */ }
    return d;
  });
  return dbp;
}
const mem = new Map(); // fallback when IndexedDB is unavailable (e.g. sandboxed previews)
let useMem = false;
async function idb(mode, fn) {
  let d;
  if (!useMem) { try { d = await db(); } catch { useMem = true; } }
  if (useMem) {
    const fake = { get: (k) => ({ result: mem.get(k) }), put: (v, k) => { mem.set(k, v); return {}; }, delete: (k) => { mem.delete(k); return {}; } };
    const r = fn(fake); return r && r.result;
  }
  return new Promise((res, rej) => {
    const tx = d.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

// Android: copy beads/ into this PR build's folder the first time it runs (or after an interrupted copy).
async function copyMainFiles() {
  const fs = { directory: Directory.Data };
  let exists = true, pending = false;
  try { await Filesystem.stat({ path: DIR, ...fs }); } catch { exists = false; }
  if (exists) { try { await Filesystem.stat({ path: `${DIR}/${PENDING}`, ...fs }); pending = true; } catch {} }
  if (exists && !pending) return;
  await Filesystem.writeFile({ path: `${DIR}/${PENDING}`, data: '', ...fs, encoding: Encoding.UTF8, recursive: true });
  let files = [];
  try { files = (await Filesystem.readdir({ path: MAIN_DIR, ...fs })).files; } catch { /* no real saves yet */ }
  for (const f of files) {
    if (f.type === 'directory') continue;
    await Filesystem.deleteFile({ path: `${DIR}/${f.name}`, ...fs }).catch(() => {});
    await Filesystem.copy({ from: `${MAIN_DIR}/${f.name}`, to: `${DIR}/${f.name}`, directory: Directory.Data, toDirectory: Directory.Data });
  }
  await Filesystem.deleteFile({ path: `${DIR}/${PENDING}`, ...fs });
}

export const store = {
  async init() {
    if (!native && navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch {} }
    if (native && STORAGE_SUFFIX) { try { await copyMainFiles(); } catch { /* start with an empty library instead */ } }
  },
  /** PR builds only: delete this build's saves, so the next launch copies the real saves again. Then reload. */
  async resetCopy() {
    if (!STORAGE_SUFFIX) return;
    if (native) await Filesystem.rmdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {});
    else if (typeof indexedDB !== 'undefined') {
      try { (await dbp)?.close(); } catch {}
      await new Promise((res) => { const r = indexedDB.deleteDatabase(MAIN_DB + STORAGE_SUFFIX); r.onsuccess = r.onerror = r.onblocked = res; });
    }
  },
  async getBytes(key) {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `${DIR}/${key}.bin`, directory: Directory.Data });
        return typeof r.data === 'string' ? fromB64(r.data) : new Uint8Array(await r.data.arrayBuffer());
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v ? new Uint8Array(v) : null;
  },
  async putBytes(key, u8) {
    if (native) {
      await Filesystem.writeFile({ path: `${DIR}/${key}.bin`, data: toB64(u8), directory: Directory.Data, recursive: true });
      return;
    }
    const copy = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    await idb('readwrite', (s) => s.put(copy, key));
  },
  async getJSON(key) {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `${DIR}/${key}.json`, directory: Directory.Data, encoding: Encoding.UTF8 });
        return JSON.parse(r.data);
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v === undefined ? null : v;
  },
  async putJSON(key, obj) {
    if (native) {
      await Filesystem.writeFile({ path: `${DIR}/${key}.json`, data: JSON.stringify(obj), directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
      return;
    }
    await idb('readwrite', (s) => s.put(obj, key));
  },
  async del(key) {
    if (native) {
      for (const ext of ['bin', 'json']) { try { await Filesystem.deleteFile({ path: `${DIR}/${key}.${ext}`, directory: Directory.Data }); } catch {} }
      return;
    }
    await idb('readwrite', (s) => s.delete(key));
  },
};
