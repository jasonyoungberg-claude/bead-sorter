// Developer overlay (Developer menu → Show tap decisions): every pixel scores its own tap on the
// GPU and a line is drawn wherever the meaning of a tap changes, with a light tint for drops, put-downs and the tray.
// The CPU builds the tap field (core/tap-field.ts: each cell's kind, group and depth) over the screen and the shader
// runs core/tap-resolve.ts's scoring per pixel, so the map follows panning and zooming live. Own WebGL2 canvas.
import { $ } from '../ui/dom.ts';
import { tapTuning } from '../ui/dev-tap.ts';
import { P } from './state.ts';
import { selHas } from './selection.ts';
import { decideAt, trayBandPx } from './tap-target.ts';
import { buildTapField, KIND_PICK } from '../core/tap-field.ts';
import type { TapField } from '../core/tap-field.ts';
import { tapCells, tapShare } from '../core/tap-resolve.ts';

/** Largest field built (cells), and the per-frame budget of cell visits in the scoring pass (its resolution drops). */
const MAX_FIELD = 1_500_000, BUDGET = 30e6;
/** Longest loop the shader runs (cells each way; uR is capped to it); the CPU caps reach at tap-resolve's MAX_CELLS.
 * The loops run only to uR, so a pixel costs (2R + 1)² cell visits, not (2·MAX_R + 1)². */
const MAX_R = 48;

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// Scoring: the same steps as resolveTap, per pixel. Output: the winner's key (rgb, 24 bits) and its kind (alpha).
const SCORE = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uField;  // kind, stuck, depth, deepest neighbour
uniform sampler2D uGroup;  // group label, 1 if a loose bead of a board selection's color
uniform vec4 uRect;        // field x0, y0, W, H (cells)
uniform vec3 uView;        // tx, ty, scale (css px)
uniform vec2 uSize;        // css px per pixel, css height
uniform vec4 uCells;       // reach, margin, edge-penalty weight, touch spread (cells)
uniform vec4 uShare;       // prior: (unused), drop, pick, own
uniform vec2 uRule;        // nowhere factor, keep-the-selection ratio
uniform vec3 uLong;        // 1 for long presses, prior: add a bead, put one of the selection's down
uniform vec4 uTray;        // tray top (css), tray prior, 1 if the tray counts, mm per css px
uniform vec3 uTrayMm;      // reach, margin, spread (mm)
uniform vec2 uBand;        // first and last css y a board tap can have
uniform int uR;
out vec4 o;
vec4 key(float id, float kind) {
  return vec4(mod(id, 256.0), mod(floor(id / 256.0), 256.0), floor(id / 65536.0), kind) / 255.0;
}
void main() {
  vec2 css = vec2(gl_FragCoord.x * uSize.x, uSize.y - gl_FragCoord.y * uSize.x);
  if (css.y < uBand.x || css.y >= uBand.y) { o = vec4(0.0); return; }
  vec2 uv = (css - uView.xy) / uView.z;
  ivec2 c = ivec2(floor(uv));
  float bestDrop = 0.0, dropId = 0.0, dropKind = 1.0, bestOther = 0.0, otherId = 0.0, otherKind = 0.0;
  // Rows whose top edge lies within the aim margin above the tray belong to the tray (as in resolveTap).
  float trayRow = uTray.z > 0.5 ? uv.y + ((uTray.x - css.y) * uTray.w - uTrayMm.y) / (uView.z * uTray.w) : 1e9;
  for (int dy = -uR; dy <= uR; dy++) {
    for (int dx = -uR; dx <= uR; dx++) {
      ivec2 b = c + ivec2(dx, dy), f = b - ivec2(uRect.xy);
      if (f.x < 0 || f.y < 0 || f.x >= int(uRect.z) || f.y >= int(uRect.w)) continue;
      vec4 a = texelFetch(uField, f, 0);
      int k = int(a.x + 0.5);
      if (k == 0 || float(b.y) >= trayRow) continue;
      vec2 bf = vec2(b);
      vec2 r = max(max(bf - uv, vec2(0.0)), uv - bf - 1.0);
      if (length(r) > uCells.x) continue;
      float aim = length(uv - bf - 0.5) + uCells.z * max(0.0, min(uCells.y, a.w) - a.z);
      vec2 gr = texelFetch(uGroup, f, 0).xy;
      // On a long press, adding a bead of the selection's color or putting one of its own down keeps the selection.
      bool add = uLong.x > 0.5 && k == 2 && gr.y > 0.5, remove = uLong.x > 0.5 && k == 3;
      float prior = (k == 1 ? uShare.y : add ? uLong.y : k == 2 ? uShare.z : remove ? uLong.z : uShare.w)
        * (a.y > 0.5 ? uRule.x : 1.0);
      float s = prior * exp(-0.5 * pow(aim / uCells.w, 2.0)), id = k == 3 ? 16777214.0 : gr.x + 1.0;
      if (k == 1 || add || remove) { if (s > bestDrop) { bestDrop = s; dropId = id; dropKind = float(k); } }
      else if (s > bestOther) { bestOther = s; otherKind = float(k); otherId = id; }
    }
  }
  if (uTray.z > 0.5) {
    float mm = (uTray.x - css.y) * uTray.w;
    if (max(0.0, mm) <= uTrayMm.x) {
      float s = uTray.y * exp(-0.5 * pow(max(0.0, mm + uTrayMm.y) / uTrayMm.z, 2.0));
      if (s > bestDrop) { bestDrop = s; dropKind = 4.0; dropId = 16777213.0; }
    }
  }
  if (bestDrop > 0.0 && bestOther <= uRule.y * bestDrop) o = key(dropId, dropKind);
  else if (bestOther > 0.0) o = key(otherId, otherKind);
  else if (css.y >= uTray.x) o = key(16777213.0, 4.0); // nothing on the board: the tray takes the tap
  else o = vec4(0.0);
}`;

// Borders and tints from the scoring pass: a light line where neighbours differ, a dark edge just outside it.
const DRAW = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uKeys;
uniform vec2 uKeySize;     // scoring pass size (pixels)
uniform vec2 uOut;         // canvas size (pixels)
out vec4 o;
vec4 at(vec2 p) { return texelFetch(uKeys, ivec2(clamp(p, vec2(0.0), uKeySize - 1.0)), 0); }
void main() {
  vec2 p = floor(gl_FragCoord.xy * uKeySize / uOut);
  vec4 c = at(p);
  bool line = false, edge = false;
  for (int i = 0; i < 4; i++) {
    vec2 d = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1);
    if (at(p + d) != c) line = true;
    if (at(p + 2.0 * d) != c) edge = true;
  }
  int k = int(c.a * 255.0 + 0.5);
  vec4 tint = k == 1 ? vec4(80, 160, 255, 56) : k == 3 ? vec4(255, 210, 60, 56) : k == 4 ? vec4(80, 220, 120, 56)
    : vec4(0.0);
  tint /= 255.0;
  o = line ? vec4(1.0) : edge ? vec4(0.0, 0.0, 0.0, 0.7) : vec4(tint.rgb * tint.a, tint.a);
}`;

