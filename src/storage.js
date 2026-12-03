// Persistence: IndexedDB on the web (persistent storage requested), app-private files on Android.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

const native = Capacitor.isNativePlatform();

// ---------- binary pack ----------
const TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array };
export function pack(json, arrays = {}) {
  const meta = { json, arrays: [] };
  let off = 0;
  for (const [k, a] of Object.entries(arrays)) {
    if (!a) continue;
    const type = Object.keys(TYPES).find((t) => a instanceof TYPES[t]);
    meta.arrays.push({ k, type, off, len: a.length });
    off += Math.ceil(a.byteLength / 4) * 4;
  }
  const head = new TextEncoder().encode(JSON.stringify(meta));
  const headLen = Math.ceil(head.length / 4) * 4;
  const out = new Uint8Array(4 + headLen + off);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  for (const m of meta.arrays) {
    const a = arrays[m.k];
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 4 + headLen + m.off);
  }
  return out;
}
export function unpack(bytes) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const len = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  const base = 4 + Math.ceil(len / 4) * 4;
  const arrays = {};
  for (const m of meta.arrays) arrays[m.k] = new TYPES[m.type](buf, base + m.off, m.len);
  return { json: meta.json, arrays };
}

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
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('no idb'));
    const r = indexedDB.open('bead-sorter', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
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

export const store = {
  async init() {
    if (!native && navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch {} }
  },
  async getBytes(key) {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `beads/${key}.bin`, directory: Directory.Data });
        return typeof r.data === 'string' ? fromB64(r.data) : new Uint8Array(await r.data.arrayBuffer());
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v ? new Uint8Array(v) : null;
  },
  async putBytes(key, u8) {
    if (native) {
      await Filesystem.writeFile({ path: `beads/${key}.bin`, data: toB64(u8), directory: Directory.Data, recursive: true });
      return;
    }
    const copy = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    await idb('readwrite', (s) => s.put(copy, key));
  },
  async getJSON(key) {
    if (native) {
      try {
        const r = await Filesystem.readFile({ path: `beads/${key}.json`, directory: Directory.Data, encoding: Encoding.UTF8 });
        return JSON.parse(r.data);
      } catch { return null; }
    }
    const v = await idb('readonly', (s) => s.get(key));
    return v === undefined ? null : v;
  },
  async putJSON(key, obj) {
    if (native) {
      await Filesystem.writeFile({ path: `beads/${key}.json`, data: JSON.stringify(obj), directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
      return;
    }
    await idb('readwrite', (s) => s.put(obj, key));
  },
  async del(key) {
    if (native) {
      for (const ext of ['bin', 'json']) { try { await Filesystem.deleteFile({ path: `beads/${key}.${ext}`, directory: Directory.Data }); } catch {} }
      return;
    }
    await idb('readwrite', (s) => s.delete(key));
  },
};
