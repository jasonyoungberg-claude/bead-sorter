// WebGL2 renderer. The board is one full-screen fragment shader that reads per-cell data from
// integer textures, so cost depends on screen pixels, not board size. Tray and flying beads are instanced sprites.
import { STYLE_COMMON, BOARD_STYLED, styleIndex, DARK_MODES, assignSymbols } from './bead-styles.js';

const COMMON = `
const vec3 PLATE = vec3(0.150, 0.160, 0.200);
const vec3 LIGHT = vec3(-0.42, -0.58, 0.70);
float sdRBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec4 ringBead(vec2 f, float s, vec3 bc, float aa){
  float ro = 0.37 * s, ri = 0.12 * s;
  float r = length(f);
  float cov = smoothstep(ro + aa, ro - aa, r) * smoothstep(ri - aa, ri + aa, r);
  float mid = (ro + ri) * 0.5, hw = (ro - ri) * 0.5;
  float u = clamp((r - mid) / hw, -1.0, 1.0);
  vec2 d = r > 1e-4 ? f / r : vec2(0.0);
  vec3 n = normalize(vec3(d * u * 0.95, sqrt(max(1.0 - u * u, 0.0)) + 0.12));
  vec3 L = normalize(LIGHT);
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 22.0);
  vec3 col = bc * (0.42 + 0.72 * diff) + vec3(spec * 0.42);
  return vec4(col, cov);
}
vec4 fusedTile(vec2 f, float s, vec3 bc, float aa){
  float hs = 0.5 * s - 0.035;
  float d = sdRBox(f, vec2(hs), 0.16 * s);
  float cov = smoothstep(aa, -aa, d);
  float edge = smoothstep(-0.11, 0.0, d);
  float side = clamp(-(f.x + f.y) * 1.6, -1.0, 1.0);
  vec3 col = bc * (1.0 + 0.16 * side * edge - 0.10 * edge);
  float hole = smoothstep(0.07 + aa, 0.07 - aa, length(f));
  col *= 1.0 - 0.10 * hole;
  return vec4(col, cov);
}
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
uniform vec2 uT; uniform float uScale; uniform float uDpr; uniform float uCanvasH; uniform float uTime;
uniform ivec2 uSize; uniform int uSel; uniform int uFlash; uniform float uFlashR; uniform vec2 uFlashP; uniform float uFlashW;
uniform vec3 uBg;
out vec4 o;
${COMMON}
${STYLE_COMMON}
vec3 pal(uint i){ int k = int(i) - 1; return texelFetch(uPal, ivec2(k & 1023, k >> 10), 0).rgb; }
int palSymbol(uint i){ int k = int(i) - 1; return int(texelFetch(uPal, ivec2(k & 1023, k >> 10), 0).a * 255.0 + 0.5); }
${BOARD_STYLED}
void main(){
  vec2 css = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y) / uDpr;
  vec2 b = (css - uT) / uScale;
  ivec2 c = ivec2(floor(b));
  if (b.x < 0.0 || b.y < 0.0 || c.x >= uSize.x || c.y >= uSize.y) { o = vec4(uBg, 1.0); return; }
  uvec4 cell = texelFetch(uCells, c, 0);
  uint t = cell.r | (cell.g << 8u);
  uint bd = cell.b | (cell.a << 8u);
  if (t == 0u) { o = vec4(uBg, 1.0); return; }
  vec2 f = fract(b) - 0.5;
  float aa = 0.8 / uScale;
  uint fl = texelFetch(uFlags, c, 0).r;
  float arr = texelFetch(uAnim, c, 0).r;
  if (uStyle != 0) { o = vec4(styledCell(c, f, aa, t, bd, (fl & 1u) != 0u, arr), 1.0); return; }
  vec3 tc = pal(t);
  vec3 plate = mix(PLATE, tc, 0.42);
  plate *= 1.0 + 0.05 * clamp(-(f.x + f.y), -1.0, 1.0);
  bool sel = (fl & 1u) != 0u;
  bool hidden = uTime < arr;
  bool empty = bd == 0u || hidden;
  float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
  bool want = empty && int(t) == uSel;
  vec3 col = holeCol(f, tc, aa, plate, want ? 0.9 : 0.7);
  vec3 flatCol;
  if (empty) {
    flatCol = mix(PLATE, tc, 0.45);
    if (want) {
      float ring = smoothstep(0.05 + aa, 0.0, abs(length(f) - 0.30));
      col = mix(col, vec3(1.0), ring * (0.35 + 0.5 * pulse));
      col += 0.08 * pulse;
      flatCol = mix(flatCol, vec3(1.0), 0.25 + 0.35 * pulse);
    }
  } else {
    vec3 bc = pal(bd);
    float age = uTime - arr;
    float s = 1.0 + (arr > 0.0 ? 0.17 * sin(clamp(age / 0.24, 0.0, 1.0) * 3.14159) : 0.0);
    if (bd == t) {
      vec4 tile = fusedTile(f, s, bc, aa);
      col = mix(col, tile.rgb, tile.a);
      flatCol = bc;
    } else {
      vec2 off = sel ? vec2(0.0, -0.07) : vec2(0.0);
      float shd = smoothstep(0.46, 0.28, length(f - vec2(0.03, 0.075) - off * 0.2));
      col *= 1.0 - (sel ? 0.5 : 0.35) * shd;
      if (sel) s *= 1.07 + 0.035 * sin(uTime * 7.0);
      vec4 bb = ringBead(f - off, s, bc, aa);
      col = mix(col, bb.rgb, bb.a);
      flatCol = mix(bc, tc, 0.15);
      if (sel) {
        float ring = smoothstep(aa * 1.6 + 0.012, 0.0, abs(length(f - off) - 0.42 * s));
        col = mix(col, vec3(1.0), ring * 0.9);
        flatCol = mix(bc, vec3(1.0), 0.3 + 0.3 * pulse);
      }
    }
    if (uFlash != 0 && bd == t && (uFlash < 0 || int(t) == uFlash)) {
      float d = length(vec2(c) + 0.5 - uFlashP);
      float w = (uFlashR - d) / uFlashW;
      float g = exp(-w * w * 2.0);
      col += g * 0.55 * vec3(1.0, 0.97, 0.9);
      flatCol += g * 0.55;
    }
  }
  float detail = smoothstep(2.5, 6.0, uScale);
  col = mix(flatCol, col, detail);
  o = vec4(col, 1.0);
}`;

