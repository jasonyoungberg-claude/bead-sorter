// WebGL2 renderer. The board is one full-screen fragment shader that reads per-cell data from
// integer textures, so cost depends on screen pixels, not board size. Tray and flying beads are instanced sprites.
import { STYLE_COMMON, BOARD_STYLED, shapeIndex } from './bead-styles.ts';
import { assignSymbols, NO_SYMBOL } from '../core/symbols.ts';
import type { SymbolRule } from '../core/symbols.ts';
import type { Vision } from '../core/memory-distance.ts';
import type { BeadShape } from '../core/settings.ts';
import type { Level } from '../core/types.ts';

/** The light every bead and hole is lit by: from the top left, toward the board (screen y points down). */
const LIGHT = [-0.42, -0.58, 0.70] as const;
/** How far a shadow moves along the board, in x and y, per unit a bead is above it (away from the light). */
export const SHADOW_DIR = [-LIGHT[0] / LIGHT[2], -LIGHT[1] / LIGHT[2]] as const;
/** Where a resting tray bead's shadow sits, in bead units (sprite shadows: flights blend from and to it). */
export const REST_SHADOW = [0.03, 0.07] as const;

const COMMON = `
const vec3 PLATE = vec3(0.150, 0.160, 0.200);
const vec3 LIGHT = vec3(${LIGHT.join(', ')});
float sdRBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 holeCol(vec2 f, vec3 tc, float aa, vec3 plate, float mixAmt){
  float r = length(f);
  float hr = 0.42;
  vec3 hc = mix(PLATE * 0.7, tc, mixAmt);
  hc *= 1.0 - 0.38 * smoothstep(hr - 0.18, hr, length(f - vec2(0.035, 0.06)));
  return mix(hc, plate, smoothstep(hr - aa, hr + aa, r));
}
`;

