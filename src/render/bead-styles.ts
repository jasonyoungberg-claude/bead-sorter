// Bead and cell look for the renderer (GLSL): filled beads in shallow prism holes, and per-color symbols.
// Which colors get a symbol is decided in core/symbols.ts; the symbol id travels in the palette texture's alpha.

import { BEAD_SHAPES } from '../core/settings.ts';
import type { BeadShape } from '../core/settings.ts';

/** The shader's uShape for a bead shape (core/settings.ts BEAD_SHAPES). */
export const shapeIndex = (name: BeadShape) => BEAD_SHAPES.indexOf(name);

/** Shared GLSL: bead shape, symbols and lighting, for the board and the tray/flight sprites. Needs COMMON and uDpr. */
export const STYLE_COMMON = `
uniform int uShape;
const float BEAD_R = 0.38;     // bead size in cell units (inner radius of the shape)
const float HOLE_R = 0.415;    // the hole is a little larger than the bead
const float FUSED_FADE = 0.6;  // how far a placed bead fades toward its plain color
const float DARK_EDGE = 0.3;   // light edges on very dark beads and holes, so black shows on black
const float SYMBOL_STEP = 0.18; // OKLab lightness between a symbol and its bead
// Anti-aliasing: every function takes aa, AA_PX device pixels in its own units (cell or bead units), and shape edges
// ramp over ±aa, so an edge is about one screen pixel wide at any zoom and screen density.
const float AA_PX = 0.6;
// One CSS pixel in the same units, for lines that should look equally thick on every screen (selection rings).
float cssPx(float aa){ return aa / AA_PX * uDpr; }
// smoothstep(e0, e1, x) for a design edge narrower than a pixel: the ramp is widened to ±aa so it never steps.
float soft(float e0, float e1, float x, float aa){ float c = 0.5 * (e0 + e1), h = max(0.5 * (e1 - e0), aa);
  return smoothstep(c - h, c + h, x); }
// Board only: 1 where the light reaches, 0 in a lifted bead's shadow (renderer.ts liftShadow). Shading by the light's
// direction (bevels, hole walls, glints) fades with it, and the board then darkens the shadow by SHADOW_DARK.
float gLit = 1.0;
const float SHADOW_DARK = 0.38;
// How far a shadow moves along the board per unit its bead is above it, away from the light.
const vec2 SHADOW_DIR = -LIGHT.xy / LIGHT.z;
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
// 1 for very dark colors, 0 from mid-dark up: how much the light-edge treatment applies.
float darkness(vec3 c){ return 1.0 - smoothstep(0.04, 0.3, lum(c)); }
float sdOct(vec2 p, float r){ const vec3 k = vec3(-0.9238795325, 0.3826834323, 0.4142135623); p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= 2.0 * min(dot(vec2(-k.x, k.y), p), 0.0) * vec2(-k.x, k.y);
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
float sdBead(vec2 f, float r){
  if (uShape == 1) return sdRBox(f, vec2(r * 0.9), 0.05);
  if (uShape >= 2) return sdOct(f, r * 0.96); // octagon and gem
  return length(f) - r;
}
// Direction in which the shape's distance d grows. The difference is taken over about one pixel, which averages the
// direction across the creases where two sides of a square or octagon bevel meet, so their lighting blends there.
vec2 sdGrad(vec2 f, float r, float d, float aa){
  if (uShape == 0) return f * inversesqrt(max(dot(f, f), 1e-12)); // circle: exact
  float e = max(0.008, 1.6 * aa);
  vec2 g = vec2(sdBead(f + vec2(e, 0.0), r) - d, sdBead(f + vec2(0.0, e), r) - d);
  return length(g) > 1e-6 ? normalize(g) : vec2(0.0);
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
// Symbols: dots and lines of one stroke width, drawn in a unit circle and scaled to fit the bead's flat top.
// Ids are handed out from 0, so the first ones are used most (core/symbols.ts); they were picked and ordered for
// staying apart at 4-6 CSS px, where filled shapes all blur into the same blob.
const float SYM_W = 0.22;   // stroke half-width, in symbol units
const float SYM_DOT = 0.38; // dot radius
// Distance to symbol id 0..16 (screen y points down); w: stroke half-width.
float sdSymbol(vec2 p, int id, float w){
  const float L = 0.78, G = 0.56, D = 0.44, PL = 0.62, PO = 0.46, CW = 0.62, CH = 0.31, CS = 0.1;
  vec2 q = vec2(p.x, -p.y); // y up
  float l = 1e9, t = 1e9;
  if (id == 0) t = length(q);                                                         // dot
  else if (id == 1) l = sdSeg(q, vec2(-L, 0.0), vec2(L, 0.0));                        // dash
  else if (id == 2) l = sdSeg(q, vec2(0.0, -L), vec2(0.0, L));                        // bar
  else if (id == 3 || id == 10) {                                                     // x, plus
    vec2 r = id == 3 ? vec2(q.x + q.y, q.y - q.x) * 0.7071 : q;
    l = min(sdSeg(r, vec2(-L, 0.0), vec2(L, 0.0)), sdSeg(r, vec2(0.0, -L), vec2(0.0, L)));
  } else if (id == 4 || id == 5 || id == 15 || id == 16) {                            // chevrons up, down, left, right
    // Turned so the tip points up, and set a little toward the tip so the open side doesn't make it look off-center.
    vec2 c = id == 4 ? q : id == 5 ? vec2(q.x, -q.y) : id == 15 ? vec2(q.y, -q.x) : vec2(q.y, q.x);
    l = min(sdSeg(c, vec2(-CW, CS - CH), vec2(0.0, CS + CH)), sdSeg(c, vec2(CW, CS - CH), vec2(0.0, CS + CH)));
  } else if (id == 8 || id == 9) {                                                    // equals, pause
    vec2 r = id == 8 ? q : q.yx;
    l = min(sdSeg(r, vec2(-PL, PO), vec2(PL, PO)), sdSeg(r, vec2(-PL, -PO), vec2(PL, -PO)));
  } else if (id == 11) l = sdSeg(q, vec2(-0.55), vec2(0.55));                         // slash
  else if (id == 12) l = sdSeg(q, vec2(-0.55, 0.55), vec2(0.55, -0.55));              // backslash
  else {                                                                              // two dots: 6, 7, 13, 14
    vec2 c = id == 6 ? vec2(G, 0.0) : id == 7 ? vec2(0.0, G) : id == 13 ? vec2(D) : vec2(D, -D);
    t = min(length(q - c), length(q + c));
  }
  return min(l - w, t - max(SYM_DOT, w));
}
// Symbol radius in cell units: 3/4 of the flat top the symbol sits on (gem table, octagon and square centers are
// smaller than the circle's), at most 0.2.
float symbolSize(){ return uShape == 3 ? 0.17 : uShape == 2 ? 0.176 : uShape == 1 ? 0.193 : 0.2; }
// OKLab (Ottosson 2020), for the symbol ink.
vec3 toOklab(vec3 c){
  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 lms = pow(max(vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005))), 0.0), vec3(1.0 / 3.0));
  return vec3(dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 fromOklab(vec3 l){
  vec3 lms = vec3(l.x + 0.3963377774 * l.y + 0.2158037573 * l.z, l.x - 0.1055613458 * l.y - 0.0638541728 * l.z,
    l.x - 0.0894841775 * l.y - 1.2914855480 * l.z);
  lms = lms * lms * lms;
  vec3 c = clamp(vec3(dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010))), 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// The ink: the color's own hue, a fixed lightness step darker (light colors) or lighter (dark ones), so a symbol
// stands out equally on every color, near-black included.
vec3 symbolInk(vec3 c){ vec3 l = toOklab(c); return fromOklab(vec3(l.x > 0.62 ? l.x - SYMBOL_STEP : l.x + SYMBOL_STEP, l.yz * 0.9)); }
// A symbol drawn in the ink of color c, at strength amt. id 255: none.
vec3 withSymbol(vec3 col, vec2 p, int id, vec3 c, float aa, float amt){
  if (id >= 255) return col;
  float size = symbolSize();
  float w = max(SYM_W, 0.6 * cssPx(aa) / size); // strokes stay at least 1.2 CSS px wide when zoomed out
  float d = sdSymbol(p / size, id, w) * size;
  return mix(col, symbolInk(c), amt * smoothstep(aa, -aa, d));
}
// Brightness change of a facet tilted along t (0 = flat, facing the viewer) under the shared light.
float facet(vec2 t){ vec3 L = normalize(LIGHT); return (dot(normalize(vec3(t, 1.0)), L) - L.z) * gLit; }
vec3 lightUp(vec3 c, float s){ return c * (1.0 + 1.2 * s) + vec3(0.18 * max(s, 0.0)); }
// Light on a flat facet tilted along t: brightness change in x, a white glint in y.
vec2 facetLight(vec2 t){
  vec3 n = normalize(vec3(t, 1.0)), h = normalize(normalize(LIGHT) + vec3(0.0, 0.0, 1.0));
  return vec2(facet(t), pow(max(dot(n, h), 0.0), 24.0) * gLit);
}
// The gem bead's top, like a brilliant's crown: a flat table (exactly the bead's color, where the
// symbol sits), a star facet on each table side pointing out to the girdle, and a kite facet at each corner.
// Returns the facets' light (x brightness, y glint) and in z how much of the point is facet rather than table.
vec3 gemTop(vec2 f, float R, float aa){
  const float Q = 0.7853981634, TAN = 0.4142135624, T_STAR = 0.42, T_KITE = 0.8, TABLE = 0.62;
  float k = floor(atan(f.y, f.x) / Q + 0.5);           // nearest side
  vec2 n = vec2(cos(k * Q), sin(k * Q));
  float h = dot(f, n), w = dot(f, vec2(-n.y, n.x));    // across toward the side, and along it
  float rt = TABLE * R, t0 = rt * TAN;
  // Star triangle: table side (rt, ±t0) to the girdle midpoint (R, 0); outside it is the corner's kite.
  float dStar = (t0 * (h - R) + (R - rt) * abs(w)) / length(vec2(t0, R - rt));
  float sw = w < 0.0 ? -1.0 : 1.0;
  vec2 corner = vec2(cos((k + 0.5 * sw) * Q), sin((k + 0.5 * sw) * Q));
  vec2 l = mix(facetLight(n * T_STAR), facetLight(corner * T_KITE), smoothstep(-aa, aa, dStar));
  float crown = smoothstep(-aa, aa, h - rt);
  // A faint line where facets meet, as on a cut stone.
  float lw = 1.04 * cssPx(aa);
  float edge = max(smoothstep(lw, 0.0, abs(h - rt)), smoothstep(lw, 0.0, abs(dStar)) * crown);
  return vec3(l.x * crown - 0.05 * edge, l.y * crown, crown);
}
// A filled bead: flat top in exactly its color, with bevelled edges lit from the top left. The octagon's bevel is
// wider (a flat center of about 64%), and the gem is cut like a brilliant.
vec4 beadShape(vec2 f, float r, vec3 bc, float aa){
  float d = sdBead(f, r);
  float cov = smoothstep(aa, -aa, d);
  if (uShape == 3) {
    vec3 g = gemTop(f, r * 0.96, aa);
    vec3 col = lightUp(bc, g.x) + vec3(0.35 * g.y) * g.z + vec3(0.09 + 0.3 * max(g.x, 0.0)) * g.z * darkness(bc) * DARK_EDGE;
    return vec4(col, cov);
  }
  float bw = uShape == 2 ? 0.13 : 0.085;
  float bev = soft(-bw, -bw + 0.025, d, aa);
  float s = facet(sdGrad(f, r, d, aa) * 0.75 * bev);
  vec3 col = lightUp(bc, s) + vec3(0.09 + 0.3 * max(s, 0.0)) * bev * darkness(bc) * DARK_EDGE;
  return vec4(col, cov);
}
// A loose bead as a sprite (tray, flights, lifted selection), with its drop shadow; premultiplied alpha.
// sel: 0 .. 1, how strongly it shows the selection outline and the small extra lift that goes with it.
// shadow: 0 .. 1, how strong its drop shadow is, and shOff where it sits (renderer.ts sprite()). Lifted and jumping
// beads have none here: the board draws their shadow where it falls (renderer.ts liftShadow). fade: 0 .. 1, how far
// it fades toward its plain color like a placed bead (beadCell's settle), so a placed bead keeps its look in the air.
vec4 beadSprite(vec2 f, vec3 bc, float aa, float sel, int sym, float shadow, vec2 shOff, float fade){
  vec2 off = vec2(0.0, -0.06 * sel);
  float shd = shadow * smoothstep(0.1, -0.08, sdBead(f - shOff, BEAD_R));
  vec4 bb = beadShape(f - off, BEAD_R, bc, aa);
  vec3 col = mix(withSymbol(bb.rgb, f - off, sym, bc, aa, 1.0), bc, FUSED_FADE * fade); float a = bb.a;
  if (sel > 0.0) { float ring = sel * smoothstep(1.28 * cssPx(aa) + 0.014, 0.0, abs(sdBead(f - off, BEAD_R + 0.04))); col = mix(col, vec3(1.0), ring * 0.9); a = max(a, ring * 0.9); }
  return vec4(col * a, a + SHADOW_DARK * shd * (1.0 - a));
}
`;

