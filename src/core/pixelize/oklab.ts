// OKLab (Ottosson 2020) for the pixelize pipeline: sRGB bytes ⇄ linear RGB ⇄ OKLab, written into typed arrays.
// Colors are averaged in linear RGB and compared in OKLab (Euclidean), as the import research doc recommends.

/** sRGB byte → linear RGB (0..1). */
export const LIN = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/** Linear RGB (0..1) → sRGB byte, rounded and clamped. */
export function toByte(v: number) {
  if (!(v > 0)) return 0;
  if (v >= 1) return 255;
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** Linear RGB → OKLab, written at out[o..o+2]. */
export function linToLab(r: number, g: number, b: number, out: Float32Array | Float64Array | number[], o = 0) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/** OKLab → linear RGB (unclamped), written at out[o..o+2]. */
export function labToLin(L: number, a: number, b: number, out: Float32Array | Float64Array | number[], o = 0) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out[o] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[o + 1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[o + 2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
}

/** sRGB bytes → OKLab, written at out[o..o+2]. */
export function rgbToLab(r: number, g: number, b: number, out: Float32Array | Float64Array | number[], o = 0) {
  linToLab(LIN[r], LIN[g], LIN[b], out, o);
}

const tmp = new Float64Array(3);
/** OKLab → sRGB bytes, written at out[o..o+2] (clamped to the sRGB gamut per channel). */
export function labToRgb(L: number, a: number, b: number, out: Uint8Array | number[], o = 0) {
  labToLin(L, a, b, tmp);
  out[o] = toByte(tmp[0]); out[o + 1] = toByte(tmp[1]); out[o + 2] = toByte(tmp[2]);
}

/** Squared OKLab distance between color i of `p` and color j of `q` (both packed L, a, b). */
export function dist2(p: ArrayLike<number>, i: number, q: ArrayLike<number>, j: number) {
  const dL = p[i * 3] - q[j * 3], da = p[i * 3 + 1] - q[j * 3 + 1], db = p[i * 3 + 2] - q[j * 3 + 2];
  return dL * dL + da * da + db * db;
}
