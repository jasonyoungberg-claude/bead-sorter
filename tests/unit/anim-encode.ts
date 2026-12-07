// Tiny GIF and APNG writers for tests (unit and e2e): build animated pictures frame by frame.
import { zlibSync } from 'fflate';

type RGB = number[];
type Dispose = 'none' | 'bg' | 'prev';
/** A GIF frame: palette indices `idx` for its rectangle (the whole picture by default), optionally its own palette. */
export interface GifFrame {
  x?: number; y?: number; w?: number; h?: number; idx: number[]; trans?: number; dispose?: Dispose; interlace?: boolean;
  pal?: RGB[];
}
/** An APNG frame: ABGR pixels for its rectangle. */
export interface PngFrame { x?: number; y?: number; w?: number; h?: number; px: Uint32Array; dispose?: Dispose; blend?: 'over' | 'source' }

export function lzwEncode(idx: ArrayLike<number>, minCode: number) {
  const clear = 1 << minCode, eoi = clear + 1, out: number[] = [], dict = new Map<number, number>();
  let size = minCode + 1, next = eoi + 1, acc = 0, bits = 0;
  const emit = (c: number) => { acc |= c << bits; bits += size; while (bits >= 8) { out.push(acc & 255); acc >>>= 8; bits -= 8; } };
  emit(clear);
  let w = idx[0]!;
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i]!, key = w * 4096 + k;
    if (dict.has(key)) { w = dict.get(key)!; continue; }
    emit(w);
    if (next < 4096) { dict.set(key, next++); if (next > 1 << size && size < 12) size++; }
    else { emit(clear); dict.clear(); size = minCode + 1; next = eoi + 1; }
    w = k;
  }
  emit(w); emit(eoi);
  if (bits > 0) out.push(acc & 255);
  return out;
}

const le16 = (v: number) => [v & 255, v >> 8];
export function subBlocks(data: number[]) {
  const out: number[] = [];
  for (let i = 0; i < data.length; i += 255) { const d = data.slice(i, i + 255); out.push(d.length, ...d); }
  out.push(0);
  return out;
}

/** GIF89a from a global palette ([[r,g,b]…]) and frames {x, y, w, h, idx, trans, dispose, interlace, pal}. */
export function gif(w: number, h: number, pal: RGB[], frames: GifFrame[]) {
  const bits = Math.max(1, Math.ceil(Math.log2(pal.length)));
  const table = (p: RGB[], n: number) => { const o: number[] = []; for (let i = 0; i < 1 << n; i++) o.push(...(p[i] || [0, 0, 0])); return o; };
  const out = [...'GIF89a'].map((c) => c.charCodeAt(0));
  out.push(...le16(w), ...le16(h), 0x80 | (bits - 1), 0, 0, ...table(pal, bits));
  out.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0); // loop forever
  for (const f of frames) {
    const disp = { none: 1, bg: 2, prev: 3 }[f.dispose || 'none'], trans = f.trans ?? -1;
    out.push(0x21, 0xf9, 4, (disp << 2) | (trans >= 0 ? 1 : 0), 10, 0, Math.max(0, trans), 0);
    const fx = f.x || 0, fy = f.y || 0, fw = f.w || w, fh = f.h || h;
    const lbits = f.pal ? Math.max(1, Math.ceil(Math.log2(f.pal.length))) : 0;
    out.push(0x2c, ...le16(fx), ...le16(fy), ...le16(fw), ...le16(fh),
      (f.pal ? 0x80 | (lbits - 1) : 0) | (f.interlace ? 0x40 : 0));
    if (f.pal) out.push(...table(f.pal, lbits));
    let idx = f.idx;
    if (f.interlace) {
      idx = [];
      for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]] as const) for (let y = s; y < fh; y += d) idx.push(...f.idx.slice(y * fw, y * fw + fw));
    }
    const minCode = Math.max(2, f.pal ? lbits : bits);
    out.push(minCode, ...subBlocks(lzwEncode(idx, minCode)));
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function chunk(type: string, data: ArrayLike<number> & Iterable<number>) {
  const td = [...type].map((c) => c.charCodeAt(0)).concat([...data]);
  let c = 0xffffffff;
  for (const v of td) c = CRC[(c ^ v) & 255]! ^ (c >>> 8);
  c = (c ^ 0xffffffff) >>> 0;
  const be = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  return [...be(data.length), ...td, ...be(c)];
}
const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

/** Filter RGBA rows with every PNG filter type in turn (row y uses type y % 5), then deflate. */
function filtered(rgba: Uint8Array, w: number, h: number, bpp = 4) {
  const stride = w * bpp, out: number[] = [];
  for (let y = 0; y < h; y++) {
    const ft = y % 5;
    out.push(ft);
    for (let i = 0; i < stride; i++) {
      const x = rgba[y * stride + i]!, a = i >= bpp ? rgba[y * stride + i - bpp]! : 0, b = y ? rgba[(y - 1) * stride + i]! : 0;
      const c = i >= bpp && y ? rgba[(y - 1) * stride + i - bpp]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][ft]!;
      out.push((x - pred) & 255);
    }
  }
  return zlibSync(new Uint8Array(out));
}

/** APNG (RGBA 8-bit) from frames {x, y, w, h, px: Uint32Array ABGR, dispose, blend}; `still` puts frame 0 in IDAT. */
export function apng(w: number, h: number, frames: PngFrame[], { still = true, hidden = null }: { still?: boolean; hidden?: Uint32Array | null } = {}) {
  const out = [137, 80, 78, 71, 13, 10, 26, 10];
  out.push(...chunk('IHDR', [...be32(w), ...be32(h), 8, 6, 0, 0, 0]));
  out.push(...chunk('acTL', [...be32(frames.length), ...be32(0)]));
  if (hidden) out.push(...chunk('IDAT', filtered(new Uint8Array(hidden.buffer), w, h)));
  let seq = 0;
  frames.forEach((f, i) => {
    const fw = f.w || w, fh = f.h || h, disp = { none: 0, bg: 1, prev: 2 }[f.dispose || 'none'];
    out.push(...chunk('fcTL', [...be32(seq++), ...be32(fw), ...be32(fh), ...be32(f.x || 0), ...be32(f.y || 0), 0, 1, 0, 10,
      disp, f.blend === 'over' ? 1 : 0]));
    const z = filtered(new Uint8Array(f.px.buffer.slice(0) as ArrayBuffer), fw, fh);
    if (i === 0 && still && !hidden) out.push(...chunk('IDAT', z));
    else out.push(...chunk('fdAT', [...be32(seq++), ...z]));
  });
  out.push(...chunk('IEND', []));
  return new Uint8Array(out);
}