interface Gl {
  gl: WebGL2RenderingContext; score: WebGLProgram; draw: WebGLProgram; buf: WebGLBuffer;
  field: WebGLTexture; group: WebGLTexture; keys: WebGLTexture; fbo: WebGLFramebuffer; keyW: number; keyH: number;
}

let canvas: HTMLCanvasElement | null = null, ctx: Gl | null = null, on = false, raf = 0;
let field: TapField | null = null, fieldSig = '', fieldVersion = 0, drawn = '', long = false;

/** Turn the overlay on or off (dev-tap.ts calls this whenever its switches change). */
export function setTapMap(want: boolean) {
  on = want;
  field = null; fieldSig = ''; drawn = '';
  if (canvas) canvas.hidden = !want;
  if (on && !raf) raf = requestAnimationFrame(frame);
}

/** Show long presses' decisions instead of taps' (dev-tap.ts: Map long presses). */
export function setTapMapLong(want: boolean) { long = want; drawn = ''; }

/** Everything the field depends on: the board, the selection and the rules. */
function boardSig() {
  const g = P.game, s = P.sel;
  const sel = !s ? '-' : s.src === 'board' ? `b${s.color}:${s.cells.length}:${s.cells[0]}` : `t${s.color}:${s.count}`;
  return [g.w, g.h, g.moves, g.undoStack.length, g.redoStack.length, g.freeTotal, g.trayCount, g.rules.anyHole, sel]
    .join('|');
}