const SPRITE_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aPosR;
layout(location=2) in vec3 aCol;
layout(location=3) in vec3 aKSA;
uniform vec2 uRes;
out vec2 vF; out vec3 vCol; flat out vec3 vK; out float vAA;
void main(){
  float pad = 1.4;
  vF = aCorner * pad;
  vec2 p = aPosR.xy + aCorner * pad * aPosR.z;
  vec2 ndc = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  vCol = aCol; vK = aKSA; vAA = 0.8 * 0.5 / max(aPosR.z, 0.5);
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vF; in vec3 vCol; flat in vec3 vK; in float vAA;
uniform float uTime;
out vec4 o;
${COMMON}
${STYLE_COMMON}
void main(){
  vec2 f = vF * 0.5;
  float aa = vAA;
  int kind = int(vK.x + 0.5);
  float sel = mod(vK.y, 2.0), alpha = vK.z;
  int sym = int(vK.y * 0.5); // the bead color's symbol (255: none)
  float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
  vec4 res = vec4(0.0);
  if (kind == 0 && uStyle != 0) {
    vec2 off = sel > 0.5 ? vec2(0.0, -0.06) : vec2(0.0);
    float shd = smoothstep(0.1, -0.08, sdBead(f - vec2(0.03, 0.07), BEAD_R));
    vec4 bb = beadShape(f - off, BEAD_R, shown(vCol), aa);
    bb.rgb = withSymbol(bb.rgb, f - off, sym, shown(vCol), aa, 0.15, 1.0);
    vec3 col = bb.rgb; float a = bb.a;
    if (sel > 0.5) { float ring = smoothstep(aa * 1.6 + 0.014, 0.0, abs(sdBead(f - off, BEAD_R + 0.04))); col = mix(col, vec3(1.0), ring * 0.9); a = max(a, ring * 0.9); }
    res = vec4(col * a, a + 0.38 * shd * (1.0 - a));
  } else if (kind == 0) {
    vec2 off = sel > 0.5 ? vec2(0.0, -0.06) : vec2(0.0);
    float s = sel > 0.5 ? 1.07 + 0.035 * sin(uTime * 7.0) : 1.0;
    float shd = smoothstep(0.48, 0.26, length(f - vec2(0.03, 0.08)));
    vec4 bb = ringBead(f - off, s, vCol, aa);
    vec3 col = bb.rgb; float a = bb.a;
    if (sel > 0.5) {
      float ring = smoothstep(aa * 1.6 + 0.012, 0.0, abs(length(f - off) - 0.42 * s));
      col = mix(col, vec3(1.0), ring * 0.9 * (1.0 - a) + ring * 0.9 * a); a = max(a, ring * 0.9);
    }
    float sa = 0.38 * shd * (1.0 - a);
    res = vec4(col * a, a + sa);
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
      float ring = smoothstep(0.05 + aa, 0.0, abs(length(f) - 0.30));
      col = mix(col, vec3(1.0), ring * (0.35 + 0.5 * pulse));
      col += 0.06 * pulse;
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

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
  return s;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

const FLOATS = 9;
export const BG = [0.078, 0.086, 0.11];
export const PANEL = [0.11, 0.122, 0.153];

export class Renderer {
  constructor(canvas) {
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
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 24); gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    this.instData = new Float32Array(FLOATS * 1024);
    this.instCount = 0;
    this.tex = {};
    this.style = 'classic'; // bead look, a name from BEAD_STYLES (bead-styles.js)
    this.dark = 'edges'; // dark-color treatment, a name from DARK_MODES
    this.darkK = 0.3; // its strength, 0..1
    this.showSymbols = true; // symbols on look-alike colors
    this.symbols = new Uint8Array(1).fill(255);
    this.dirty = { cells: null, flags: null, anim: null };
  }

  ensureInst(n) {
    if (this.instData.length < n * FLOATS) {
      const a = new Float32Array(Math.max(n, this.instData.length / FLOATS * 2) * FLOATS);
      a.set(this.instData.subarray(0, this.instCount * FLOATS));
      this.instData = a;
    }
  }
  beginSprites() { this.instCount = 0; }
  // kind: 0 bead, 1 slot, 2 locked slot, 3 sparkle
  // sym: the color's symbol from this.symbols (255: none)
  sprite(x, y, r, rgb, kind, sel = 0, alpha = 1, sym = 255) {
    this.ensureInst(this.instCount + 1);
    const d = this.instData, o = this.instCount++ * FLOATS;
    d[o] = x; d[o + 1] = y; d[o + 2] = r; d[o + 3] = rgb[0]; d[o + 4] = rgb[1]; d[o + 5] = rgb[2];
    d[o + 6] = kind; d[o + 7] = sel + 2 * sym; d[o + 8] = alpha;
  }

  makeTex(internal, format, type, w, h, data) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    return t;
  }

  setLevel(level, beads) {
    const gl = this.gl;
    const { w, h, target, palette } = level;
    if (w > this.maxTex || h > this.maxTex) throw new Error(`Board ${w}×${h} is larger than this device's GPU limit (${this.maxTex})`);
    for (const k in this.tex) gl.deleteTexture(this.tex[k]);
    this.w = w; this.h = h;
    const cells = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const t = target[i], b = beads[i];
      cells[i * 4] = t & 255; cells[i * 4 + 1] = t >> 8; cells[i * 4 + 2] = b & 255; cells[i * 4 + 3] = b >> 8;
    }
    this.cells = cells;
    this.flags = new Uint8Array(w * h);
    this.anim = new Float32Array(w * h);
    const n = palette.length / 3;
    this.symbols = assignSymbols(palette);
    const pw = 1024, ph = Math.max(1, Math.ceil(n / pw));
    const pd = new Uint8Array(pw * ph * 4);
    for (let i = 0; i < n; i++) {
      // palette stored as sRGB bytes; shader works in that space which is fine for a stylised look
      pd[i * 4] = palette[i * 3]; pd[i * 4 + 1] = palette[i * 3 + 1]; pd[i * 4 + 2] = palette[i * 3 + 2]; pd[i * 4 + 3] = this.symbols[i + 1];
    }
    this.tex.cells = this.makeTex(gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, w, h, cells);
    this.tex.flags = this.makeTex(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, w, h, this.flags);
    this.tex.anim = this.makeTex(gl.R32F, gl.RED, gl.FLOAT, w, h, this.anim);
    this.tex.pal = this.makeTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pw, ph, pd);
    this.dirty = { cells: null, flags: null, anim: null };
  }

  markDirty(kind, i) {
    const x = i % this.w, y = (i / this.w) | 0;
    const d = this.dirty[kind];
    if (!d) this.dirty[kind] = [x, y, x, y];
    else { if (x < d[0]) d[0] = x; if (y < d[1]) d[1] = y; if (x > d[2]) d[2] = x; if (y > d[3]) d[3] = y; }
  }
  setBead(i, b) { this.cells[i * 4 + 2] = b & 255; this.cells[i * 4 + 3] = b >> 8; this.markDirty('cells', i); }
  setFlag(i, v) { this.flags[i] = v; this.markDirty('flags', i); }
  setArrival(i, t) { this.anim[i] = t; this.markDirty('anim', i); }

  upload(kind, tex, format, type, data) {
    const d = this.dirty[kind];
    if (!d) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.w);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, d[0]);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, d[1]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, d[0], d[1], d[2] - d[0] + 1, d[3] - d[1] + 1, format, type, data);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    this.dirty[kind] = null;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight;
    const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.dpr = W / Math.max(1, cw);
    this.cssW = cw; this.cssH = ch;
  }

  draw(s) {
    const gl = this.gl;
    this.resize();
    const dpr = this.dpr, H = this.canvas.height;
    gl.viewport(0, 0, this.canvas.width, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(BG[0], BG[1], BG[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.tex.cells) {
      this.upload('cells', this.tex.cells, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, this.cells);
      this.upload('flags', this.tex.flags, gl.RED_INTEGER, gl.UNSIGNED_BYTE, this.flags);
      this.upload('anim', this.tex.anim, gl.RED, gl.FLOAT, this.anim);
      const r = s.boardRect;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(r.x * dpr), Math.floor(H - (r.y + r.h) * dpr), Math.ceil(r.w * dpr), Math.ceil(r.h * dpr));
      const { p, u } = this.board;
      gl.useProgram(p);
      const bind = (unit, tex, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); };
      bind(0, this.tex.cells, u.uCells); bind(1, this.tex.flags, u.uFlags); bind(2, this.tex.anim, u.uAnim); bind(3, this.tex.pal, u.uPal);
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
      gl.uniform3f(u.uBg, BG[0], BG[1], BG[2]);
      gl.uniform1i(u.uStyle, styleIndex(this.style));
      gl.uniform1i(u.uDark, Math.max(0, DARK_MODES.indexOf(this.dark))); gl.uniform1f(u.uDarkK, this.darkK); gl.uniform1i(u.uSymbols, this.showSymbols ? 1 : 0);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // tray panel
      const t = s.trayRect;
      if (t) {
        gl.scissor(0, 0, this.canvas.width, Math.ceil((this.cssH - t.y) * dpr));
        gl.clearColor(PANEL[0], PANEL[1], PANEL[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.disable(gl.SCISSOR_TEST);
    }
    if (this.instCount) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const { p, u } = this.spriteProg;
      gl.useProgram(p);
      gl.uniform2f(u.uRes, this.cssW, this.cssH);
      gl.uniform1f(u.uTime, s.time);
      gl.uniform1i(u.uStyle, styleIndex(this.style));
      gl.uniform1i(u.uDark, Math.max(0, DARK_MODES.indexOf(this.dark))); gl.uniform1f(u.uDarkK, this.darkK); gl.uniform1i(u.uSymbols, this.showSymbols ? 1 : 0);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      gl.bufferData(gl.ARRAY_BUFFER, this.instData.subarray(0, this.instCount * FLOATS), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.instCount);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
  }
}
