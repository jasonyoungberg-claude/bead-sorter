// Look-alike colors: which palette colors get a symbol, optionally as seen with a color vision deficiency.

/** Symbol settings: how close two colors must be to count as look-alikes ("redmean" RGB distance; 0 = no symbols). */
export const SIMILARITY = { off: 0, close: 35, similar: 70 };
export const DEFAULT_SIMILARITY = 'close';
/** Color vision for judging similarity. */
export const VISIONS = ['typical', 'protan', 'deutan', 'tritan', 'mono'];
export const NO_SYMBOL = 255;
export const SYMBOLS = 17;

// Machado, Oliveira & Fernandes (2009) dichromacy simulation, severity 1, in linear RGB.
const CVD = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const toLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toSrgb = (v) => { v = Math.min(1, Math.max(0, v)); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); };

/** An sRGB color (0..255) as someone with the given color vision sees it. */
export function simulate(r, g, b, vision) {
  if (vision === 'mono') { const y = toSrgb(0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b)); return [y, y, y]; }
  const m = CVD[vision];
  if (!m) return [r, g, b];
  const R = toLin(r), G = toLin(g), B = toLin(b);
  return [toSrgb(m[0] * R + m[1] * G + m[2] * B), toSrgb(m[3] * R + m[4] * G + m[5] * B), toSrgb(m[6] * R + m[7] * G + m[8] * B)];
}

/** Weighted RGB distance; unlike OKLab it keeps near-blacks together, which look alike on screens. */
export function redmean(a, b) {
  const rm = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

/**
 * A symbol (0..SYMBOLS-1) for each palette color that has a look-alike within `similar`, NO_SYMBOL for the rest.
 * Look-alikes always get different symbols (greedy coloring of the "too similar" graph, most crowded first).
 * Returns a Uint8Array indexed by 1-based color.
 */
export function assignSymbols(palette, similar = SIMILARITY[DEFAULT_SIMILARITY], vision = 'typical') {
  const n = palette.length / 3, out = new Uint8Array(n + 1).fill(NO_SYMBOL);
  if (!(similar > 0) || n > 4096) return out;
  const seen = [];
  for (let i = 0; i < n; i++) seen.push(simulate(palette[i * 3], palette[i * 3 + 1], palette[i * 3 + 2], vision));
  const nb = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (redmean(seen[i], seen[j]) < similar) { nb[i].push(j); nb[j].push(i); }
  const order = [...Array(n).keys()].filter((i) => nb[i].length).sort((a, b) => nb[b].length - nb[a].length || a - b);
  for (const i of order) {
    const used = new Set(nb[i].map((j) => out[j + 1]));
    let k = 0;
    while (k < SYMBOLS - 1 && used.has(k)) k++;
    out[i + 1] = k;
  }
  return out;
}
