// Animated pictures: GIF and APNG frames, decoded and composited exactly (no smoothing, no color management), so
// the import editor can let the player pick which frame becomes the board. Pure: bytes in, ABGR pixels out.
import { unzlibSync } from 'fflate';

type Dispose = 'none' | 'bg' | 'prev';
interface Frame { x: number; y: number; w: number; h: number; dispose: Dispose }
interface GifFrame extends Frame {
  interlace: boolean; pal: Uint8Array | null; minCode: number; start: number; end: number; trans: number;
}
interface ApngFrame extends Frame { blend: 'over' | 'source'; parts: Uint8Array[] }
interface Parsed<F extends Frame> {
  type: 'gif' | 'apng'; w: number; h: number; frames: F[];
  draw(f: F, canvas: Uint32Array): void; // a method, so a parser of one frame type passes as a Parsed<Frame>
}
/** PNG header fields the decoder needs. */
export interface PngHeader { w: number; h: number; depth: number; color: number; interlace: number }
/** An open animation: frame(i) returns frame i composited, as w×h ABGR pixels. */
export interface Animation {
  type: 'gif' | 'apng'; w: number; h: number; count: number;
  copy(): Animation;
  frame(i: number): Uint32Array;
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * Open an animated GIF or APNG. Returns null for anything else, including stills and single-frame animations.
 * Otherwise {type: 'gif'|'apng', w, h, count, frame(i), copy()}: frame(i) composites frames 0…i onto the canvas
 * the way browsers play them and returns a new Uint32Array of w×h ABGR pixels. Stepping forward is incremental; stepping
 * back replays from the first frame. frame() throws if that frame's data is damaged.
 */
export function openAnimation(bytes: Uint8Array | ArrayBuffer): Animation | null {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const p = b.length >= 6 && b[0] === 71 && b[1] === 73 && b[2] === 70 ? parseGif(b)
    : b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v) ? parseApng(b) : null;
  if (!p || p.frames.length < 2) return null;
  return player<Frame>(p);

}

/** Wraps parsed frames with an incremental compositor. */
function player<F extends Frame>(parsed: Parsed<F>): Animation {
  const { type, w, h, frames, draw } = parsed;
  let canvas: Uint32Array, saved: Uint32Array | null, pending: { f: F; dispose: Dispose } | null, next: number;
  const reset = () => { canvas = new Uint32Array(w * h); saved = null; pending = null; next = 0; };
  reset();
  const clearRect = (f: Frame) => {
    const x1 = Math.min(w, f.x + f.w), y1 = Math.min(h, f.y + f.h);
    for (let y = f.y; y < y1; y++) canvas.fill(0, y * w + f.x, y * w + Math.max(f.x, x1));
  };
  return {
    type, w, h, count: frames.length,
    /** A second player over the same frames, with its own canvas (e.g. for thumbnails while another frame shows). */
    copy: () => player(parsed),
    frame(i) {
      i = Math.max(0, Math.min(frames.length - 1, i | 0));
      if (i < next - 1) reset();
      while (next <= i) {
        // Dispose of the previous frame, then draw this one
        if (pending) {
          if (pending.dispose === 'bg') clearRect(pending.f);
          else if (pending.dispose === 'prev' && saved) canvas.set(saved);
        }
        const f = frames[next];
        saved = f.dispose === 'prev' ? canvas.slice() : null;
        draw(f, canvas);
        pending = { f, dispose: f.dispose };
        next++;
      }
      return canvas.slice();
    },
  };
}

// ---- GIF ----

const GIF_DISPOSE: Dispose[] = ['none', 'none', 'bg', 'prev'];

