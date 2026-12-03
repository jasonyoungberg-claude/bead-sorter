// Binary container for saves: a JSON header plus 4-byte-aligned typed arrays in one Uint8Array.
// Format: u32 header length (LE) | JSON {json, arrays:[{k,type,off,len}]} padded to 4 | array bytes.
// Changing this format breaks existing saves; add fields to `json` instead.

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
