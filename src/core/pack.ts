// Binary container for saves: a JSON header plus 4-byte-aligned typed arrays in one Uint8Array.
// Format: u32 header length (LE) | JSON {json, arrays:[{k,type,off,len}]} padded to 4 | array bytes.
// Changing this format breaks existing saves; add fields to `json` instead.

const TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array };
type TypeName = keyof typeof TYPES;
export type PackedArray = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array;
interface ArrayEntry { k: string; type: TypeName; off: number; len: number }

export function pack(json: unknown, arrays: Record<string, PackedArray | null | undefined> = {}) {
  const meta: { json: unknown; arrays: ArrayEntry[] } = { json, arrays: [] };
  let off = 0;
  for (const [k, a] of Object.entries(arrays)) {
    if (!a) continue;
    const type = (Object.keys(TYPES) as TypeName[]).find((t) => a instanceof TYPES[t])!;
    meta.arrays.push({ k, type, off, len: a.length });
    off += Math.ceil(a.byteLength / 4) * 4;
  }
  const head = new TextEncoder().encode(JSON.stringify(meta));
  const headLen = Math.ceil(head.length / 4) * 4;
  const out = new Uint8Array(4 + headLen + off);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  for (const m of meta.arrays) {
    const a = arrays[m.k]!;
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 4 + headLen + m.off);
  }
  return out;
}
export interface Unpacked { json: unknown; arrays: Partial<Record<string, PackedArray>> }

/**
 * The inverse of pack. Throws on bytes that aren't a pack container. The JSON and the arrays are as stored: callers
 * parse them (core/parse.ts).
 */
export function unpack(bytes: Uint8Array): Unpacked {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  if (buf.byteLength < 4) throw new Error('Too short');
  const len = new DataView(buf).getUint32(0, true);
  if (len > buf.byteLength - 4) throw new Error('Header runs past the end');
  const meta: unknown = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  if (!isHeader(meta)) throw new Error('Not a pack header');
  const base = 4 + Math.ceil(len / 4) * 4;
  const arrays: Record<string, PackedArray> = {};
  // A typed array view throws RangeError if an entry runs past the end.
  for (const m of meta.arrays) arrays[m.k] = new TYPES[m.type](buf, base + m.off, m.len);
  return { json: meta.json, arrays };
}

const isEntry = (e: unknown): e is ArrayEntry => {
  if (e === null || typeof e !== 'object') return false;
  const { k, type, off, len } = e as Record<string, unknown>;
  return typeof k === 'string' && typeof type === 'string' && Object.hasOwn(TYPES, type) &&
    Number.isSafeInteger(off) && Number.isSafeInteger(len) && (off as number) >= 0 && (len as number) >= 0;
};
const isHeader = (h: unknown): h is { json: unknown; arrays: ArrayEntry[] } =>
  h !== null && typeof h === 'object' && 'arrays' in h && Array.isArray(h.arrays) && h.arrays.every(isEntry);
