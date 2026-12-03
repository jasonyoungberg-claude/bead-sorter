// Bead and cell looks ("styles") for the renderer: GLSL for each style, and the per-color symbol table.
// Style 0 ("classic") is drawn by renderer.js itself; this module owns the others.

/** Style names as stored in settings; the index is the shader's uStyle. */
export const BEAD_STYLES = ['classic', 'pegboard', 'linked', 'reveal', 'symbols'];
export const styleIndex = (name) => Math.max(0, BEAD_STYLES.indexOf(name));

const GLYPHS = 16;
/**
 * Pick a symbol (0..15) for each palette color so that colors that look alike get different symbols.
 * Greedy: each color takes the symbol whose nearest already-assigned color is farthest away.
 * Returns a Uint8Array indexed by 1-based color.
 */
export function assignGlyphs(palette) {
  const n = palette.length / 3, out = new Uint8Array(n + 1);
  if (n > 512) { for (let c = 1; c <= n; c++) out[c] = (c - 1) % GLYPHS; return out; }
  const near = new Float64Array(GLYPHS);
  for (let c = 1; c <= n; c++) {
    near.fill(Infinity);
    const r = palette[c * 3 - 3], g = palette[c * 3 - 2], b = palette[c * 3 - 1];
    for (let d = 1; d < c; d++) {
      const dr = r - palette[d * 3 - 3], dg = g - palette[d * 3 - 2], db = b - palette[d * 3 - 1];
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < near[out[d]]) near[out[d]] = dist;
    }
    let best = 0;
    for (let k = 1; k < GLYPHS; k++) if (near[k] > near[best]) best = k;
    out[c] = best;
  }
  return out;
}

/** Shared GLSL: symbols and bead shapes used by the styled board and the sprites. Needs COMMON first. */
export const STYLE_COMMON = `
uniform int uStyle;
float sdHex(vec2 p, float r){ const vec3 k = vec3(-0.866025404, 0.5, 0.577350269); p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
float sdTri(vec2 p){ const float k = 1.7320508; p.x = abs(p.x) - 1.0; p.y = p.y + 1.0 / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0; p.x -= clamp(p.x, -2.0, 0.0); return -length(p) * sign(p.y); }
float sdStar5(vec2 p, float r, float rf){ const vec2 k1 = vec2(0.809016994, -0.587785252); const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
// Symbol id 0..15 in a unit circle (screen y points down). 8..15 are the hollow versions of 0..7.
float sdGlyph(vec2 p, int id){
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
  if ((id & 8) != 0) d = max(d, -d - 0.26);
  return d;
}
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
// Dark colors lifted a little so their outlines still show on the dark board.
vec3 vis(vec3 c){ return c + vec3(0.12) * (1.0 - smoothstep(0.0, 0.3, lum(c))); }
vec3 inkFor(vec3 bc){ return lum(bc) > 0.55 ? bc * 0.28 : mix(bc, vec3(1.0), 0.78); }
// A loose bead: shaded dome (disc, or ring when hole > 0) of radius ro.
vec4 domeBead(vec2 f, float ro, float hole, vec3 bc, float aa){
  float r = length(f);
  float cov = smoothstep(ro + aa, ro - aa, r);
  if (hole > 0.0) {
    cov *= smoothstep(hole - aa, hole + aa, r);
    float mid = (ro + hole) * 0.5, hw = (ro - hole) * 0.5;
    float u = clamp((r - mid) / hw, -1.0, 1.0);
    vec2 d = r > 1e-4 ? f / r : vec2(0.0);
    vec3 n = normalize(vec3(d * u * 0.95, sqrt(max(1.0 - u * u, 0.0)) + 0.12));
    vec3 L = normalize(LIGHT);
    float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 22.0);
    return vec4(bc * (0.45 + 0.68 * max(dot(n, L), 0.0)) + vec3(spec * 0.38), cov);
  }
  float u = clamp(r / ro, 0.0, 1.0);
  vec3 n = normalize(vec3(f / ro * 0.85, sqrt(max(1.0 - u * u, 0.0)) + 0.35));
  vec3 L = normalize(LIGHT);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 26.0);
  return vec4(bc * (0.5 + 0.6 * max(dot(n, L), 0.0)) + vec3(spec * 0.32), cov);
}
// A bead that has settled: flat face, soft bevel lit from the top left, no shine.
vec4 flatDisc(vec2 f, float ro, vec3 bc, float aa){
  float r = length(f);
  float cov = smoothstep(ro + aa, ro - aa, r);
  float bev = smoothstep(ro - 0.075, ro, r);
  float side = r > 1e-4 ? dot(f / r, vec2(-0.7071)) : 0.0;
  vec3 col = bc * (1.0 + bev * (0.2 * side - 0.08)) * (1.0 + 0.04 * clamp(-(f.x + f.y) * 2.0, -1.0, 1.0)) + bev * 0.05 * side;
  return vec4(col, cov);
}
`;