function parseGif(b: Uint8Array): Parsed<GifFrame> | null {
  if (b[3] !== 56 || (b[4] !== 55 && b[4] !== 57) || b[5] !== 97) return null; // "89a" / "87a"
  const w = u16(b, 6), h = u16(b, 8), flags = b[10];
  if (!w || !h) return null;
  let o = 13, gct = null;
  if (flags & 0x80) { const n = 3 << ((flags & 7) + 1); gct = b.subarray(o, o + n); o += n; }
  const frames: GifFrame[] = [];
  let gce: { dispose: Dispose; trans: number } | null = null;
  const skipBlocks = () => { while (o < b.length && b[o]) o += b[o] + 1; o++; };
  while (o < b.length) {
    const t = b[o++];
    if (t === 0x3b) break; // trailer
    if (t === 0x21) { // extension
      const label = b[o++];
      if (label === 0xf9 && b[o] >= 4) {
        const pk = b[o + 1];
        gce = { dispose: GIF_DISPOSE[(pk >> 2) & 7] || 'none', trans: pk & 1 ? b[o + 4] : -1 };
      }
      skipBlocks();
    } else if (t === 0x2c) { // image
      if (o + 9 > b.length) break;
      const x = u16(b, o), y = u16(b, o + 2), fw = u16(b, o + 4), fh = u16(b, o + 6), pk = b[o + 8];
      o += 9;
      let pal = gct;
      if (pk & 0x80) { const n = 3 << ((pk & 7) + 1); pal = b.subarray(o, o + n); o += n; }
      const minCode = b[o++], start = o;
      skipBlocks();
      if (o > b.length) break; // cut off mid-frame: keep the frames before it
      frames.push({ x, y, w: fw, h: fh, interlace: !!(pk & 0x40), pal, minCode, start, end: o,
        trans: gce ? gce.trans : -1, dispose: gce ? gce.dispose : 'none' });
      gce = null;
    } else break; // unknown block: stop at what was read
  }
  return { type: 'gif', w, h, frames, draw: (f, canvas) => drawGif(b, f, canvas, w, h) };
}

/** LZW-decode a frame's sub-blocks (b[start…end)) into n palette indices. */
export function lzwDecode(b: Uint8Array, start: number, end: number, minCode: number, n: number) {
  const data: Uint8Array[] = [];
  for (let o = start; o < end && b[o]; o += b[o] + 1) data.push(b.subarray(o + 1, o + 1 + b[o]));
  let len = 0;
  for (const d of data) len += d.length;
  const src = new Uint8Array(len);
  len = 0;
  for (const d of data) { src.set(d, len); len += d.length; }
  if (minCode < 1 || minCode > 11) throw new Error('Bad GIF frame');
  const out = new Uint8Array(n), clear = 1 << minCode, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; }
  let size = minCode + 1, mask = (1 << size) - 1, avail = eoi + 1, prev = -1;
  let bits = 0, acc = 0, pos = 0, op = 0;
  while (op < n) {
    while (bits < size && pos < src.length) { acc |= src[pos++] << bits; bits += 8; }
    if (bits < size) break; // data ran out: the rest stays index 0
    const code = acc & mask;
    acc >>>= size; bits -= size;
    if (code === clear) { size = minCode + 1; mask = (1 << size) - 1; avail = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    let c = code, sp = 0;
    if (prev < 0) {
      if (code >= clear) break;
      out[op++] = code; prev = code; continue;
    }
    if (code > avail || (code === avail && avail >= 4096)) break; // corrupt
    if (code === avail) { stack[sp++] = first[prev]; c = prev; }
    while (c >= clear) { stack[sp++] = suffix[c]; c = prefix[c]; }
    stack[sp++] = c;
    while (sp && op < n) out[op++] = stack[--sp];
    if (avail < 4096) {
      prefix[avail] = prev; suffix[avail] = c; first[avail] = first[prev]; avail++;
      if (avail === mask + 1 && size < 12) { size++; mask = (1 << size) - 1; }
    }
    prev = code;
  }
  return out;
}