const BOARD_VS = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const BOARD_FS = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2D;
uniform usampler2D uCells; uniform usampler2D uFlags; uniform sampler2D uAnim; uniform sampler2D uPal;
uniform sampler2D uLift; // per cell: how far its lifted bead is off the board (0..1; play/lift.ts)
uniform vec2 uT; uniform float uScale; uniform float uDpr; uniform float uCanvasH; uniform float uTime;
uniform ivec2 uSize; uniform int uSel; uniform int uFlash; uniform float uFlashR; uniform vec2 uFlashP; uniform float uFlashW;
uniform bool uFlashJump; // the ripple's beads jump as sprites (play/effects.ts), leaving their holes, from uLiftMin up
uniform vec3 uBg;
uniform float uLiftMin; // cells flagged as lifted are drawn as sprites at this cell size and up
uniform float uLiftH; // how high a fully lifted bead floats, in cells (its shadow on the board moves out with it)
uniform bool uSmooth; // anti-alias the borders between cells (off only for boards at the GPU's texture size limit)
// Each cell's border color for that blend, close up (its pixel color) and zoomed out (its flat color). Bilinear
// filtered, with a one-cell border of background around the board; uEdgeSize is their size in texels (w+2, h+2).
uniform sampler2D uTgt; uniform sampler2D uFlat; uniform vec2 uEdgeSize;
out vec4 o;
${COMMON}
${STYLE_COMMON}
vec3 pal(uint i){ int k = int(i) - 1; return texelFetch(uPal, ivec2(k & 1023, k >> 10), 0).rgb; }
int palSymbol(uint i){ int k = int(i) - 1; return int(texelFetch(uPal, ivec2(k & 1023, k >> 10), 0).a * 255.0 + 0.5); }
${BOARD_STYLED}
// How far cell q's bead is off the board (0..1), and how dark its shadow is: lifted (play/lift.ts), or jumping in the
// win wave (effects.ts), a placed bead whose shadow is as soft in contrast as its faded look (FUSED_FADE). Both
// write the height they draw into uLift.
vec2 casterRise(ivec2 q){
  if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, uSize))) return vec2(0.0);
  float r = texelFetch(uLift, q, 0).r; // 0 unless lifted, or (left over) after a jump
  if (r <= 0.0 || texelFetch(uFlags, q, 0).r != 0u) return vec2(r, 1.0);
  if (!uFlashJump) return vec2(0.0);
  uvec4 cell = texelFetch(uCells, q, 0);
  uint t = cell.r | (cell.g << 8u), bd = cell.b | (cell.a << 8u);
  return t != 0u && flashHop(q, t, bd == t) > 0.0 ? vec2(r, 1.0 - FUSED_FADE) : vec2(0.0);
}
// The shadows that beads off the board cast on it at board point b (cells): 0 none .. 1 full. Each stays on the board
// under its hole and moves away from the light as its bead rises (SHADOW_DIR), softening a little. It reaches only
// down and right, so only this cell and the ones left of and above it can cast here.
float liftShadow(vec2 b){
  ivec2 c = ivec2(floor(b));
  // One filtered read averages the four casters' heights (uLift is 0 where nothing is up): most pixels stop here.
  if (texture(uLift, vec2(c) / vec2(uSize)).r <= 0.0) return 0.0;
  float sh = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 q = c - ivec2(k & 1, k >> 1);
    vec2 rs = casterRise(q);
    float r = rs.x;
    if (r <= 0.0) continue;
    vec2 p = b - vec2(q) - 0.5 - SHADOW_DIR * uLiftH * r;
    float w = 0.03 + 0.06 * r; // sharp near the board, as soft as a sprite's shadow at full height
    sh = max(sh, smoothstep(w, -w, sdBead(p, BEAD_R) - 0.01) * smoothstep(0.0, 0.3, r) * rs.y);
  }
  return sh;
}
void main(){
  vec2 css = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y) / uDpr;
  vec2 b = (css - uT) / uScale;
  ivec2 c = ivec2(floor(b));
  vec2 f = fract(b) - 0.5;
  float px = 1.0 / (uScale * uDpr); // one device pixel in cell units
  vec3 col = uBg;
  // Shadows of lifted beads: the light from the top left is blocked there, so its highlights go too (gLit).
  float sh = uScale >= uLiftMin && all(greaterThanEqual(c, ivec2(0))) && all(lessThanEqual(c, uSize)) ? liftShadow(b) : 0.0;
  gLit = 1.0 - sh;
  if (all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, uSize))) {
    uvec4 cell = texelFetch(uCells, c, 0);
    uint t = cell.r | (cell.g << 8u);
    uint bd = cell.b | (cell.a << 8u);
    if (t != 0u) {
      uint fl = texelFetch(uFlags, c, 0).r; // flags: 1 selected, 2 waiting to fly, 3 falling back (all lifted)
      float arr = texelFetch(uAnim, c, 0).r;
      bool lifted = fl != 0u && uScale >= uLiftMin; // the bead is a sprite above its hole
      float rise = lifted ? texelFetch(uLift, c, 0).r : 0.0;
      float hop = uFlashJump && uScale >= uLiftMin ? flashHop(c, t, bd == t) : 0.0;
      if (hop > 0.0) { lifted = true; rise = hop; } // jumping in the win wave
      col = styledCell(c, f, AA_PX * px, t, bd, fl == 1u, lifted, rise, arr);
    }
  }
  // Cell borders: a pixel that overlaps neighbor cells blends in their border colors by the area it covers (an
  // exact box filter for axis-aligned edges), so pixel-art edges stay even at any zoom and while panning. Bilinear
  // filtering does the blend in one read: sampling 1 - cov texels from this cell's center toward the neighbors weights
  // each of the four texels by its share of the pixel. This cell's own texel is then swapped for its exact color.
  vec2 cov = clamp(0.5 + (0.5 - abs(f)) / px, 0.0, 1.0); // share of the pixel inside this cell, per axis
  bool near = all(greaterThanEqual(c, ivec2(-1))) && all(lessThanEqual(c, uSize)); // on the board or next to it
  if (uSmooth && near && (cov.x < 1.0 || cov.y < 1.0)) {
    vec2 uv = (vec2(c) + 1.5 + sign(f) * (1.0 - cov)) / uEdgeSize;
    ivec2 e = c + 1;
    float k = detail();
    vec3 mixed = vec3(0.0), own = vec3(0.0);
    if (k > 0.0) { mixed += k * texture(uTgt, uv).rgb; own += k * texelFetch(uTgt, e, 0).rgb; }
    if (k < 1.0) { mixed += (1.0 - k) * texture(uFlat, uv).rgb; own += (1.0 - k) * texelFetch(uFlat, e, 0).rgb; }
    col = mixed + cov.x * cov.y * (col - own);
  }
  o = vec4(col * (1.0 - SHADOW_DARK * sh), 1.0);
}`;

const SPRITE_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aPosR;
layout(location=2) in vec3 aCol;
layout(location=3) in vec4 aKSAH;
layout(location=4) in vec3 aShOff; // shadow offset x, y; fade
uniform vec2 uRes; uniform float uDpr;
out vec2 vF; out vec3 vCol; flat out vec4 vK; flat out vec3 vShOff; out float vPx;
void main(){
  float pad = 1.5;
  vF = aCorner * pad;
  vec2 p = aPosR.xy + aCorner * pad * aPosR.z;
  vec2 ndc = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vCol = aCol; vK = aKSAH; vShOff = aShOff; vPx = 0.5 / (max(aPosR.z, 0.5) * uDpr); // one device pixel in f units (2r CSS pixels)
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vF; in vec3 vCol; flat in vec4 vK; flat in vec3 vShOff; in float vPx;
uniform float uTime; uniform float uDpr;
out vec4 o;
${COMMON}
${STYLE_COMMON}
void main(){
  vec2 f = vF * 0.5;
  float aa = AA_PX * vPx;
  int kind = int(vK.x + 0.5);
  float sel = mod(vK.y, 2.0), alpha = vK.z;
  int sym = int(vK.y * 0.5); // the bead color's symbol (255: none)
  float pulse = 0.5 + 0.5 * sin(uTime * 3.0);
  vec4 res = vec4(0.0);
  if (kind == 0) {
    res = beadSprite(f, vCol, aa, sel, sym, vK.w, vShOff.xy, vShOff.z);
  } else if (kind == 1 || kind == 2) {
    vec3 hc = holeCol(f, vec3(0.32, 0.34, 0.42), aa, vec3(0.0), 0.35);
    float cov = smoothstep(0.43 + aa, 0.43 - aa, length(f));
    vec3 col = hc;
    if (kind == 2) {
      col *= 0.6;
      // Lucide "lock" (24-unit icon, 2-unit round stroke) drawn as a distance field, 0.44 wide in slot units.
      const float LS = 0.44 / 24.0;
      vec2 q = f / LS + 12.0;
      float body = abs(sdRBox(q - vec2(12.0, 16.5), vec2(9.0, 5.5), 2.0));
      vec2 qs = vec2(abs(q.x - 12.0) - 5.0, q.y - clamp(q.y, 7.0, 11.0));
      float shackle = min(length(qs), q.y < 7.0 ? abs(length(q - vec2(12.0, 7.0)) - 5.0) : 1e3);
      float lk = (min(body, shackle) - 1.0) * LS;
      col = mix(col, vec3(0.55, 0.58, 0.68), smoothstep(aa, -aa, lk));
    } else if (sel > 0.5) {
      float ring = smoothstep(0.05 + 0.8 * cssPx(aa), 0.0, abs(length(f) - 0.30));
      col = mix(col, vec3(1.0), ring * (0.35 + 0.3 * pulse));
      col += 0.03 * pulse;
    }
    res = vec4(col * cov, cov);
  } else if (kind == 3) {
    // sparkle particle
    float r = length(f);
    float g = smoothstep(0.5, 0.0, r);
    float star = max(smoothstep(0.08, 0.0, abs(f.x)) , smoothstep(0.08, 0.0, abs(f.y))) * smoothstep(0.7, 0.0, r);
    float a = clamp(g * g + star * 0.8, 0.0, 1.0);
    res = vec4(mix(vCol, vec3(1.0), 0.5) * a, a * 0.9);
  }
  o = res * alpha;
}`;