/** Per frame while on: rebuild the field when the board changes or the view leaves it, redraw when anything moved. */
function frame() {
  raf = 0;
  if (!on) return;
  raf = requestAnimationFrame(frame);
  const play = $('play'), g = P.game;
  if (!play.classList.contains('active') || !g) { if (canvas) canvas.hidden = true; drawn = ''; return; }
  const t = tapTuning(), v = P.view, W = play.clientWidth, H = play.clientHeight;
  const { cm, margin, reach } = tapCells(t, v.scale * t.mmPerPx);
  const R = Math.min(MAX_R, Math.ceil(reach) + 1), pad = R + Math.ceil(margin) + 2;
  // Cells a tap on screen can score, with the context their depth needs.
  const nx0 = Math.floor(-v.tx / v.scale) - pad, nx1 = Math.ceil((W - v.tx) / v.scale) + pad;
  const ny0 = Math.floor((P.boardRect.y - v.ty) / v.scale) - pad, ny1 = Math.ceil((H - v.ty) / v.scale) + pad;
  const bx0 = Math.max(0, nx0), bx1 = Math.min(g.w - 1, nx1), by0 = Math.max(0, ny0), by1 = Math.min(g.h - 1, ny1);
  if (!t.enabled || bx1 < bx0 || by1 < by0 || (bx1 - bx0 + 1) * (by1 - by0 + 1) > MAX_FIELD) {
    if (canvas) canvas.hidden = true;
    drawn = '';
    return;
  }
  const sig = boardSig(), f = field;
  const inside = f && bx0 >= f.x0 && by0 >= f.y0 && bx1 < f.x0 + f.W && by1 < f.y0 + f.H;
  if (!f || sig !== fieldSig || !inside) {
    // Build with some slack around the screen so small pans don't rebuild it.
    const sx = Math.ceil((bx1 - bx0) / 4), sy = Math.ceil((by1 - by0) / 4);
    const s = (bx1 - bx0 + 2 * sx) * (by1 - by0 + 2 * sy) > MAX_FIELD ? 0 : 1;
    field = buildTapField(g, P.sel, (i) => selHas(i) === true, bx0 - s * sx, by0 - s * sy, bx1 + s * sx, by1 + s * sy);
    fieldSig = sig; fieldVersion++;
    upload(field);
  }
  const band = trayBandPx();
  const key = [fieldVersion, v.tx, v.ty, v.scale, W, H, P.tray.y, band, P.boardRect.y, long, JSON.stringify(t)]
    .join('|');
  if (key === drawn || !ctx || !canvas) return;
  drawn = key;
  canvas.hidden = false;
  render(ctx, W, H, {
    R, cm, margin, reach, top: P.boardRect.y, bottom: P.tray.y + band,
    share: [tapShare('drop', P.sel, t), tapShare('pick', P.sel, t), tapShare('own', P.sel, t)],
    tray: P.sel?.src === 'board' ? tapShare('tray', P.sel, t) : -1,
  });
}

function compile(gl: WebGL2RenderingContext, fs: string) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('tap map shader:', gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('tap map program:', gl.getProgramInfoLog(p));
  return p;
}

function texture(gl: WebGL2RenderingContext) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return tex;
}

/** The overlay canvas and its GL objects, made on first use. */
function setup(): Gl | null {
  if (ctx) return ctx;
  if (!canvas) { canvas = document.createElement('canvas'); canvas.className = 'tap-map'; $('play').appendChild(canvas); }
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  ctx = { gl, score: compile(gl, SCORE), draw: compile(gl, DRAW), buf, field: texture(gl), group: texture(gl),
    keys: texture(gl), fbo: gl.createFramebuffer(), keyW: 0, keyH: 0 };
  return ctx;
}

function upload(f: TapField) {
  const c = setup();
  if (!c) return;
  const { gl } = c, n = f.W * f.H, a = new Float32Array(n * 4), grp = new Float32Array(n * 2);
  const g = P.game, sel = P.sel, same = sel?.src === 'board' ? sel.color : -1;
  for (let i = 0; i < n; i++) {
    a[i * 4] = f.kind[i]!; a[i * 4 + 1] = f.stuck[i]!; a[i * 4 + 2] = f.dep[i]!; a[i * 4 + 3] = f.cap[i]!;
    grp[i * 2] = f.group[i]!;
    const x = i % f.W, cell = (f.y0 + (i - x) / f.W) * g.w + f.x0 + x;
    grp[i * 2 + 1] = f.kind[i] === KIND_PICK && g.beads[cell] === same ? 1 : 0;
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindTexture(gl.TEXTURE_2D, c.field);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, f.W, f.H, 0, gl.RGBA, gl.FLOAT, a);
  gl.bindTexture(gl.TEXTURE_2D, c.group);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, f.W, f.H, 0, gl.RG, gl.FLOAT, grp);
}

interface Pass {
  R: number; cm: number; margin: number; reach: number; top: number; bottom: number;
  share: [drop: number, pick: number, own: number];
  /** The tray's prior while a board selection is held, else -1 (the tray doesn't count). */
  tray: number;
}

