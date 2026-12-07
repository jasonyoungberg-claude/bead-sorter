// Play metrics for the pixelize pipeline: board size, bead count, colors, the closest pair of bead colors by memory
// distance, the share of beads in groups of one (corners count as touching, as in play), groups per color and the
// color error against the cells' own colors.
import { seen, memoryDistance } from '../memory-distance.ts';
import type { Vision } from '../memory-distance.ts';
import { dist2 } from './oklab.ts';
import type { Metrics } from './types.ts';

/** Metrics of a full grid of labels (0 = gap, else 1-based into `rgb` / `lab`). */
export function playMetrics(labels: Uint16Array, W: number, H: number, rgb: Uint8Array, lab: Float32Array,
  cellLab: ArrayLike<number>, vision: Vision): Metrics {
  const n = W * H, k = rgb.length / 3, used = new Uint8Array(k + 1), seenAt = new Uint8Array(n), stack: number[] = [];
  let beads = 0, groups = 0, singles = 0, err = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let s = 0; s < n; s++) {
    const l = labels[s];
    if (!l) continue;
    beads++; used[l] = 1;
    const sx = s % W, sy = (s - sx) / W;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    err += dist2(cellLab, s, lab, l - 1);
    if (seenAt[s]) continue;
    groups++;
    let size = 0;
    stack.push(s); seenAt[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W;
      size++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (!seenAt[j] && labels[j] === l) { seenAt[j] = 1; stack.push(j); }
      }
    }
    if (size === 1) singles++;
  }
  const colors: number[] = [];
  for (let c = 1; c <= k; c++) if (used[c]) colors.push(c - 1);
  const seens = colors.map((c) => seen(rgb[c * 3], rgb[c * 3 + 1], rgb[c * 3 + 2], vision));
  let minM: number | null = null;
  for (let a = 0; a < seens.length; a++) for (let b = a + 1; b < seens.length; b++) {
    const m = memoryDistance(seens[a]!, seens[b]!);
    if (minM === null || m < minM) minM = m;
  }
  return {
    w: x1 < 0 ? 0 : x1 - x0 + 1, h: y1 < 0 ? 0 : y1 - y0 + 1, beads, colors: colors.length, minM,
    singles: beads ? singles / beads : 0, groupsPerColor: colors.length ? groups / colors.length : 0,
    error: beads ? Math.sqrt(err / beads) : 0,
  };
}
