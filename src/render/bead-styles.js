// Bead and cell look for the renderer (GLSL): filled beads in shallow prism holes, and per-color symbols.
// Which colors get a symbol is decided in core/symbols.js; the symbol id travels in the palette texture's alpha.

/** Bead shapes as stored in settings; the index is the shader's uShape. */
export const BEAD_SHAPES = ['circle', 'square', 'octagon', 'gem'];
export const shapeIndex = (name) => Math.max(0, BEAD_SHAPES.indexOf(name));

/** Shared GLSL: bead shape, symbols and lighting, for the board and the tray/flight sprites. Needs COMMON and uDpr. */
export const STYLE_COMMON = `
uniform int uShape;
const float BEAD_R = 0.38;     // bead size in cell units (inner radius of the shape)
const float HOLE_R = 0.415;    // the hole is a little larger than the bead
const float FUSED_FADE = 0.6;  // how far a placed bead fades toward its plain color
const float DARK_EDGE = 0.3;   // light edges on very dark beads and holes, so black shows on black
const float SYMBOL_INK = 0.55; // how strongly a symbol stands out from its bead
// Anti-aliasing: every function takes aa, AA_PX device pixels in its own units (cell or bead units), and shape edges
// ramp over ±aa, so an edge is about one screen pixel wide at any zoom and screen density.
const float AA_PX = 0.6;
// One CSS pixel in the same units, for lines that should look equally thick on every screen (selection rings).
float cssPx(float aa){ return aa / AA_PX * uDpr; }
// smoothstep(e0, e1, x) for a design edge narrower than a pixel: the ramp is widened to ±aa so it never steps.
float soft(float e0, float e1, float x, float aa){ float c = 0.5 * (e0 + e1), h = max(0.5 * (e1 - e0), aa);
  return smoothstep(c - h, c + h, x); }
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
float sdHex(vec2 p, float r){ const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
float sdTri(vec2 p){ const float k = 1.7320508; p.x = abs(p.x) - 1.0; p.y = p.y + 1.0 / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0; p.x -= clamp(p.x, -2.0, 0.0); return -length(p) * sign(p.y); }
float sdStar5(vec2 p, float r, float rf){ const vec2 k1 = vec2(0.809016994, -0.587785252); const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
// Symbol id 0..15 in a unit circle (screen y points down); 8..15 are the hollow versions of 0..7.
float sdSymbol(vec2 p, int id){
  int s = id & 7; float d;
  vec2 q = vec2(p.x, -p.y);
  if (s == 0) d = length(p) - 0.78;
  else if (s == 1) d = sdRBox(p, vec2(0.66), 0.08);
  else if (s == 2) d = sdTri((q + vec2(0.0, 0.18)) / 0.98) * 0.98;
  else if (s == 3) d = (abs(p.x) + abs(p.y) - 0.92) * 0.7071;
  else if (s == 4) d = min(sdRBox(p, vec2(0.86, 0.27), 0.05), sdRBox(p, vec2(0.27, 0.86), 0.05));
  else if (s == 5) { vec2 r = vec2(p.x + p.y, p.y - p.x) * 0.7071; d = min(sdRBox(r, vec2(0.92, 0.25), 0.05), sdRBox(r, vec2(0.25, 0.92), 0.05)); }
  else if (s == 6) d = sdStar5(q + vec2(0.0, 0.06), 0.95, 0.45);
  else d = sdHex(p, 0.74);
  if ((id & 8) != 0) d = max(d, -d - 0.28);
  return d;
}
// A symbol drawn in a darker (or, on dark colors, lighter) shade of the color itself. id 255: none.
vec3 withSymbol(vec3 col, vec2 p, int id, vec3 c, float aa, float amt){
  if (id >= 255) return col;
  const float size = 0.15;
  float d = sdSymbol(p / size, id) * size;
  vec3 ink = lum(c) > 0.42 ? c * 0.5 : mix(c, vec3(1.0), 0.45);
  return mix(col, ink, SYMBOL_INK * amt * smoothstep(aa, -aa, d));
}
// Brightness change of a facet tilted along t (0 = flat, facing the viewer) under the shared light.
float facet(vec2 t){ vec3 L = normalize(LIGHT); return dot(normalize(vec3(t, 1.0)), L) - L.z; }
vec3 lightUp(vec3 c, float s){ return c * (1.0 + 1.2 * s) + vec3(0.18 * max(s, 0.0)); }
// Light on a flat facet tilted along t: brightness change in x, a white glint in y.
vec2 facetLight(vec2 t){
  vec3 n = normalize(vec3(t, 1.0)), h = normalize(normalize(LIGHT) + vec3(0.0, 0.0, 1.0));
  return vec2(facet(t), pow(max(dot(n, h), 0.0), 24.0));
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
vec4 beadSprite(vec2 f, vec3 bc, float aa, bool sel, int sym){
  vec2 off = sel ? vec2(0.0, -0.06) : vec2(0.0);
  float shd = smoothstep(0.1, -0.08, sdBead(f - vec2(0.03, 0.07), BEAD_R));
  vec4 bb = beadShape(f - off, BEAD_R, bc, aa);
  vec3 col = withSymbol(bb.rgb, f - off, sym, bc, aa, 1.0); float a = bb.a;
  if (sel) { float ring = smoothstep(1.28 * cssPx(aa) + 0.014, 0.0, abs(sdBead(f - off, BEAD_R + 0.04))); col = mix(col, vec3(1.0), ring * 0.9); a = max(a, ring * 0.9); }
  return vec4(col * a, a + 0.38 * shd * (1.0 - a));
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
// hole, faded toward its plain color.
vec3 beadCell(vec2 f, vec3 tc, vec3 bc, float aa, float settle, bool sel, int sym){
  float d = sdBead(f, BEAD_R);
  float away = dot(sdGrad(f, BEAD_R, d, 0.0), -normalize(LIGHT.xy));
  float seam = smoothstep(0.028 + 0.8 * cssPx(aa), 0.0, d) * (0.5 + 0.5 * away);
  vec3 col = tc * (1.0 - 0.4 * seam);
  vec4 bb = beadShape(f, BEAD_R, bc, aa);
  bb.rgb = withSymbol(bb.rgb, f, sym, bc, aa, 1.0 - settle); // fades out as the bead settles
  col = mix(col, bb.rgb, bb.a);
  if (sel) col = mix(col, vec3(1.0), 0.9 * smoothstep(1.28 * cssPx(aa) + 0.014, 0.0, abs(sdBead(f, BEAD_R + 0.04))));
  return mix(col, mix(tc, bc, bb.a), FUSED_FADE * settle);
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
  float d = length(vec2(c) + 0.5 - uFlashP);
  float w = (uFlashR - d) / uFlashW;
  return 0.4 * exp(-w * w * 2.0);
}
// How far the close-up look has replaced the flat one at this zoom.
float detail(){ return smoothstep(2.5, 6.0, uScale); }

// lifted: the bead is drawn as a sprite above its hole (play/lift.js), so the cell shows its empty hole.
vec3 styledCell(ivec2 c, vec2 f, float aa, uint t, uint bd, bool sel, bool lifted, float arr){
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
  } else {
    // A bead landing in its own hole fades toward its plain color over 0.35 s (no squash).
    float settle = fused ? (arr > 0.0 ? smoothstep(0.0, 0.35, uTime - arr) : 1.0) : 0.0;
    col = beadCell(f, tc, bc, aa, settle, sel && !fused, palSymbol(bd)) + g * vec3(1.0, 0.97, 0.9);
  }
  return mix(flatCol, col, k);
}

// The color a cell shows along its border (the background for gaps and outside the board): its pixel color, or
// its flat color when zoomed out. Neighbors blend it in across the shared edge. Kept cheap: no shape is evaluated,
// and the selection and animation flags are left out (they would only tint a one-pixel blend).
vec3 edgeCol(ivec2 c){
  if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, uSize))) return uBg;
  uvec4 cell = texelFetch(uCells, c, 0);
  uint t = cell.r | (cell.g << 8u);
  if (t == 0u) return uBg;
  vec3 tc = pal(t);
  float k = detail();
  if (k >= 1.0 && uFlash == 0) return tc; // close up, every cell's border is its pixel color
  uint bd = cell.b | (cell.a << 8u);
  bool fused = bd == t;
  bool empty = bd == 0u;
  float pulse = 0.5 + 0.5 * sin(uTime * 3.0);
  vec3 flatCol = flatCell(tc, empty ? tc : pal(bd), empty, empty && int(t) == uSel, fused, false, pulse);
  return mix(flatCol, tc, k) + flashGlow(c, t, fused);
}
`;
