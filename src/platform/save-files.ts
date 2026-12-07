// Save files on the device: gzip and base64 for exported saves, and writing a file out (a download on the web,
// Documents/Bead Sorter/ in the Android app). The save format itself is core/save-file.js.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { gzipSync, gunzipSync } from 'fflate';

export const compress = (u8: Uint8Array) => gzipSync(u8, { level: 6 });
/** Gunzip if it's gzip data, otherwise return it as it is. */
export const decompress = (u8: Uint8Array) => (u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b ? gunzipSync(u8) : u8);

export function toBase64(u8: Uint8Array) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}
/** Base64 text to bytes; spaces and line breaks (from pasting) are ignored. Throws on anything else. */
export function fromBase64(text: unknown) {
  const s = atob(String(text).replace(/\s+/g, ''));
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

/** Save bytes as a file the player can find: a browser download, or Documents/Bead Sorter/<name> in the app.
 * Resolves to a description of where it went. */
export async function writeFile(name: string, u8: Uint8Array) {

  if (Capacitor.isNativePlatform()) {
    const path = `Bead Sorter/${name}`;
    await Filesystem.writeFile({ path, data: toBase64(u8), directory: Directory.Documents, recursive: true });
    return `Documents/${path}`;
  }
  const url = URL.createObjectURL(new Blob([u8 as Uint8Array<ArrayBuffer>], {
 type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'Downloads';
}