type Dirty = [x0: number, y0: number, x1: number, y1: number] | null;
type DirtyKind = 'cells' | 'flags' | 'anim' | 'flat' | 'lift';
/** Uniforms the shaders declare (bead-styles.ts); each program has the ones it uses. */
type Uniform = 'uAnim' | 'uBg' | 'uCanvasH' | 'uCells' | 'uDpr' | 'uEdgeSize' | 'uFlags' | 'uFlash' | 'uFlashP' | 'uFlashR' |
  'uFlashW' | 'uFlashJump' | 'uFlat' | 'uLift' | 'uLiftH' | 'uLiftMin' | 'uPal' | 'uRes' | 'uScale' | 'uSel' | 'uShape' | 'uSize' | 'uSmooth' | 'uT' | 'uTgt' | 'uTime';
interface Program { p: WebGLProgram; u: Record<Uniform, WebGLUniformLocation | null> }
/** The open board's textures; edge (border colors: target and flat) only where they fit on this GPU (edgeOk). */
interface BoardTex {
  cells: WebGLTexture; flags: WebGLTexture; anim: WebGLTexture; pal: WebGLTexture; lift: WebGLTexture;
  edge: { tgt: WebGLTexture; flat: WebGLTexture } | null;
}
/** What one frame shows, besides the textures: the view, the layout rects and effect state (play/loop.ts). */
export interface DrawState {
  dpr?: number;
  time: number;
  view: { tx: number; ty: number; scale: number };
  boardRect: { x: number; y: number; w: number; h: number };
  trayRect?: { y: number } | null;
  selColor?: number;
  flash?: { color: number; r: number; x: number; y: number; w: number; jump?: boolean } | null;
  liftMin?: number;
  /** How high a fully lifted bead floats, in cells (feel liftHeight): where lifted beads' shadows fall. */
  liftHeight?: number;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
  return s;
}
function program(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!);
  const u = {} as Program['u'];
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i)!; u[info.name as Uniform] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

