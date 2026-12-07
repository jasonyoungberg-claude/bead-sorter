// Shared types of the pixelize pipeline (prototype import): routes, options, cells, grids, metrics and results.
import type { Level } from '../types.ts';
import type { Vision } from '../memory-distance.ts';

/** How a picture becomes cells: recover a pixel-art grid, resample a flat drawing, or flatten and resample a photo. */
export const PIX_ROUTES = ['pixel', 'flat', 'photo'] as const;
export type PixRoute = (typeof PIX_ROUTES)[number];
export const isPixRoute = (v: unknown): v is PixRoute => (PIX_ROUTES as readonly unknown[]).includes(v);

/** A tap on the picture that cuts an area out (or brings it back): its position as a fraction of the source size. */
export interface Tap { readonly fx: number; readonly fy: number }

/** Everything the player can change. null means "automatic" (chosen from the picture and the route). */
export interface PixelizeOptions {
  route: PixRoute | 'auto';
  /** Cells across, for drawings and photos (pixel art keeps its own grid). */
  width: number | null;
  /** Bead colors. */
  colors: number | null;
  /** Memory distance every pair of bead colors should clear (0.7 relaxed, 1 normal, 1.5 strict). */
  distinct: number;
  /** Potts smoothing strength, 0..1: 0 keeps every cell's own color, 1 favors big areas. */
  smooth: number | null;
  /** Checkerboard mixing of neighboring palette colors for in-between shades. */
  blend: boolean | null;
  /** Cut the background touching the border. */
  background: boolean;
  taps: readonly Tap[];
  vision: Vision;
}

export const DEFAULT_PIX_OPTIONS: PixelizeOptions = {
  route: 'auto', width: null, colors: null, distinct: 1, smooth: null, blend: null, background: true, taps: [], vision: 'typical',
};

/** A recovered pixel grid: cell boundaries in source pixels (xs[0] .. xs[W], ys[0] .. ys[H]), the cell size, and how
 * clearly the edges line up with it (0..1). */
export interface Grid { readonly xs: Int32Array; readonly ys: Int32Array; readonly size: number; readonly score: number }

/** The board before colors are chosen: per cell an OKLab color, its sRGB bytes and whether it is opaque. */
export interface Cells {
  readonly W: number;
  readonly H: number;
  readonly lab: Float32Array;
  readonly rgb: Uint8Array;
  readonly opaque: Uint8Array;
}

/** Numbers that say how a board will play (shown in the preview). */
export interface Metrics {
  readonly w: number;
  readonly h: number;
  readonly beads: number;
  readonly colors: number;
  /** Smallest memory distance between two bead colors (null with fewer than two colors). */
  readonly minM: number | null;
  /** Share of beads in same-color groups of one (corners count as touching). */
  readonly singles: number;
  /** Connected same-color groups per color. */
  readonly groupsPerColor: number;
  /** Root mean square OKLab distance between each cell's own color and its bead color. */
  readonly error: number;
}

/** What one run produced. `labels` and `palette` cover the full grid (gaps included); `level` is trimmed. */
export interface PixelizeResult {
  readonly level: Level;
  readonly route: PixRoute;
  readonly autoRoute: PixRoute;
  readonly grid: Grid | null;
  readonly W: number;
  readonly H: number;
  /** Per cell of the full grid: 0 for a gap, else a 1-based index into `palette`. */
  readonly labels: Uint16Array;
  readonly palette: Uint8Array;
  readonly width: number;
  readonly colors: number;
  readonly autoColors: number;
  /** Most colors the slider can offer for this picture. */
  readonly maxColors: number;
  readonly smooth: number;
  readonly blend: boolean;
  readonly metrics: Metrics;
  /** A cell of the full grid as a tap position (fraction of the source size). */
  readonly tapAt: (x: number, y: number) => Tap;
}