/** GLSL for the board in styles 1..4. Needs pal(), palGlyph(), uCells, uAnim, uSize, uTime, uSel in scope. */
export const BOARD_STYLED = `
bool fusedAt(ivec2 n, uint col){
  if (n.x < 0 || n.y < 0 || n.x >= uSize.x || n.y >= uSize.y) return false;
  uvec4 q = texelFetch(uCells, n, 0);
  return (q.r | (q.g << 8u)) == col && (q.b | (q.a << 8u)) == col && texelFetch(uAnim, n, 0).r <= uTime;
}
float sdCapsule(vec2 p, vec2 b, float r){ float h = clamp(dot(p, b) / dot(b, b), 0.0, 1.0); return length(p - b * h) - r; }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// Linked style: a fused bead joined to its fused same-color neighbours (left, right, up, down).
float sdLinked(vec2 f, bvec4 nb){
  float d = length(f) - 0.39;
  if (nb.x) d = smin(d, sdCapsule(f, vec2(1.0, 0.0), 0.2), 0.12);
  if (nb.y) d = smin(d, sdCapsule(f, vec2(-1.0, 0.0), 0.2), 0.12);
  if (nb.z) d = smin(d, sdCapsule(f, vec2(0.0, 1.0), 0.2), 0.12);
  if (nb.w) d = smin(d, sdCapsule(f, vec2(0.0, -1.0), 0.2), 0.12);
  return d;
}
vec3 glyphInto(vec3 col, vec2 p, int id, vec3 ink, float aa, float amt){
  float d = sdGlyph(p / 0.165, id) * 0.165;
  return mix(col, ink, amt * smoothstep(aa, -aa, d));
}

// The empty hole of a cell (also what shows around a loose bead).
vec3 socketCol(vec2 f, vec3 tc, float aa, vec3 plate, bool want, float pulse, int glyph){
  float r = length(f);
  if (uStyle == 3) {
    // Reveal: dark hole with a thin ring of the target color.
    vec3 hole = PLATE * 0.55;
    hole *= 1.0 - 0.35 * smoothstep(0.12, 0.4, length(f - vec2(0.04, 0.06)));
    float ring = smoothstep(0.035 + aa, 0.035 - aa, abs(r - 0.415));
    vec3 col = mix(plate, hole, smoothstep(0.43 + aa, 0.43 - aa, r));
    vec3 rc = want ? mix(tc, vec3(1.0), 0.25 + 0.45 * pulse) : vis(tc);
    return mix(col, rc, ring * (want ? 1.0 : 0.9));
  }
  if (uStyle == 2) {
    vec3 col = holeCol(f, tc, aa, plate, 0.7);
    if (want) col = mix(col, vec3(1.0), smoothstep(0.05 + aa, 0.0, abs(r - 0.3)) * (0.35 + 0.5 * pulse));
    return col;
  }
  // Pegboard and symbols: a collar of the target color around a dark well.
  vec3 collar = vis(tc) * (0.92 + 0.12 * clamp(-(f.x + f.y) * 2.0, -1.0, 1.0));
  float inner = smoothstep(0.3 + aa, 0.3 - aa, r);
  float outer = smoothstep(0.455 + aa, 0.455 - aa, r);
  vec3 well = mix(PLATE * 0.45, tc, 0.22);
  well *= 1.0 - 0.45 * smoothstep(0.1, 0.32, length(f - vec2(0.045, 0.07)));
  if (uStyle == 4) well = glyphInto(well, f, glyph, mix(tc, vec3(1.0), 0.15), aa, 1.0);
  if (want) collar = mix(collar, vec3(1.0), 0.2 + 0.45 * pulse);
  vec3 col = mix(plate, collar, outer);
  col = mix(col, collar * 0.6, smoothstep(0.3, 0.33, r) * smoothstep(0.37, 0.33, r) * outer); // inner lip shadow
  return mix(col, well, inner);
}

// A loose (wrong) bead lifted above the socket, with its drop shadow. lift 0 = resting on the socket.
vec3 looseOver(vec3 col, vec2 f, vec3 bc, float aa, float lift, bool sel, int glyph){
  vec2 up = vec2(-0.012, -0.03) - (sel ? vec2(0.0, 0.05) : vec2(0.0));
  vec2 off = up * lift;
  float ro = uStyle == 1 || uStyle == 4 ? 0.315 : 0.37;
  float shd = smoothstep(ro + 0.1, ro - 0.06, length(f - vec2(0.03, 0.055) * lift));
  col *= 1.0 - (sel ? 0.55 : 0.42) * shd * min(lift, 1.0);
  vec4 bb = uStyle == 4 ? domeBead(f - off, ro, 0.0, bc, aa) : domeBead(f - off, ro, ro * 0.33, bc, aa);
  col = mix(col, bb.rgb, bb.a);
  if (uStyle == 4) col = glyphInto(col, f - off, glyph, inkFor(bc), aa, 0.85 * bb.a);
  if (sel) col = mix(col, vec3(1.0), 0.9 * smoothstep(aa * 1.6 + 0.014, 0.0, abs(length(f - off) - ro - 0.035)));
  return col;
}

// A bead fused into its own hole.
vec3 fusedCol(vec3 col, vec2 f, vec3 bc, float aa, ivec2 c, uint t){
  if (uStyle == 2) {
    bvec4 nb = bvec4(fusedAt(c + ivec2(1, 0), t), fusedAt(c + ivec2(-1, 0), t), fusedAt(c + ivec2(0, 1), t), fusedAt(c + ivec2(0, -1), t));
    float d = sdLinked(f, nb);
    const float e = 0.012;
    vec2 g = vec2(sdLinked(f + vec2(e, 0.0), nb) - d, sdLinked(f + vec2(0.0, e), nb) - d);
    g = length(g) > 1e-6 ? normalize(g) : vec2(0.0);
    float bev = smoothstep(-0.08, 0.0, d);
    float lit = dot(g, vec2(-0.7071));
    vec3 bcol = bc * (1.0 + bev * (0.22 * lit - 0.06)) + bev * 0.05 * lit;
    float hole = smoothstep(0.075 + aa, 0.075 - aa, length(f));
    bcol = mix(bcol, bc * 0.55, hole);
    return mix(col, bcol, smoothstep(aa, -aa, d));
  }
  vec4 disc = flatDisc(f, uStyle == 3 ? 0.42 : 0.455, bc, aa);
  return mix(col, disc.rgb, disc.a);
}

vec3 styledCell(ivec2 c, vec2 f, float aa, uint t, uint bd, bool sel, float arr){
  vec3 tc = pal(t);
  bool hidden = uTime < arr;
  bool empty = bd == 0u || hidden;
  float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
  bool want = empty && int(t) == uSel;
  bool fused = !empty && bd == t;
  float side = clamp(-(f.x + f.y), -1.0, 1.0);
  vec3 plate = uStyle == 3 ? (fused ? mix(PLATE, tc, 0.88) : PLATE * 1.1) : mix(PLATE, tc, uStyle == 2 ? 0.4 : 0.2);
  plate *= 1.0 + 0.05 * side;
  int tg = palGlyph(t);
  vec3 col, flatCol;
  if (empty) {
    col = socketCol(f, tc, aa, plate, want, pulse, tg);
    flatCol = mix(PLATE, tc, 0.35);
    if (want) flatCol = mix(flatCol, vec3(1.0), 0.25 + 0.35 * pulse);
  } else {
    vec3 bc = pal(bd);
    int bg = palGlyph(bd);
    float age = arr > 0.0 ? uTime - arr : 1e3;
    if (fused) {
      col = fusedCol(plate, f, bc, aa, c, t);
      flatCol = bc;
      if (age < 0.3) {
        // Settle: the bead lands loose and sinks into its hole (no squash).
        float k = smoothstep(0.0, 0.3, age);
        vec3 platePre = uStyle == 3 ? PLATE * 1.1 * (1.0 + 0.05 * side) : plate;
        vec3 loose = looseOver(socketCol(f, tc, aa, platePre, false, pulse, tg), f, bc, aa, 1.0 - k, false, bg);
        col = mix(loose, col, k);
      }
    } else {
      col = looseOver(socketCol(f, tc, aa, plate, false, pulse, tg), f, bc, aa, 1.0, sel, bg);
      flatCol = mix(bc, PLATE, 0.45);
      if (sel) flatCol = mix(bc, vec3(1.0), 0.3 + 0.3 * pulse);
    }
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