function drawGif(b: Uint8Array, f: GifFrame, canvas: Uint32Array, w: number, h: number) {
  const idx = lzwDecode(b, f.start, f.end, f.minCode, f.w * f.h), pal = f.pal;
  if (!pal) return;
  const ncol = pal.length / 3;
  // Interlaced frames store rows in four passes: every 8th from 0, every 8th from 4, every 4th from 2, every 2nd from 1
  const rows = new Int32Array(f.h);
  if (f.interlace) {
    let r = 0;
    for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < f.h; y += d) rows[r++] = y;
  } else for (let y = 0; y < f.h; y++) rows[y] = y;
  for (let r = 0; r < f.h; r++) {
    const cy = f.y + rows[r];
    if (cy >= h) continue;
    for (let x = 0; x < f.w; x++) {
      const cx = f.x + x, k = idx[r * f.w + x];
      if (cx >= w || k === f.trans || k >= ncol) continue;
      canvas[cy * w + cx] = (0xff000000 | (pal[k * 3 + 2] << 16) | (pal[k * 3 + 1] << 8) | pal[k * 3]) >>> 0;
    }
  }
}

// ---- APNG ----

const APNG_DISPOSE: Dispose[] = ['none', 'bg', 'prev'];

function parseApng(b: Uint8Array): Parsed<ApngFrame> | null {
  let o = 8, hdr: PngHeader | null = null, plte: Uint8Array | null = null, trns: Uint8Array | null = null, actl = false;
  let cur: ApngFrame | null = null, sawIdat = false, idatFrame: ApngFrame | null = null;
  const frames: ApngFrame[] = [];
  while (o + 8 <= b.length) {
    const len = u32be(b, o), type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), d = o + 8;
    if (d + len > b.length) break;
    if (type === 'IHDR') hdr = { w: u32be(b, d), h: u32be(b, d + 4), depth: b[d + 8], color: b[d + 9], interlace: b[d + 12] };
    else if (type === 'PLTE') plte = b.subarray(d, d + len);
    else if (type === 'tRNS') trns = b.subarray(d, d + len);
    else if (type === 'acTL') actl = true;
    else if (type === 'fcTL' && len >= 26) {
      cur = { w: u32be(b, d + 4), h: u32be(b, d + 8), x: u32be(b, d + 12), y: u32be(b, d + 16),
        dispose: APNG_DISPOSE[b[d + 24]] || 'none', blend: b[d + 25] === 1 ? 'over' : 'source', parts: [] };
      frames.push(cur);
      if (!sawIdat && frames.length === 1) idatFrame = cur; // an fcTL before IDAT makes the still image frame 0
    } else if (type === 'IDAT') { sawIdat = true; if (idatFrame) idatFrame.parts.push(b.subarray(d, d + len)); }
    else if (type === 'fdAT') { if (cur && len > 4) cur.parts.push(b.subarray(d + 4, d + len)); }
    else if (type === 'IEND') break;
    o = d + len + 4;
  }
  if (!actl || !hdr || !hdr.w || !hdr.h) return null;
  const list = frames.filter((f) => f.parts.length && f.w && f.h);
  // The first frame can't restore a previous one; it clears instead (APNG spec)
  if (list.length && list[0].dispose === 'prev') list[0].dispose = 'bg';
  const { w, h } = hdr;
  return { type: 'apng', w, h, frames: list, draw: (f, canvas) => drawApng(f, canvas, w, h, hdr!, plte, trns) };
}

function drawApng(f: ApngFrame, canvas: Uint32Array, w: number, h: number, hdr: PngHeader, plte: Uint8Array | null,
  trns: Uint8Array | null) {
  let len = 0;
  for (const p of f.parts) len += p.length;
  const z = new Uint8Array(len);
  len = 0;
  for (const p of f.parts) { z.set(p, len); len += p.length; }
  const px = decodePngPixels(unzlibSync(z), f.w, f.h, hdr, plte, trns);
  const x1 = Math.min(w, f.x + f.w), y1 = Math.min(h, f.y + f.h);
  for (let y = f.y; y < y1; y++) for (let x = f.x; x < x1; x++) {
    const s = px[(y - f.y) * f.w + (x - f.x)], i = y * w + x;
    if (f.blend === 'source') { canvas[i] = s; continue; }
    const sa = s >>> 24;
    if (sa === 255) canvas[i] = s;
    else if (sa) canvas[i] = over(s, canvas[i]);
  }
}

