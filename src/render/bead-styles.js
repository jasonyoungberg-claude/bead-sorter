// Bead and cell looks ("styles") for the renderer: GLSL for the filled-bead styles.
// Style 0 ("classic") is drawn by renderer.js itself; this module owns the others.

/** Style names as stored in settings; the index is the shader's uStyle. */
export const BEAD_STYLES = ['classic', 'circle', 'square', 'octagon'];
export const styleIndex = (name) => Math.max(0, BEAD_STYLES.indexOf(name));
/** How dark colors are drawn (uDark): 0 plain, 1 light edges on dark beads and holes, 2 black lifted to charcoal. */
export const DARK_MODES = ['plain', 'edges', 'lift'];

/** Shared GLSL: the filled bead shape, used by the board and the tray/flight sprites. Needs COMMON first. */
export const STYLE_COMMON = `
uniform int uStyle;
uniform int uDark;
uniform float uDarkK; // strength of the dark-color treatment, 0..1
const float BEAD_R = 0.38;    // bead size in cell units (inner radius of the shape)
const float HOLE_R = 0.415;   // the hole is a little larger than the bead
const float FUSED_FADE = 0.6; // how far a placed bead fades toward its plain color
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
// 1 for very dark colors, 0 from mid-dark up: how much the dark-color treatment applies.
float darkness(vec3 c){ return 1.0 - smoothstep(0.04, 0.3, lum(c)); }
// Colors as shown: in "lift" mode near-black is raised to charcoal so shading can show on it.
vec3 shown(vec3 c){ return uDark == 2 ? c + vec3(0.1 * uDarkK) * (1.0 - smoothstep(0.0, 0.25, lum(c))) : c; }
float sdOct(vec2 p, float r){ const vec3 k = vec3(-0.9238795325, 0.3826834323, 0.4142135623); p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= 2.0 * min(dot(vec2(-k.x, k.y), p), 0.0) * vec2(-k.x, k.y);
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
float sdBead(vec2 f, float r){
  if (uStyle == 2) return sdRBox(f, vec2(r * 0.9), 0.05);
  if (uStyle == 3) return sdOct(f, r * 0.96);
  return length(f) - r;
}
vec2 sdGrad(vec2 f, float r, float d){
  const float e = 0.008;
  vec2 g = vec2(sdBead(f + vec2(e, 0.0), r) - d, sdBead(f + vec2(0.0, e), r) - d);
  return length(g) > 1e-6 ? normalize(g) : vec2(0.0);
}
// Brightness change of a facet tilted along t (0 = flat, facing the viewer) under the shared light.
float facet(vec2 t){ vec3 L = normalize(LIGHT); return dot(normalize(vec3(t, 1.0)), L) - L.z; }
vec3 lightUp(vec3 c, float s){ return c * (1.0 + 1.2 * s) + vec3(0.18 * max(s, 0.0)); }
// A filled bead: flat top in exactly its color, with bevelled edges lit from the top left.
vec4 beadShape(vec2 f, float r, vec3 bc, float aa){
  float d = sdBead(f, r);
  float cov = smoothstep(aa, -aa, d);
  float bev = smoothstep(-0.085, -0.06, d);
  float s = facet(sdGrad(f, r, d) * 0.75 * bev);
  vec3 col = lightUp(bc, s);
  if (uDark == 1) col += vec3(0.09 + 0.3 * max(s, 0.0)) * bev * darkness(bc) * uDarkK;
  return vec4(col, cov);
}
`;

/** GLSL for the board in styles 1..3. Needs pal(), uTime, uSel, uScale and the flash uniforms in scope. */
export const BOARD_STYLED = `
// The cell: its edges are exactly the pixel's color, with a shallow prism-shaped hole in the middle.
vec3 prismHole(vec2 f, vec3 tc, float aa, bool want, float pulse){
  float d = sdBead(f, HOLE_R);
  float inside = smoothstep(aa, -aa, d);
  float wall = smoothstep(-0.07, -0.055, d);
  float s = facet(-sdGrad(f, HOLE_R, d) * 0.7);
  vec3 floorCol = tc * 0.86;
  if (uDark == 1) floorCol = mix(floorCol, tc + vec3(0.03), darkness(tc) * uDarkK);
  if (want) floorCol = mix(floorCol, vec3(1.0), 0.15 + 0.3 * pulse);
  vec3 wallCol = lightUp(tc, s);
  if (uDark == 1) wallCol += vec3(0.07 + 0.3 * max(s, 0.0)) * darkness(tc) * uDarkK;
  if (want) wallCol = mix(wallCol, vec3(1.0), 0.3 + 0.4 * pulse);
  return mix(tc, mix(floorCol, wallCol, wall), inside);
}

// settle: 0 = a loose bead sitting above the hole, 1 = placed in its own hole (faded toward its plain color).
vec3 beadCell(vec2 f, vec3 tc, vec3 bc, float aa, float settle, bool sel){
  float lift = 1.0 - settle;
  vec3 col = tc; // a cell with a bead in it shows no hole
  vec2 off = (vec2(-0.012, -0.03) - (sel ? vec2(0.0, 0.05) : vec2(0.0))) * lift;
  float shd = smoothstep(0.07, -0.07, sdBead(f - vec2(0.03, 0.06) * lift, BEAD_R));
  col *= 1.0 - (sel ? 0.55 : 0.42) * shd * lift;
  vec4 bb = beadShape(f - off, BEAD_R, bc, aa);
  col = mix(col, bb.rgb, bb.a);
  if (sel) col = mix(col, vec3(1.0), 0.9 * smoothstep(aa * 1.6 + 0.014, 0.0, abs(sdBead(f - off, BEAD_R + 0.04))));
  return mix(col, mix(tc, bc, bb.a), FUSED_FADE * settle);
}

vec3 styledCell(ivec2 c, vec2 f, float aa, uint t, uint bd, bool sel, float arr){
  vec3 tc = shown(pal(t));
  bool empty = bd == 0u || uTime < arr;
  float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
  bool want = empty && int(t) == uSel;
  vec3 col, flatCol;
  if (empty) {
    col = prismHole(f, tc, aa, want, pulse);
    flatCol = tc * 0.75;
    if (want) flatCol = mix(flatCol, vec3(1.0), 0.25 + 0.35 * pulse);
  } else {
    vec3 bc = shown(pal(bd));
    bool fused = bd == t;
    // A bead landing in its own hole sinks in and fades over 0.35 s (no squash).
    float settle = fused ? (arr > 0.0 ? smoothstep(0.0, 0.35, uTime - arr) : 1.0) : 0.0;
    col = beadCell(f, tc, bc, aa, settle, sel && !fused);
    flatCol = fused ? bc : mix(bc, PLATE, 0.45);
    if (sel && !fused) flatCol = mix(bc, vec3(1.0), 0.3 + 0.3 * pulse);
    if (uFlash != 0 && fused && (uFlash < 0 || int(t) == uFlash)) {
      float d = length(vec2(c) + 0.5 - uFlashP);
      float w = (uFlashR - d) / uFlashW;
      float g = exp(-w * w * 2.0);
      col += g * 0.4 * vec3(1.0, 0.97, 0.9);
      flatCol += g * 0.4;
    }
  }
  return mix(flatCol, col, smoothstep(2.5, 6.0, uScale));
}
`;
