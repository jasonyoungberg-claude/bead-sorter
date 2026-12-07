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
/** The inverse of pack. The JSON and the arrays are as stored: callers check them (see core/save-file.ts). */
export function unpack(bytes: Uint8Array): { json: any; arrays: Record<string, PackedArray> } {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  const len = new DataView(buf).getUint32(0, true);
  const meta: { json: unknown; arrays: ArrayEntry[] } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  const base = 4 + Math.ceil(len / 4) * 4;
  const arrays: Record<string, PackedArray> = {};

  for (const m of meta.arrays) arrays[m.k] = new TYPES[m.type](buf, base + m.off, m.len);
  return { json: meta.json, arrays };
}