/** GLSL for the board cells. Needs pal(), palSymbol(), the cell textures and the board's uniforms in scope. */
export const BOARD_STYLED = `
// An empty cell: its edges are exactly the pixel's color, with a shallow prism-shaped hole in the middle.
vec3 prismHole(vec2 f, vec3 tc, float aa, bool want, float pulse, int sym){
  float d = sdBead(f, HOLE_R);
  float inside = smoothstep(aa, -aa, d);
  float wall = soft(-0.07, -0.055, d, aa);
  float s = facet(-sdGrad(f, HOLE_R, d, aa) * 0.7);
  float dk = darkness(tc) * DARK_EDGE;
  vec3 floorCol = mix(tc * 0.86, tc + vec3(0.03), dk);
  floorCol = withSymbol(floorCol, f, sym, tc, aa, 1.0);
  if (want) floorCol = mix(floorCol, vec3(1.0), 0.12 + 0.2 * pulse);
  vec3 wallCol = lightUp(tc, s) + vec3(0.07 + 0.3 * max(s, 0.0)) * dk;
  if (want) wallCol = mix(wallCol, vec3(1.0), 0.25 + 0.3 * pulse);
  return mix(tc, mix(floorCol, wallCol, wall), inside);
}

// A cell holding a bead (no hole shows). The bead sits flush with the cell, so instead of a drop shadow there is
// only a thin seam around it, darker on the side away from the light. settle: 0 = loose, 1 = placed in its own
// hole, faded toward its plain color. sheen: 0..1 while a highlight sweeps across a bead that just fused (else < 0).
// up: how far the bead has hopped up (cells, in f's units), for the shadow it leaves on its hole.
// The cell under a bead that sits in it: the pixel's color with the seam around the bead.
vec3 beadSeat(vec2 f, vec3 tc, float aa){
  float d = sdBead(f, BEAD_R);
  float away = dot(sdGrad(f, BEAD_R, d, 0.0), -normalize(LIGHT.xy));
  float seam = smoothstep(0.028 + 0.8 * cssPx(aa), 0.0, d) * (0.5 + 0.5 * away);
  return tc * (1.0 - 0.4 * seam);
}
vec3 beadCell(vec2 f, vec3 tc, vec3 bc, float aa, float settle, bool sel, int sym, float sheen, float up){
  vec3 col = beadSeat(f, tc, aa);
  if (up > 0.0) col *= 1.0 - 0.5 * min(1.0, up * 14.0) * smoothstep(0.07, -0.05, sdBead(f - vec2(0.02, up + 0.04), BEAD_R));
  vec4 bb = beadShape(f, BEAD_R, bc, aa);
  bb.rgb = withSymbol(bb.rgb, f, sym, bc, aa, 1.0 - settle); // fades out as the bead settles
  col = mix(col, bb.rgb, bb.a);
  if (sel) col = mix(col, vec3(1.0), 0.9 * smoothstep(1.28 * cssPx(aa) + 0.014, 0.0, abs(sdBead(f, BEAD_R + 0.04))));
  col = mix(col, mix(tc, bc, bb.a), FUSED_FADE * settle);
  if (sheen >= 0.0 && sheen <= 1.0) { // a diagonal glint crossing the bead, top left to bottom right
    float x = (f.x + f.y) * 0.7071 - mix(-0.55, 0.55, sheen);
    col = mix(col, vec3(1.0), 0.3 * exp(-x * x / 0.006) * bb.a * sin(3.14159 * sheen));
  }
  return col;
}

// The cell seen from afar: one flat color (the board shows this when zoomed out).
vec3 flatCell(vec3 tc, vec3 bc, bool empty, bool want, bool fused, bool sel, float pulse){
  if (empty) return want ? mix(tc * 0.75, vec3(1.0), 0.2 + 0.2 * pulse) : tc * 0.75;
  if (sel && !fused) return mix(bc, vec3(1.0), 0.3 + 0.15 * pulse);
  return fused ? bc : mix(bc, PLATE, 0.45);
}
// Brightening of a placed bead by the color-complete ripple.
float flashGlow(ivec2 c, uint t, bool fused){
  if (uFlash == 0 || !fused || (uFlash > 0 && int(t) != uFlash)) return 0.0;
  if (uFlashJump && uScale >= uLiftMin) return 0.0; // jumping beads are sprites that carry their own glint
  float d = length(vec2(c) + 0.5 - uFlashP);
  float w = (uFlashR - d) / uFlashW;
  return 0.45 * exp(-w * w * 2.0);
}
// The ripple's hop: 0 before its front reaches a placed bead, then up and back down (0..1..0) as the front moves
// on by two ripple widths, so every bead jumps once as the wave passes.
float flashHop(ivec2 c, uint t, bool fused){
  if (uFlash == 0 || !fused || (uFlash > 0 && int(t) != uFlash)) return 0.0;
  float p = (uFlashR - length(vec2(c) + 0.5 - uFlashP)) / (2.0 * uFlashW);
  return p > 0.0 && p < 1.0 ? sin(3.14159 * p) : 0.0;
}
// How far the close-up look has replaced the flat one at this zoom.
float detail(){ return smoothstep(2.5, 6.0, uScale); }

// lifted: the bead is drawn as a sprite above its hole (play/lift.ts), so the cell shows its empty hole. rise: how far
// that bead is off the board (0..1). The hole (larger than the bead) opens as it starts to rise and closes as it
// lands, so the cell looks just like a seated bead's while the sprite is still down on it.
vec3 styledCell(ivec2 c, vec2 f, float aa, uint t, uint bd, bool sel, bool lifted, float rise, float arr){
  vec3 tc = pal(t);
  bool hidden = uTime < arr;
  bool empty = bd == 0u || hidden || lifted;
  float pulse = 0.5 + 0.5 * sin(uTime * 3.0);
  bool want = (bd == 0u || hidden) && int(t) == uSel;
  bool fused = !empty && bd == t;
  float g = flashGlow(c, t, fused), k = detail();
  vec3 bc = empty ? tc : pal(bd);
  vec3 col, flatCol = flatCell(tc, bc, empty, want, fused, sel, pulse) + g;
  if (k <= 0.0) return flatCol; // zoomed far out: skip the close-up look
  if (empty) {
    col = prismHole(f, tc, aa, want, pulse, palSymbol(t));
    if (lifted && rise < 0.25) col = mix(beadSeat(f, tc, aa), col, smoothstep(0.0, 0.25, rise));
  } else {
    // A landing bead squashes to 0.92 on contact, overshoots a little and rests (core/feel.ts landScale) with a
    // brief glint; one landing in its own hole fades toward its plain color and a highlight sweeps across it. The
    // color-complete ripple (and the win's wave) makes each bead hop and swell a little as it passes.
    float tau = uTime - arr;
    bool landing = arr > 0.0 && tau >= 0.0 && tau < 0.3;
    float hop = flashHop(c, t, fused);
    float sc = (landing ? 1.0 - 0.08 * exp(-tau * 14.0) * cos(tau * 38.0) : 1.0) * (1.0 + 0.12 * hop);
    float settle = fused ? (arr > 0.0 ? smoothstep(0.0, 0.35, tau) : 1.0) : 0.0;
    float sheen = fused && arr > 0.0 ? (tau - 0.06) / 0.3 : -1.0;
    // hop: up 0.07 cells and 12% larger at the top (so it stays in its cell), over a shadow left on the hole
    vec2 fh = (f + vec2(0.0, 0.07 * hop)) / sc;
    col = beadCell(fh, tc, bc, aa / sc, settle, sel && !fused, palSymbol(bd), sheen, 0.07 * hop / sc)
      + g * vec3(1.0, 0.95, 0.85);
    if (landing) col += vec3(0.08) * exp(-tau * 30.0);
  }
  return mix(flatCol, col, k);
}
`;
