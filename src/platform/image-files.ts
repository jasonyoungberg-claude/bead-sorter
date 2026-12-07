// Browser side of importing: expand files and zips into image blobs, decode blobs to raw RGBA (and animated frames).
// Turning those pixels into a level is core/import-pipeline.ts.
import { unzipSync } from 'fflate';
import { openAnimation } from '../core/animation.ts';
import type { Animation } from '../core/animation.ts';
import { ok, err } from '../core/result.ts';
import type { Result } from '../core/result.ts';

/** A picture from expandFiles(): its name and data (and the zip it came from), or why it couldn't be read. */
export type PictureFile = ReadablePicture | { name: string; error: string };
export type ReadablePicture = { name: string; blob: Blob; zip?: string };
export const isReadable = (p: PictureFile): p is ReadablePicture => 'blob' in p;
/** A decoded picture as ABGR pixels; anim holds an animation's frames (px is its first). */
export interface Picture { w: number; h: number; px: Uint32Array; anim: Animation | null }

const IMG_EXT = /\.(png|gif|bmp|webp|jpe?g|avif|ico)$/i;
const MIME: Record<string, string> = { png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', avif: 'image/avif', ico: 'image/x-icon' };

function baseName(p: string) { return (p.split('/').pop() || '').replace(/\.[^.]+$/, '') || 'Untitled'; }

/** Turn a FileList / array of Files (images or zips) into [{name, blob, zip?}]; `zip` names the zip it came from. */
export async function expandFiles(files: Iterable<File>): Promise<PictureFile[]> {
  const out: PictureFile[] = [];
  for (const f of files) {
    const name = f.name || 'Pasted image';
    if (/\.zip$/i.test(name) || /zip/.test(f.type || '')) {
      let entries;
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        entries = unzipSync(buf, { filter: (e) => IMG_EXT.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name) });
      } catch (e) {
        out.push({ name: baseName(name), error: 'Could not read zip file' });
        continue;
      }
      const paths = Object.keys(entries).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      for (const p of paths) {
        const ext = p.split('.').pop()!.toLowerCase();
        out.push({ name: baseName(p), blob: new Blob([entries[p]], { type: MIME[ext] || '' }), zip: baseName(name) });
      }
    } else if ((f.type || '').startsWith('image/') || IMG_EXT.test(name)) {
      out.push({ name: baseName(name), blob: f });
    }
  }
  return out;
}

async function loadViaImg(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Decode a blob to raw RGBA, or say why it can't be. */
export async function decodeBlob(blob: Blob): Promise<Result<{ w: number; h: number; data: Uint8ClampedArray }>> {
  let src: ImageBitmap | HTMLImageElement;
  try { src = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
  catch {
    try { src = await loadViaImg(blob); } catch { return err('Not a picture this device can read'); }
  }
  const w = src.width || (src as HTMLImageElement).naturalWidth;
  const h = src.height || (src as HTMLImageElement).naturalHeight;
  if (!w || !h) return err('Empty image');
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  if ((src as ImageBitmap).close) (src as ImageBitmap).close();
  return ok({ w, h, data });
}

/** An animated GIF or APNG's frames (see core/animation.ts), or null for a still picture or a file it can't read. */
export async function readAnimation(blob: Blob) {
  try {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const gif = head[0] === 71 && head[1] === 73 && head[2] === 70, png = head[0] === 137 && head[1] === 80;
    if (!gif && !png) return null;
    const anim = openAnimation(new Uint8Array(await blob.arrayBuffer()));
    if (anim) anim.frame(0); // fail here, not in the editor, if the first frame can't be decoded
    return anim;
  } catch (e) { console.warn('Animation:', e); return null; }
}

/** A picture as ABGR pixels {w, h, px, anim}: an animation's first frame (anim: its frames) or the still (anim null). */
export async function decodePicture(blob: Blob): Promise<Result<Picture>> {
  const anim = await readAnimation(blob);
  if (anim) return ok({ w: anim.w, h: anim.h, px: anim.frame(0), anim });
  const r = await decodeBlob(blob);
  if (!r.ok) return r;
  const { w, h, data } = r.value;
  return ok({ w, h, px: new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + w * h * 4)), anim: null });
}