function render(c: Gl, W: number, H: number, p: Pass) {
  const { gl } = c, f = field, cv = canvas;
  if (!f || !cv) return;
  const t = tapTuning(), v = P.view, dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  // The scoring pass runs at up to one pixel per css px, coarser when each pixel visits many cells.
  const visits = (2 * p.R + 1) ** 2, k = Math.min(1, Math.sqrt(BUDGET / (W * H * visits)));
  const kw = Math.max(1, Math.round(W * k)), kh = Math.max(1, Math.round(H * k));
  if (c.keyW !== kw || c.keyH !== kh) {
    gl.bindTexture(gl.TEXTURE_2D, c.keys);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, kw, kh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c.keys, 0);
    c.keyW = kw; c.keyH = kh;
  }
  const quad = (prog: WebGLProgram) => {
    const loc = gl.getAttribLocation(prog, 'p');
    gl.bindBuffer(gl.ARRAY_BUFFER, c.buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const u = (prog: WebGLProgram, name: string) => gl.getUniformLocation(prog, name);

  gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
  gl.viewport(0, 0, kw, kh);
  gl.useProgram(c.score);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, c.field);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, c.group);
  gl.uniform1i(u(c.score, 'uField'), 0); gl.uniform1i(u(c.score, 'uGroup'), 1);
  gl.uniform4f(u(c.score, 'uRect'), f.x0, f.y0, f.W, f.H);
  gl.uniform3f(u(c.score, 'uView'), v.tx, v.ty, v.scale);
  gl.uniform2f(u(c.score, 'uSize'), W / kw, H);
  gl.uniform4f(u(c.score, 'uCells'), p.reach, p.margin, Math.max(0, t.shortfall), Math.max(1e-6, t.spreadMm) / p.cm);
  gl.uniform4f(u(c.score, 'uShare'), 0, p.share[0], p.share[1], p.share[2]);
  gl.uniform2f(u(c.score, 'uRule'), t.nowhere, P.game.rules.anyHole ? 1 : t.loseRatio);
  gl.uniform3f(u(c.score, 'uLong'), long ? 1 : 0, t.priorAdd, t.priorRemove);
  gl.uniform4f(u(c.score, 'uTray'), P.tray.y, Math.max(0, p.tray), p.tray >= 0 ? 1 : 0, t.mmPerPx);
  gl.uniform3f(u(c.score, 'uTrayMm'), t.reachMm, t.aimMarginMm, Math.max(1e-6, t.spreadMm));
  gl.uniform2f(u(c.score, 'uBand'), p.top, p.bottom);
  gl.uniform1i(u(c.score, 'uR'), p.R);
  gl.disable(gl.BLEND);
  quad(c.score);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, cw, ch);
  gl.useProgram(c.draw);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, c.keys);
  gl.uniform1i(u(c.draw, 'uKeys'), 0);
  gl.uniform2f(u(c.draw, 'uKeySize'), kw, kh);
  gl.uniform2f(u(c.draw, 'uOut'), cw, ch);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  quad(c.draw);
}

/** For tests: the map's answer at css point (x, y) as the key the cell (or own, tray, none) gets, or null when it isn't
 * drawn. Keys: 'none', 'own', 'tray', or 'drop:<cell's group key>' / 'pick:<...>' as tapMapKey() gives for a cell. */
export function tapMapAt(x: number, y: number): string | null {
  const c = ctx, play = $('play');
  if (!c || !canvas || canvas.hidden || !c.keyW) return null;
  const { gl } = c, W = play.clientWidth, H = play.clientHeight;
  const px = Math.min(c.keyW - 1, Math.floor(x * c.keyW / W));
  const py = Math.min(c.keyH - 1, Math.floor((H - y) * c.keyH / H));
  const out = new Uint8Array(4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
  gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const id = out[0]! + out[1]! * 256 + out[2]! * 65536, kind = out[3]!;
  return kind === 0 ? 'none' : kind === 3 ? 'own' : kind === 4 ? 'tray' : `${kind === 1 ? 'drop' : 'pick'}:${id - 1}`;
}
/** For tests: the group key of board cell i in the map's field ('drop:<n>' or 'pick:<n>'), or null. */
export function tapMapKey(i: number): string | null {
  const f = field, g = P.game;
  if (!f) return null;
  const x = (i % g.w) - f.x0, y = Math.floor(i / g.w) - f.y0;
  if (x < 0 || y < 0 || x >= f.W || y >= f.H) return null;
  const j = y * f.W + x, k = f.kind[j];
  return k === 1 ? `drop:${f.group[j]}` : k === 2 ? `pick:${f.group[j]}` : null;
}

/** What window.__bs.tap gives the e2e tests. */
export interface TapProbe {
  /** The real decision's key at css point (x, y), in tapMapAt's terms (null: a cell outside the map's field), for a
   * tap or, while the map shows them, a long press. */
  real(x: number, y: number): string | null;
  /** Switch the map (and real()) to long presses or back. */
  long: typeof setTapMapLong;
  map: typeof tapMapAt;
  trayBandPx: typeof trayBandPx;
}
export const tapProbe: TapProbe = {
  real(x, y) {
    const d = decideAt(x, y, long).target;
    if (d.kind === 'none') return y >= P.tray.y ? 'tray' : 'none';
    return d.kind === 'tray' || d.kind === 'own' ? d.kind : tapMapKey(d.cell);
  },
  map: tapMapAt,
  trayBandPx,
  long: setTapMapLong,
};
