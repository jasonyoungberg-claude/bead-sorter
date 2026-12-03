// Bead and cell looks ("styles") for the renderer: GLSL for the filled-bead styles.
// Style 0 ("classic") is drawn by renderer.js itself; this module owns the others.

/** Style names as stored in settings; the index is the shader's uStyle. */
export const BEAD_STYLES = ['classic', 'dome', 'matte', 'hex'];
export const styleIndex = (name) => Math.max(0, BEAD_STYLES.indexOf(name));

/** Shared GLSL: the filled bead shape, used by the board and the tray/flight sprites. Needs COMMON first. */
export const STYLE_COMMON = `
uniform int uStyle;
const float BEAD_R = 0.39;   // bead radius in cell units (a hexagon's inner radius)
const float FUSED_FADE = 0.8; // how far a placed bead fades toward its plain color
float sdHex(vec2 p, float r){ const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p.yx);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
float sdBead(vec2 f, float r){ return uStyle == 3 ? sdHex(f, r * 0.94) : length(f) - r; }
// A filled bead of radius r: shaded by style (1 glossy dome, 2 matte disc with a soft bevel, 3 bevelled hexagon).
vec4 beadShape(vec2 f, float r, vec3 bc, float aa){
  float d = sdBead(f, r);
  float cov = smoothstep(aa, -aa, d);
  const float e = 0.01;
  vec2 g = vec2(sdBead(f + vec2(e, 0.0), r) - d, sdBead(f + vec2(0.0, e), r) - d);
  g = length(g) > 1e-6 ? normalize(g) : vec2(0.0);
  float depth = clamp(-d / r, 0.0, 1.0); // 0 at the edge, 1 at the middle
  vec3 n;
  if (uStyle == 1) { float u = 1.0 - depth; n = normalize(vec3(g * u * 0.9, sqrt(max(1.0 - u * u, 0.0)) + 0.25)); }
  else { float bev = smoothstep(0.32, 0.0, depth); n = normalize(vec3(g * bev * (uStyle == 3 ? 1.1 : 0.8), 1.0)); }
  vec3 L = normalize(LIGHT);
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), uStyle == 1 ? 24.0 : 40.0);
  float shine = uStyle == 1 ? 0.4 : uStyle == 3 ? 0.18 : 0.0;
  vec3 col = bc * (0.52 + 0.62 * diff) + vec3(spec * shine);
  col = mix(col, bc * 0.6, smoothstep(-0.03, 0.0, d) * 0.6); // dark outline so a bead reads on its own color
  return vec4(col, cov);
}
`;

/** GLSL for the board in styles 1..3. Needs pal(), uTime, uSel, uScale and the flash uniforms in scope. */
export const BOARD_STYLED = `
// The empty hole: a dark well in the bead's shape with a rim of the color that belongs there.
vec3 socketCol(vec2 f, vec3 tc, float aa, vec3 plate, bool want, float pulse){
  float d = sdBead(f, BEAD_R + 0.045);
  vec3 rim = tc + vec3(0.1) * (1.0 - smoothstep(0.0, 0.3, dot(tc, vec3(0.299, 0.587, 0.114))));
  if (want) rim = mix(rim, vec3(1.0), 0.25 + 0.45 * pulse);
  vec3 well = mix(PLATE * 0.5, tc, 0.28);
  well *= 1.0 - 0.4 * smoothstep(-0.25, 0.0, sdBead(f - vec2(0.04, 0.06), BEAD_R)); // inner shadow, top left
  vec3 col = mix(plate, rim, smoothstep(aa, -aa, d));
  return mix(col, well, smoothstep(aa, -aa, d + 0.05));
}

// settle: 0 = a loose bead sitting on the socket, 1 = placed in its own hole (faded to its plain color).
vec3 beadCell(vec2 f, vec3 tc, vec3 bc, float aa, vec3 plate, float settle, bool sel, float pulse){
  vec3 under = mix(socketCol(f, tc, aa, plate, false, pulse), bc * 0.92, settle);
  float lift = 1.0 - settle;
  vec2 off = (vec2(-0.01, -0.025) - (sel ? vec2(0.0, 0.05) : vec2(0.0))) * lift;
  float shd = smoothstep(0.08, -0.06, sdBead(f - vec2(0.03, 0.055) * lift, BEAD_R));
  vec3 col = under * (1.0 - (sel ? 0.55 : 0.45) * shd * lift);
  vec4 bb = beadShape(f - off, BEAD_R, bc, aa);
  col = mix(col, bb.rgb, bb.a);
  if (sel) col = mix(col, vec3(1.0), 0.9 * smoothstep(aa * 1.6 + 0.014, 0.0, abs(sdBead(f - off, BEAD_R + 0.04))));
  return mix(col, bc, FUSED_FADE * settle);
}

vec3 styledCell(ivec2 c, vec2 f, float aa, uint t, uint bd, bool sel, float arr){
  vec3 tc = pal(t);
  bool empty = bd == 0u || uTime < arr;
  float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
  bool want = empty && int(t) == uSel;
  vec3 plate = mix(PLATE, tc, 0.2) * (1.0 + 0.05 * clamp(-(f.x + f.y), -1.0, 1.0));
  vec3 col, flatCol;
  if (empty) {
    col = socketCol(f, tc, aa, plate, want, pulse);
    flatCol = mix(PLATE, tc, 0.35);
    if (want) flatCol = mix(flatCol, vec3(1.0), 0.25 + 0.35 * pulse);
  } else {
    vec3 bc = pal(bd);
    bool fused = bd == t;
    // A bead landing in its own hole sinks in and fades over 0.35 s (no squash).
    float settle = fused ? (arr > 0.0 ? smoothstep(0.0, 0.35, uTime - arr) : 1.0) : 0.0;
    col = beadCell(f, tc, bc, aa, plate, settle, sel && !fused, pulse);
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