/** Source-over of two ABGR pixels (straight alpha), rounded to 8 bits. */
function over(s: number, d: number) {
  const sa = (s >>> 24) / 255, da = (d >>> 24) / 255, a = sa + da * (1 - sa);
  if (a <= 0) return 0;
  let out = Math.round(a * 255) << 24;
  for (let sh = 0; sh < 24; sh += 8) {
    const c = (((s >>> sh) & 255) * sa + ((d >>> sh) & 255) * da * (1 - sa)) / a;
    out |= Math.min(255, Math.round(c)) << sh;
  }
  return out >>> 0;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/** Unfilter inflated PNG image data (any color type and bit depth, Adam7 too) into w×h ABGR pixels. */
export function decodePngPixels(raw: Uint8Array, w: number, h: number,
  { depth, color, interlace }: Pick<PngHeader, 'depth' | 'color' | 'interlace'>,
  plte: Uint8Array | null = null, trns: Uint8Array | null = null) {
  const ch = CHANNELS[color];
  if (!ch || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('Unsupported PNG format');
  const out = new Uint32Array(w * h), bpp = Math.max(1, (ch * depth) >> 3), max = (1 << depth) - 1;
  const passes = interlace ? ADAM7 : [[0, 0, 1, 1]];
  // Transparent color key (gray or RGB), compared on raw sample values
  const key = trns && color === 0 && trns.length >= 2 ? [(trns[0] << 8) | trns[1]]
    : trns && color === 2 && trns.length >= 6 ? [(trns[0] << 8) | trns[1], (trns[2] << 8) | trns[3], (trns[4] << 8) | trns[5]] : null;
  let pos = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * ch * depth) / 8);
    let prev = new Uint8Array(stride), row = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      if (pos + 1 + stride > raw.length) throw new Error('PNG data too short');
      const ft = raw[pos++];
      for (let i = 0; i < stride; i++) {
        const x = raw[pos + i], a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        let v;
        if (ft === 0) v = x;
        else if (ft === 1) v = x + a;
        else if (ft === 2) v = x + b;
        else if (ft === 3) v = x + ((a + b) >> 1);
        else if (ft === 4) {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        } else throw new Error('Bad PNG filter');
        row[i] = v & 255;
      }
      pos += stride;
      const sample = (x: number, k: number) => {
        if (depth === 8) return row[x * ch + k];
        if (depth === 16) return (row[(x * ch + k) * 2] << 8) | row[(x * ch + k) * 2 + 1];
        const bit = (x * ch + k) * depth;
        return (row[bit >> 3] >> (8 - depth - (bit & 7))) & max;
      };
      const to8 = (v: number) =>
 (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / max));
      const oy = y0 + y * dy;
      for (let x = 0; x < pw; x++) {
        let r, g, bl, al = 255;
        if (color === 3) {
          const k = sample(x, 0);
          if (!plte || k * 3 + 2 >= plte.length) { r = g = bl = 0; al = 0; } else {
            r = plte[k * 3]; g = plte[k * 3 + 1]; bl = plte[k * 3 + 2];
            if (trns && k < trns.length) al = trns[k];
          }
        } else if (color === 0 || color === 4) {
          const v = sample(x, 0);
          r = g = bl = to8(v);
          if (color === 4) al = to8(sample(x, 1));
          else if (key && v === key[0]) al = 0;
        } else {
          const vr = sample(x, 0), vg = sample(x, 1), vb = sample(x, 2);
          r = to8(vr); g = to8(vg); bl = to8(vb);
          if (color === 6) al = to8(sample(x, 3));
          else if (key && vr === key[0] && vg === key[1] && vb === key[2]) al = 0;
        }
        out[oy * w + x0 + x * dx] = ((al << 24) | (bl << 16) | (g << 8) | r) >>> 0;
      }
      const t = prev; prev = row; row = t;
    }
  }
  return out;
}
