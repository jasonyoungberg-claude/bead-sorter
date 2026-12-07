// Look-alike colors: which palette colors get a symbol, and which one, judged by memory distance (core/memory-distance.ts).
import { seen, closePairs, simulateLinear } from './memory-distance.ts';
import type { Vision } from './memory-distance.ts';
import type { Triple } from './types.ts';

/** A look-alike rule: colors closer than `mark` get symbols, and symbols stay apart within `share`. */
export interface SymbolRule { mark: number; share: number }
type Graph = Map<number, Map<number, number>>;
type PickClass = (v: number, taken: Set<number>, given: Map<number, number>) => number;

/**
 * Symbol settings. `mark`: colors closer than this (memory distance) must look different, so at most one of them
 * stays plain. `share`: colors closer than this never get the same symbol (they may both stay plain).
 */
export const SIMILARITY: { readonly off: 0; readonly close: SymbolRule; readonly similar: SymbolRule } =
  { off: 0, close: { mark: 1.5, share: 3 }, similar: { mark: 2.5, share: 4.5 } };
/** A symbol setting: a key of SIMILARITY. */
export type Similarity = keyof typeof SIMILARITY;
export const DEFAULT_SIMILARITY: Similarity = 'close';
export const isSimilarity = (x: unknown): x is Similarity => typeof x === 'string' && Object.hasOwn(SIMILARITY, x);
/** Color vision for judging similarity. */
export const VISIONS: readonly Vision[] = ['typical', 'protan', 'deutan', 'tritan', 'mono'];
export const isVision = (x: unknown): x is Vision => (VISIONS as readonly unknown[]).includes(x);
export const NO_SYMBOL = 255;
export const SYMBOLS = 17;
/** Symbol ids in the order they are handed out; render/bead-styles.ts draws them, most distinct first. */
export const SYMBOL_IDS = Array.from({ length: SYMBOLS }, (_, i) => i);

const toSrgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** An sRGB color (0..255) as someone with the given color vision sees it. */
export function simulate(r: number, g: number, b: number, vision: Vision): Triple {
  if (vision === 'typical' || !VISIONS.includes(vision)) return [r, g, b];
  const [R, G, B] = simulateLinear(r, g, b, vision);
  return [toSrgb(R), toSrgb(G), toSrgb(B)];
}

/** DSatur graph coloring: each node gets the smallest class none of its neighbors has, most constrained first. */
function dsatur(nodes: number[], adj: Graph, pick: PickClass) {

  const m = nodes.length, at = new Map(nodes.map((v, k) => [v, k])), cls = new Map<number, number>();
  const seenBy = nodes.map(() => new Set<number>());
  const sat = new Int32Array(m), deg = Int32Array.from(nodes, (v) => adj.get(v)!.size), done = new Uint8Array(m);
  for (let left = m; left > 0; left--) {
    let b = -1;
    for (let k = 0; k < m; k++) {
      if (done[k]) continue;
      if (b < 0 || sat[k]! > sat[b]! || (sat[k] === sat[b] && deg[k]! > deg[b]!)) b = k;
    }
    const c = pick(nodes[b]!, seenBy[b]!, cls);
    cls.set(nodes[b]!, c); done[b] = 1;
    for (const u of adj.get(nodes[b]!)!.keys()) {
      const k = at.get(u);
      if (k !== undefined && !done[k] && !seenBy[k]!.has(c)) { seenBy[k]!.add(c); sat[k]!++; }
    }
  }
  return cls;
}

/**
 * A symbol id for each palette color, NO_SYMBOL for colors that need none. Returns a Uint8Array indexed by 1-based color.
 * - Look-alikes (closer than rule.mark) always end up different: in each group of look-alikes the color with the
 *   most beads (`counts`, indexed by 1-based color; optional) stays plain, and the others get symbols.
 * - Colors with symbols never share one with a color closer than rule.share, so even fairly close colors don't
 *   look like a match. When there are more such neighbors than symbols, the farthest ones share.
 */
export function assignSymbols(palette: Uint8Array, rule: SymbolRule | 0 | null | undefined = SIMILARITY[DEFAULT_SIMILARITY],
  vision: Vision = 'typical', counts: ArrayLike<number> | null = null) {
  const n = palette.length / 3, out = new Uint8Array(n + 1).fill(NO_SYMBOL);
  if (!rule || !(rule.mark > 0) || n > 4096) return out;
  const cols = Array.from({ length: n }, (_, i) => seen(palette[i * 3]!, palette[i * 3 + 1]!, palette[i * 3 + 2]!, vision));
  const pairs = closePairs(cols, Math.max(rule.mark, rule.share));
  const weight = (i: number) => (counts ? counts[i + 1] || 0 : 1);

  // 1. Look-alike groups: color the "must differ" graph; the heaviest class of each group stays plain.
  const adj: Graph = new Map();
  const link = (g: Graph, i: number, j: number, M: number) => {
    if (!g.has(i)) g.set(i, new Map()); if (!g.has(j)) g.set(j, new Map()); g.get(i)!.set(j, M); g.get(j)!.set(i, M);
  };
  for (const e of pairs) if (e.M < rule.mark) link(adj, e.i, e.j, e.M);
  const nodes = [...adj.keys()].sort((a, b) => a - b);
  const cls = dsatur(nodes, adj, (_v, taken) => { let c = 0; while (taken.has(c)) c++; return c; });
  const plain = new Set<number>(), done = new Set<number>();
  for (const s of nodes) {
    if (done.has(s)) continue;
    const group = [s], w = new Map<number, number>();
    done.add(s);
    for (let k = 0; k < group.length; k++) {
      for (const u of adj.get(group[k]!)!.keys()) if (!done.has(u)) { done.add(u); group.push(u); }
    }
    for (const v of group) w.set(cls.get(v)!, (w.get(cls.get(v)!) || 0) + weight(v));
    let best = -1;
    for (const [c, x] of w) if (best < 0 || x > w.get(best)! || (x === w.get(best) && c < best)) best = c;
    for (const v of group) if (cls.get(v) === best) plain.add(v);
  }

  // 2. Symbols: colors that need one, kept apart from every color with a symbol closer than rule.share.
  const marked = nodes.filter((v) => !plain.has(v)), apart: Graph = new Map(marked.map((v) => [v, new Map()]));
  for (const e of pairs) if (e.M < rule.share && apart.has(e.i) && apart.has(e.j)) link(apart, e.i, e.j, e.M);
  const ids = dsatur(marked, apart, (v, taken, given) => {
    const free = SYMBOL_IDS.find((id) => !taken.has(id));
    if (free !== undefined) return free;
    // Out of symbols: reuse the one whose nearest holder is farthest away.
    let best = 0, bestD = -1; // SYMBOL_IDS[0]
    for (const id of SYMBOL_IDS) {
      let d = Infinity;
      for (const [u, M] of apart.get(v)!) if (given.get(u) === id) d = Math.min(d, M);

      if (d > bestD) { bestD = d; best = id; }
    }
    return best;
  });
  for (const [v, id] of ids) out[v + 1] = id;
  return out;
}