const FLOATS = 13;
export const BG = [0.078, 0.086, 0.11];
const PLATE = [0.150, 0.160, 0.200]; // as in COMMON
/** An RGB color (0..255) as RGB565, for the filtered border-color textures. */
const rgb565 = (r: number, g: number, b: number) => (Math.round(r * 31 / 255) << 11) | (Math.round(g * 63 / 255) << 5) | Math.round(b * 31 / 255);
const BG565 = rgb565(BG[0]! * 255, BG[1]! * 255, BG[2]! * 255);
export const PANEL = [0.11, 0.122, 0.153];

export class Renderer {
  declare canvas: HTMLCanvasElement;
  declare gl: WebGL2RenderingContext;
  declare maxTex: number;
  declare board: Program; declare spriteProg: Program;
  declare emptyVao: WebGLVertexArrayObject; declare vao: WebGLVertexArrayObject; declare inst: WebGLBuffer;
  /** Sprite instances: FLOATS numbers each. */
  declare instData: Float32Array; declare instCount: number;
  /** The first underCount sprites belong to the board (lifted and jumping beads): the tray panel covers them. */
  declare underCount: number;
  /** Null until the first setLevel. */
  declare tex: BoardTex | null;
  declare dirty: Record<DirtyKind, Dirty>;
  declare shape: BeadShape;
  declare symbolRule: { similar: SymbolRule | 0; vision: Vision };
  /** Per color: symbol id, or NO_SYMBOL. */
  declare symbols: Uint8Array;
  // The open level: its size, per-cell textures' data (cells: target and bead, 2 bytes each), palette and hole counts.
  declare w: number; declare h: number;
  declare cells: Uint8Array; declare flags: Uint8Array; declare anim: Float32Array;
  /** Per cell: how far a lifted or jumping bead is off the board, 0..255 (setLift); 0 once its flag clears. */
  declare lift: Uint8Array;
  declare palette: Uint8Array; declare counts: Uint32Array;
  /** Border-color textures fit on this GPU; flat holds each cell's color seen from afar (RGB565, 1-cell border). */
  declare edgeOk: boolean; declare flat: Uint16Array;
  declare dpr: number; declare cssW: number; declare cssH: number;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false,
      premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available on this device');
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.board = program(gl, BOARD_VS, BOARD_FS);
    this.spriteProg = program(gl, SPRITE_VS, SPRITE_FS);
    this.emptyVao = gl.createVertexArray();
    // sprite geometry
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    const stride = FLOATS * 4;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 12); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 24); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, stride, 40); gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    this.instData = new Float32Array(FLOATS * 1024);
    this.instCount = 0;
    this.underCount = 0;
    this.tex = null;
    this.dirty = { cells: null, flags: null, anim: null, lift: null } as Renderer['dirty'];
    this.shape = 'circle';
    this.symbolRule = { similar: 0, vision: 'typical' }; // which colors get symbols (core/symbols.ts)
    this.symbols = new Uint8Array(1).fill(NO_SYMBOL); // per color: symbol id, or NO_SYMBOL
  }

  ensureInst(n: number) {
    if (this.instData.length < n * FLOATS) {
      const a = new Float32Array(Math.max(n, this.instData.length / FLOATS * 2) * FLOATS);
      a.set(this.instData.subarray(0, this.instCount * FLOATS));
      this.instData = a;
    }
  }
  beginSprites() { this.instCount = this.underCount = 0; }
  /** The sprites so far are on the board: drawn under the tray panel, so a lifted bead never shows over the tray. */
  endBoardSprites() { this.underCount = this.instCount; }
  // kind: 0 bead, 1 slot, 2 locked slot, 3 sparkle. sym: the bead color's symbol (this.symbols[color]).
  // sel: 0 .. 1, how strongly a bead shows its selection outline (a lifted bead's fades in as it rises).
  // shadow: 0 .. 1, how strong its drop shadow is (0 for beads whose shadow the board draws: lifted and jumping);
  // sx, sy: where that shadow sits relative to the bead, in bead units (a bead is 1 across). fade: 0 .. 1, how far the
  // bead fades toward its plain color like a placed one (the win wave's jumping beads).
  sprite(x: number, y: number, r: number, rgb: ArrayLike<number>, kind: number, sel = 0, alpha = 1, sym = NO_SYMBOL, shadow = 1,
    sx: number = REST_SHADOW[0], sy: number = REST_SHADOW[1], fade = 0) {
    this.ensureInst(this.instCount + 1);
    const d = this.instData, o = this.instCount++ * FLOATS;
    d[o] = x; d[o + 1] = y; d[o + 2] = r; d[o + 3] = rgb[0]!; d[o + 4] = rgb[1]!; d[o + 5] = rgb[2]!;
    d[o + 6] = kind; d[o + 7] = sel + 2 * sym; d[o + 8] = alpha; d[o + 9] = shadow;
    d[o + 10] = sx; d[o + 11] = sy; d[o + 12] = fade;
  }

  makeTex(internal: number, format: number, type: number, w: number, h: number, data: ArrayBufferView,
    filter: number = this.gl.NEAREST) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    return t;
  }

  setLevel(level: Level, beads: Uint16Array) {
    const gl = this.gl;
    const { w, h, target, palette } = level;
    if (w > this.maxTex || h > this.maxTex) throw new Error(`Board ${w}×${h} is larger than this device's GPU limit (${this.maxTex})`);
    if (this.tex) {
      const { cells, flags, anim, pal, lift, edge } = this.tex;
      for (const t of [cells, flags, anim, pal, lift]) gl.deleteTexture(t);
      if (edge) { gl.deleteTexture(edge.tgt); gl.deleteTexture(edge.flat); }
      this.tex = null;
    }
    this.w = w; this.h = h;
    const cells = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const t = target[i]!, b = beads[i]!;
      cells[i * 4] = t & 255; cells[i * 4 + 1] = t >> 8; cells[i * 4 + 2] = b & 255; cells[i * 4 + 3] = b >> 8;
    }
    this.cells = cells;
    this.flags = new Uint8Array(w * h);
    this.anim = new Float32Array(w * h);
    this.lift = new Uint8Array(w * h);
    this.palette = palette;
    this.counts = new Uint32Array(palette.length / 3 + 1); // holes per color: the most common look-alike stays plain
    for (let i = 0; i < w * h; i++) this.counts[target[i]!]!++;
    const pd = this.paletteData();
    const tex: BoardTex = {
      cells: this.makeTex(gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, w, h, cells),
      flags: this.makeTex(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, w, h, this.flags),
      anim: this.makeTex(gl.R32F, gl.RED, gl.FLOAT, w, h, this.anim),
      lift: this.makeTex(gl.R8, gl.RED, gl.UNSIGNED_BYTE, w, h, this.lift, gl.LINEAR), // filtered: liftShadow's quick test
      pal: this.makeTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pd.w, pd.h, pd.data),
      edge: null,
    };
    this.tex = tex;
    this.dirty = { cells: null, flags: null, anim: null, flat: null, lift: null };
    // Border colors for smooth cell edges (RGB565 keeps them at 2 bytes a cell; they only tint one-pixel blends).
    this.edgeOk = w + 2 <= this.maxTex && h + 2 <= this.maxTex;
    if (!this.edgeOk) return;
    const ew = w + 2, tgt = new Uint16Array(ew * (h + 2)).fill(BG565);
    this.flat = new Uint16Array(ew * (h + 2)).fill(BG565);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, t = target[i], e = (y + 1) * ew + x + 1;
      if (t) { tgt[e] = rgb565(palette[t * 3 - 3]!, palette[t * 3 - 2]!, palette[t * 3 - 1]!); this.flat[e] = this.flatColor(t, beads[i]!); }
    }
    const lin = gl.LINEAR;
    tex.edge = {
      tgt: this.makeTex(gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, ew, h + 2, tgt, lin),
      flat: this.makeTex(gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, ew, h + 2, this.flat, lin),
    };
  }

  /** A cell's color seen from afar, as RGB565: like flatCell() in bead-styles.ts, without selection or animation. */
  flatColor(t: number, b: number) {
    const pal = this.palette;
    if (!b) return rgb565(pal[t * 3 - 3]! * 0.75, pal[t * 3 - 2]! * 0.75, pal[t * 3 - 1]! * 0.75);
    const r = pal[b * 3 - 3]!, g = pal[b * 3 - 2]!, bl = pal[b * 3 - 1]!;
    if (b === t) return rgb565(r, g, bl);
    return rgb565(r * 0.55 + PLATE[0]! * 255 * 0.45, g * 0.55 + PLATE[1]! * 255 * 0.45, bl * 0.55 + PLATE[2]! * 255 * 0.45);
  }

  // Palette texture: sRGB bytes (the shader works in that space, fine for a stylised look); alpha = symbol id.
  paletteData() {
    const pal = this.palette, n = pal.length / 3, w = 1024, h = Math.max(1, Math.ceil(n / w));
    this.symbols = assignSymbols(pal, this.symbolRule.similar, this.symbolRule.vision, this.counts);
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < n; i++) {
      data[i * 4] = pal[i * 3]!; data[i * 4 + 1] = pal[i * 3 + 1]!; data[i * 4 + 2] = pal[i * 3 + 2]!; data[i * 4 + 3] = this.symbols[i + 1]!;
    }
    return { w, h, data };
  }
  /** Which colors get symbols: a SIMILARITY rule from core/symbols.ts (0: none), judged as seen with `vision`. */
  setSymbolRule(similar: SymbolRule | 0, vision: Vision) {
    const r = this.symbolRule;
    if (r.similar === similar && r.vision === vision) return;
    this.symbolRule = { similar, vision };
    if (!this.tex) return;
    const pd = this.paletteData(), gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex.pal);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, pd.w, pd.h, gl.RGBA, gl.UNSIGNED_BYTE, pd.data);
  }

  markDirty(kind: DirtyKind, i: number) {
    const x = i % this.w, y = (i / this.w) | 0;
    const d = this.dirty[kind];
    if (!d) this.dirty[kind] = [x, y, x, y];
    else { if (x < d[0]) d[0] = x; if (y < d[1]) d[1] = y; if (x > d[2]) d[2] = x; if (y > d[3]) d[3] = y; }
  }
  setBead(i: number, b: number) {
    this.cells[i * 4 + 2] = b & 255; this.cells[i * 4 + 3] = b >> 8; this.markDirty('cells', i);
    if (!this.edgeOk) return;
    const t = this.cells[i * 4]! | (this.cells[i * 4 + 1]! << 8);
    if (t) { this.flat[((i / this.w | 0) + 1) * (this.w + 2) + i % this.w + 1] = this.flatColor(t, b); this.markDirty('flat', i); }
  }
  setFlag(i: number, v: number) { this.flags[i] = v; this.markDirty('flags', i); if (!v) this.setLift(i, 0); }
  setArrival(i: number, t: number) { this.anim[i] = t; this.markDirty('anim', i); }
  /** How far cell i's lifted bead is off the board (0..1): its hole opens up as it rises. Uploads only changes. */
  setLift(i: number, h: number) {
    const v = Math.round(Math.min(1, Math.max(0, h)) * 255);
    if (this.lift[i] !== v) { this.lift[i] = v; this.markDirty('lift', i); }
  }

  // pad: the texture has a border of this many texels around the board (the border-color textures have one).
  upload(kind: DirtyKind, tex: WebGLTexture, format: number, type: number, data: ArrayBufferView, pad = 0) {
    const d = this.dirty[kind];
    if (!d) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.w + 2 * pad);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, d[0] + pad);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, d[1] + pad);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, d[0] + pad, d[1] + pad, d[2] - d[0] + 1, d[3] - d[1] + 1, format, type, data);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    this.dirty[kind] = null;
  }

  /** dpr: device pixels per CSS pixel to render at (play/ passes the graphics setting). */
  resize(dpr = Math.min(window.devicePixelRatio || 1, 2.5)) {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight;
    const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.dpr = W / Math.max(1, cw);
    this.cssW = cw; this.cssH = ch;
  }

  draw(s: DrawState) {
    const gl = this.gl;
    this.resize(s.dpr);
    const dpr = this.dpr, H = this.canvas.height;
    gl.viewport(0, 0, this.canvas.width, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(BG[0]!, BG[1]!, BG[2]!, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const tex = this.tex;
    if (tex) {
      this.upload('cells', tex.cells, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.cells);
      this.upload('flags', tex.flags, gl.RED_INTEGER, gl.UNSIGNED_BYTE, this.flags);
      this.upload('anim', tex.anim, gl.RED, gl.FLOAT, this.anim);
      this.upload('lift', tex.lift, gl.RED, gl.UNSIGNED_BYTE, this.lift);
      if (tex.edge) this.upload('flat', tex.edge.flat, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, this.flat, 1);
      const r = s.boardRect;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(r.x * dpr), Math.floor(H - (r.y + r.h) * dpr), Math.ceil(r.w * dpr), Math.ceil(r.h * dpr));
      const { p, u } = this.board;
      gl.useProgram(p);
      const bind = (unit: number, tex: WebGLTexture | null, loc: WebGLUniformLocation | null) =>
 { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); };
      bind(0, tex.cells, u.uCells); bind(1, tex.flags, u.uFlags); bind(2, tex.anim, u.uAnim); bind(3, tex.pal, u.uPal);
      bind(6, tex.lift, u.uLift);
      gl.uniform2f(u.uT, s.view.tx, s.view.ty);
      gl.uniform1f(u.uScale, s.view.scale);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uCanvasH, H);
      gl.uniform1f(u.uTime, s.time);
      gl.uniform2i(u.uSize, this.w, this.h);
      gl.uniform1i(u.uSel, s.selColor || 0);
      gl.uniform1i(u.uFlash, s.flash ? s.flash.color : 0);
      gl.uniform1f(u.uFlashR, s.flash ? s.flash.r : 0);
      gl.uniform2f(u.uFlashP, s.flash ? s.flash.x : 0, s.flash ? s.flash.y : 0);
      gl.uniform1f(u.uFlashW, s.flash ? s.flash.w : 1);
      gl.uniform1i(u.uFlashJump, s.flash && s.flash.jump ? 1 : 0);
      gl.uniform3f(u.uBg, BG[0]!, BG[1]!, BG[2]!);
      gl.uniform1f(u.uLiftMin, s.liftMin || 1e9);
      gl.uniform1f(u.uLiftH, s.liftHeight ?? 0);
      gl.uniform1i(u.uShape, shapeIndex(this.shape));
      gl.uniform1i(u.uSmooth, this.edgeOk ? 1 : 0);
      bind(4, tex.edge?.tgt ?? null, u.uTgt); bind(5, tex.edge?.flat ?? null, u.uFlat); // own units even when unused
      gl.uniform2f(u.uEdgeSize, this.w + 2, this.h + 2);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      // Lifted beads, then the tray panel over them (a bead lifted at the tray's edge rises out from behind it).
      this.drawSprites(s, 0, this.underCount);
      const t = s.trayRect;
      if (t) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, this.canvas.width, Math.ceil((this.cssH - t.y) * dpr));
        gl.clearColor(PANEL[0]!, PANEL[1]!, PANEL[2]!, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.SCISSOR_TEST);
      }
      this.drawSprites(s, this.underCount, this.instCount);
    } else this.drawSprites(s, 0, this.instCount);
  }

  /** Sprites from .. to - 1, in one instanced draw. */
  drawSprites(s: DrawState, from: number, to: number) {
    if (to <= from) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const { p, u } = this.spriteProg;
    gl.useProgram(p);
    gl.uniform2f(u.uRes, this.cssW, this.cssH);
    gl.uniform1f(u.uDpr, this.dpr);
    gl.uniform1f(u.uTime, s.time);
    gl.uniform1i(u.uShape, shapeIndex(this.shape));
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, this.instData.subarray(from * FLOATS, to * FLOATS), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
