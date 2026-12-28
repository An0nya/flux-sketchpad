/* LAMP-CONE-MIST: the lit cone of air under each street lamp, GPU drive view only (option lampCone 'on').
   Off (lampCone not 'on') or clear air (sigma 0): draw() returns before it touches anything, so frames stay byte-identical.

   Physics (single scattering, homogeneous medium, labelled assumptions):
     in-scatter radiance along the eye ray = integral over s of
        sigma * p(cos) * I(gamma, phi) / max(r^2, rMin^2) * exp(-sigma r) * exp(-sigma s) * ds * tint
     r = distance lamp -> point, s = distance eye -> point, I = the shared distribution table (js/lamp-dist.js, cd per 1000 lamp lm) x lamp lm / 1000.
     - sigma = D.sigmaOf(look) = 3.912 / visibility (m), the same extinction the fog and the air beam use (drive-three-shaders.js:35). Clear air: 0, pass off.
     - albedo 1 (scattering = extinction). ASSUMPTION.
     - p = Henyey-Greenstein, g = 0.6. ASSUMPTION (the owner's value). The air beam uses a forward+back mix (gFwd 0.7, gBack -0.4, D.SCAT); not the same.
     - rMin = D.SCAT.rMin (the lamp's own size, as the air beam uses).
   Geometry (the cone is the table's own shape, not a separate surface):
     - the ray is clipped to the slab 0 <= z <= lamp height: the road plane below, the lamp's horizontal above (no light above the lamp's horizontal).
     - inside the slab the ray is sampled at LAMP_CONE_STEPS equiangular midpoints about the lamp (see the shader). The table is zero beyond the cutoff (edge 85 deg sodium, 80 deg LED),
       so points outside the cone add nothing. The cone's outer edge is therefore soft by construction (the table's own fall-off).
   Scene-depth limit (CD, pass frames): each eye ray's march ends at min(far limit, distance to the scene surface at that pixel), so a lamp behind a crest of the road adds no cone light in front of the crest.
     The ground pass draws into `target`, which also holds the depth texture it must read (a feedback loop if it sampled that while drawing into it). So on a pass frame the scene depth is first BLITTED
     (gl.blitFramebuffer, depth bit) into a second depth texture, and the cone, drawn straight into `target` as before (same additive blend), reads the copy. Depth convention: the pass ribbon writes
     gl_FragDepth = min(.99999, t / 5000), t = the metres from the (world) eye to the surface (drive-touge-three.js), the same eye and the same unit ray this shader marches (s is metres along the unit
     ray), so tScene = depth * OBJ_DEPTH_RANGE needs no projection inverse. A flat frame writes no depth (the ground quad has depthWrite false, the target's depth stays at its clear value 1 = 5000 m,
     beyond the 300 m march), so the limit cannot change a flat frame; flat frames keep the old shader and draw (no blit, no cost). Test switch lampConeDepth('off'|'on'|'auto') (drive-three.js):
     auto = pass frames only (default); on forces the depth path on flat frames (the test uses it to prove the flat frame is the same); off = the pre-CD frame.
   Not done (see report): analytic ray-cone chord.
   Units: the target is cd/m^2-scale (headlamp emit I/(pi r^2) in drive-scenes.js is cd/m^2; inference, not checked against a photometric measurement). Tuning values are the owner's to judge by eye. */
import * as T from '../vendor/three/three.module.min.js';
import { LAMP_DIST, kindOfLamp, GAMMA, signalDist } from './lamp-dist.js';
import { fogLightOn } from './drive-three-foglight.js';
import { apsfTable, apsfWeight, apsfQ, APSF_NU, APSF_NV, APSF_TH_MAX } from './apsf.js';
// The street-lamp list, lumens and tints (moved here from the removed lamp-halo sprite, Brief U; the cone is their only reader).
// sodium lamp flux 9000 lm: verified (Philips SON-T 100 W datasheet). LED lamp 55 W at 75 lm/W = 4125 lm (LA County equivalency row, verified).
// tints: sodium 2000 K, LED 4000 K via RF.CCT.cctToRGB (chromaticity only, normalised to luminance 1).
const RF_ = globalThis.RF;
export const SODIUM_LM = 9000, LED_LM = 55 * 75;
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
function tintOf(K, fallback) {
  let c = null;
  try { c = globalThis.RF && RF.CCT && RF.CCT.cctToRGB ? RF.CCT.cctToRGB(K, 0) : null; } catch (e) { c = null; }
  if (!c || !(lum(c) > 0)) c = fallback;
  const Y = lum(c); return c.map((v) => Math.max(0, v) / Y);
}
export const SODIUM_TINT = () => tintOf(2000, [1, 0.5, 0.14]);
export const LED_TINT = () => tintOf(4000, [1, 0.94, 0.86]);
// The lamp list: street-lamp heads (drive-anim.js ~562 'ell', mat lamp-head) and lit signal discs (drive-scenes.js signal(), emit non-null). The cone uses the street heads only.
// B11 A3: lampsOf is called 2-3x per frame (cone pass + signalConeLamps) plus per sigLampByPos query over the same
// world.objects, so the list is cached per objects array (WeakMap). Cached entries keep a live `src` reference and
// expose emit/st through getters, so signal state flips still read live; only the array identity gates the cache.
const lampsCache = new WeakMap();
export function lampsOf(objects) {
  if (!objects) return [];
  const hit = lampsCache.get(objects);
  if (hit) return hit;
  const out = [], seen = new Set();
  for (const ob of objects) {
    if (!ob || !ob.emit) continue;
    if (ob.cls === 'street-lamp' && ob.mat === 'lamp-head') {
      // murchison (cone 2x fix, probe murchison-20261103-104935-697b): catalogue #1's emissive lens (drive-anim.js:959, behind detailedModels, default ON)
      // sits at the SAME x/y as the original head, so each physical luminaire entered this list twice and the cone summed both (cScale is kind-based,
      // the shader adds per entry) -> exactly 2x the intended mist brightness on default flat/tile scenes. Keep the FIRST entry = the original head =
      // the pin-era lamp (objects are ordered original-then-lens). detailedModels off -> no pairs, list unchanged; signals (other branch) and the pass
      // world (no catalogue there) unaffected; the lens VISUAL is untouched because rendering does not read this list.
      const key = ob.x + ',' + ob.y;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ x: ob.x, y: ob.y, z: ob.z, kind: 'street', src: ob, get emit() { return ob.emit; }, street: ob.street || null });
    }
    else if (ob.cls === 'signal' && ob.k === 'disc') out.push({ x: ob.x, y: ob.y, z: ob.z, kind: 'signal', src: ob, get emit() { return ob.emit; }, get st() { return [ob.nx || 0, ob.ny || 0]; } });   // frenchie (signalConesOn): the face normal is the cone axis slot
  }
  lampsCache.set(objects, out);
  return out;
}
const D = globalThis.RF.Drive;
export const LAMP_CONE_MAX = 8, LAMP_CONE_STEPS = 8, LAMP_CONE_G = 0.6, LAMP_CONE_SMAX = 300;   // lamps, steps per lamp, HG g, far limit (m)
// frenchie (signalConesOn): the lit signal lamps of a frame's objects (pure — node-testable), nearest-first is done by the caller.
export function signalConeLamps(objects, on) {
  if (!on) return [];
  return lampsOf(objects).filter((L) => L.kind === 'signal' && L.emit && L.st);
}
// LAMP-CONE-OBJECTS: cone-only profile. The table is multiplied by exp(-(gamma/CONE_W_G)^CONE_W_P) per gamma row, on a COPY (the shared
// table in lamp-dist.js is untouched: the sprite and the road light read it). Effect on class III sodium: peak moves 65 -> 40 deg from nadir,
// value at 80 deg is about 10 percent of that peak, zero at 85 (the table's own cutoff), and a flux-normalising factor k (about 1.56) keeps the
// solid-angle total unchanged. TUNING, owner's call by eye.
export const CONE_W_G = 70, CONE_W_P = 4;
// Object depth: drive-three-objects.js and drive-three-models.js write gl_FragDepth = min(0.99999, t / 5000), t = ray distance (metres).
export const OBJ_DEPTH_RANGE = 5000;
export const PASS_HEAD_Z = 6.9;
// SIGFIX (11-29): signal cones. Before: on a flat frame the signal's height band ran from its head to its head (zero thick: nothing drew),
// and its intensity was 0.3 cd on axis (signal table peak 0.026 x mx / 1000). Now the band runs from the road to SIG_CEIL_UP above the head
// (a signal shines sideways, so its beam sits on both sides of the head), the table is mirrored above the head, and the on-axis peak is SIG_PEAK_CD.
// Signals draw with their own shader variant (FRAG_SIG), so the street lamp shader text, and its frame, stay byte-identical.
export const SIG_CEIL_UP = 10;   // metres; the beam's 15 deg half angle reaches 10 m up about 37 m out
export const SIG_PEAK_CD = 600;   // ASSUMPTION: LED 300 mm signal heads are a few hundred cd on axis (ITE minimum ~400 cd red); one value for all colours   // drive-touge.js: the lamp-head ellipsoid's z before lift()
export const sigCd = (L) => (L && L.src && L.src.sigCd) || SIG_PEAK_CD;   // ERAS (option signalLamps): a lens that states its own candela, else the fixed value
const TAB_LEN = 480;   // 475 values (19 gamma x 25 phi) packed 4 per vec4: 120 uniform vectors, the same packing as the road table (drive-three-shaders.js:20)

const VERT = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG_BASE = `
uniform vec2 size; uniform float tanH; uniform int nLamp; uniform vec3 eyeP;
uniform float sigma, rMin, gHG, gain, reach;
#ifdef WX
uniform float gB, wB;
#endif
uniform mat3 coneR; uniform float cFloor[${LAMP_CONE_MAX}];   // E2 part 2: coneR = world-from-car (identity on a flat frame), cFloor = the road height under each lamp (0 on a flat frame)
uniform vec3 cLamp[${LAMP_CONE_MAX}]; uniform vec2 cSt[${LAMP_CONE_MAX}]; uniform vec3 cTint[${LAMP_CONE_MAX}]; uniform float cScale[${LAMP_CONE_MAX}];
uniform vec4 coneTab4[120];
float tabAt(int k) { int q = k / 4; vec4 v = coneTab4[q]; int c = k - 4 * q; return c == 0 ? v.x : (c == 1 ? v.y : (c == 2 ? v.z : v.w)); }
// Table lookup at v = lamp -> point, street vector st: the bilinear read of lampRoadF (drive-three-shaders.js:22) without its normalisation.
float coneI(vec3 v, vec2 st) {
  float rr = length(v); float g = degrees(acos(clamp(-v.z / rr, -1.0, 1.0)));
  float ph = degrees(atan(st.x * v.y - st.y * v.x, st.x * v.x + st.y * v.y)); if (ph < 0.0) ph += 360.0;
  float fg = clamp(g / 5.0, 0.0, 17.999), fp = clamp(ph / 15.0, 0.0, 23.999);
  float ig = floor(fg), tg = fg - ig, ip = floor(fp), tp = fp - ip; int k = int(ig) * 25 + int(ip);
  return (tabAt(k) * (1.0 - tp) + tabAt(k + 1) * tp) * (1.0 - tg) + (tabAt(k + 25) * (1.0 - tp) + tabAt(k + 26) * tp) * tg;
}
void main() {
  vec2 pix = gl_FragCoord.xy / size * 2.0 - 1.0;
  vec3 ray = coneR * normalize(vec3(1.0, -pix.x * tanH, pix.y * tanH * size.y / size.x));   // the halo pass's view ray (E2 part 2: turned into the world frame on the pass, where lamps and eye are world; coneR is the identity on a flat frame)
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${LAMP_CONE_MAX}; i++) {
    if (i >= nLamp) break;
    vec3 L = cLamp[i];
    float sa = 0.5, sb = min(${LAMP_CONE_SMAX.toFixed(1)}, reach > 0.0 ? reach : ${LAMP_CONE_SMAX.toFixed(1)});
    if (abs(ray.z) < 1e-6) { if (eyeP.z < cFloor[i] || eyeP.z > L.z) continue; }
    else { float s0 = (cFloor[i] - eyeP.z) / ray.z, s1 = (L.z - eyeP.z) / ray.z; sa = max(sa, min(s0, s1)); sb = min(sb, max(s0, s1)); }
    if (sb <= sa) continue;
    // Equiangular sampling about the lamp (Kulla & Fajardo 2012): samples are uniform in the angle the segment subtends at the lamp, so the 1/r^2 peak
    // near the closest approach is resolved; ds / r^2 = dtheta / h exactly, so the 1/r^2 factor drops out of the sample weight.
    vec3 D = L - eyeP; float t0 = dot(D, ray); float h = max(sqrt(max(dot(D, D) - t0 * t0, 0.0)), rMin);
    float ta = atan((sa - t0) / h), tb = atan((sb - t0) / h), dth = (tb - ta) / ${LAMP_CONE_STEPS.toFixed(1)};
    for (int k = 0; k < ${LAMP_CONE_STEPS}; k++) {
      float th = ta + (float(k) + 0.5) * dth;
      float s = t0 + h * tan(th);
      vec3 v = eyeP + s * ray - L; float r2 = dot(v, v), r = sqrt(r2);
      if (r <= 0.0 || v.z >= 0.0) continue;
      float I = coneI(v, cSt[i]) * cScale[i];
      if (I <= 0.0) continue;
      float cs = dot(v / r, -ray);   // scattering angle: 1 = light travelling straight at the eye
      float p = (1.0 - gHG * gHG) / (4.0 * 3.14159265 * pow(1.0 + gHG * gHG - 2.0 * gHG * cs, 1.5));
#ifdef WX
    p = (1.0 - wB) * p + wB * (1.0 - gB * gB) / (4.0 * 3.14159265 * pow(1.0 + gB * gB - 2.0 * gB * cs, 1.5));   // WX: the weak back lobe
#endif
      acc += sigma * p * I * exp(-sigma * (r + s)) * dth / h * cTint[i];
    }
  }
  gl_FragColor = vec4(acc * gain, 1.0);
}`;
// CD: the ground-pass variant. Same text, plus the scene depth (uSceneDepth, t/5000) limiting each ray's far end. Built by string replacement like FRAG_OBJ (each pattern must hit exactly once).
const FRAG_PARTS = [
  ['void main() {', 'uniform sampler2D uSceneDepth;\nvoid main() {\n  float tScene = texelFetch(uSceneDepth, ivec2(gl_FragCoord.xy), 0).r * ' + OBJ_DEPTH_RANGE.toFixed(1) + ';'],
  ['sb = min(' + LAMP_CONE_SMAX.toFixed(1) + ', reach > 0.0 ? reach : ' + LAMP_CONE_SMAX.toFixed(1) + ');', 'sb = min(min(' + LAMP_CONE_SMAX.toFixed(1) + ', reach > 0.0 ? reach : ' + LAMP_CONE_SMAX.toFixed(1) + '), tScene);'],
];
// SIGFIX: the signal variant: band top cCeil (not the head), table mirrored above the head.
const FRAG_SIG_PARTS = [
  [`uniform mat3 coneR; uniform float cFloor[${LAMP_CONE_MAX}];`, `uniform mat3 coneR; uniform float cFloor[${LAMP_CONE_MAX}], cCeil[${LAMP_CONE_MAX}];`],
  ['if (eyeP.z < cFloor[i] || eyeP.z > L.z) continue; }', 'if (eyeP.z < cFloor[i] || eyeP.z > cCeil[i]) continue; }'],
  ['s1 = (L.z - eyeP.z) / ray.z;', 's1 = (cCeil[i] - eyeP.z) / ray.z;'],
  ['float g = degrees(acos(clamp(-v.z / rr, -1.0, 1.0)));', 'float g = degrees(acos(clamp(-v.z / rr, -1.0, 1.0))); g = min(g, 180.0 - g);'],
  ['if (r <= 0.0 || v.z >= 0.0) continue;', 'if (r <= 0.0) continue;'],   // 12-28 (Anya: a weird dark shadow into the sky): a street lamp shines down only, a signal also upward; skipping the air above the head left a dark teardrop over it
];
const FRAG_SIG = (() => { let f = FRAG_BASE; for (const [a, b] of FRAG_SIG_PARTS) { if (f.split(a).length !== 2) throw Error('FRAG_SIG: pattern not unique: ' + a.slice(0, 40)); f = f.replace(a, b); } return f; })();
const FRAG_DEPTH = (() => { let f = FRAG_BASE; for (const [a, b] of FRAG_PARTS) { if (f.split(a).length !== 2) throw Error('FRAG: pattern not unique: ' + a.slice(0, 40)); f = f.replace(a, b); } return f; })();

// LAMP-CONE-OBJECTS: the object-pass variant. Reads the object target's colour (uObj) and depth (uDepth, t/5000) and adds the cone integral
// up to each object's own distance. Pixels with alpha < 0.5 (sky, road-only, glowing objects) pass through unchanged.
// Built from FRAG by string replacement: each replacement must hit exactly once (asserted in setup()).
const FRAG_OBJ_PARTS = [
  ['void main() {', 'uniform sampler2D uObj, uDepth; uniform float objCap;\nvoid main() {\n  vec4 base = texelFetch(uObj, ivec2(gl_FragCoord.xy), 0);\n  float tObj = objCap > 0.0 ? objCap : texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r * ' + OBJ_DEPTH_RANGE.toFixed(1) + ';\n  if (base.a < 0.5) { gl_FragColor = base; return; }'],
  ['sb = min(' + LAMP_CONE_SMAX.toFixed(1) + ', reach > 0.0 ? reach : ' + LAMP_CONE_SMAX.toFixed(1) + ');', 'sb = min(min(' + LAMP_CONE_SMAX.toFixed(1) + ', reach > 0.0 ? reach : ' + LAMP_CONE_SMAX.toFixed(1) + '), tObj);'],
  ['gl_FragColor = vec4(acc * gain, 1.0);', 'gl_FragColor = vec4(base.rgb + acc * gain, base.a);'],
];
const FRAG_OBJ = (() => { let f = FRAG_BASE; for (const [a, b] of FRAG_OBJ_PARTS) { if (f.split(a).length !== 2) throw Error('FRAG_OBJ: pattern not unique: ' + a.slice(0, 40)); f = f.replace(a, b); } return f; })();
// SIGOBJ (11-30): the signal glow on object pixels (trees, posts, cars) up to each object's distance. Before, the signal glow went into the
// ground layer only and the objects were pasted over it, so a lit signal lit the sky behind the trees and none of the air in front of them.
const FRAG_SIG_OBJ = (() => { let f = FRAG_SIG; for (const [a, b] of FRAG_OBJ_PARTS) { if (f.split(a).length !== 2) throw Error('FRAG_SIG_OBJ: pattern not unique: ' + a.slice(0, 40)); f = f.replace(a, b); } return f; })();

// LCR (option lampConeRes, 11-29): the cone at low resolution, one mesh per lamp. 'legacy' = the two full-screen passes above, unchanged.
// Otherwise, after the objects are drawn: (1) a low-res depth image (metres: the nearer of the object and the ground or ribbon), (2) one
// instanced draw of a cylinder per lamp (lamp head down to the road, radius LCR_RCUT_H x head height) into a low-res glow image, additive;
// a pixel runs only the lamps whose cylinder it sees, and marches only the stretch of its ray inside that cylinder; (3) the glow added to
// the ground layer and the object layer at full size, each full-size pixel weighting its 4 low-res neighbours by how close their depth is
// to its own (depth-aware upsampling), so the glow of the air behind a trunk does not bleed onto the trunk.
// Back faces only (BackSide): a pixel sees the cylinder once whether the eye is outside it or under the lamp inside it.
// LCR_RCUT_H: past 4 head heights the light is below ~1 % of the nadir value (1/r^2 x the table at ~76 deg); TUNING, measured by LCR-lamp-cone-res.
export const LCR_RES = { half: 0.5, quarter: 0.25, eighth: 0.125 }, LCR_MAX = 24, LCR_RCUT_H = 4;
const CONE_FN = FRAG_BASE.slice(FRAG_BASE.indexOf('uniform vec4 coneTab4[120];'), FRAG_BASE.indexOf('void main() {'));
const LCR_VERT = `
uniform vec2 size; uniform float tanH; uniform vec3 eyeP; uniform mat3 carR;
attribute vec3 iLamp; attribute vec2 iSt; attribute vec3 iTint; attribute float iFloor; attribute float iRad;
varying vec3 vLamp; varying vec2 vSt; varying vec3 vTint; varying float vFloor; varying float vRad;
void main() {
  vec3 P = vec3(iLamp.xy + position.xy * iRad, mix(iFloor, iLamp.z, position.z));
  vec3 d = carR * (P - eyeP);   // car frame: x ahead, y left, z up; the same projection as the ray in the fragment shader
  gl_Position = vec4(-d.y / tanH, d.z * (size.x / size.y) / tanH, d.x - 0.05, d.x);   // near plane at 2.5 cm (z >= -w)
  vLamp = iLamp; vSt = iSt; vTint = iTint; vFloor = iFloor; vRad = iRad;
}`;
const LCR_FRAG = `
uniform vec2 size; uniform float tanH; uniform vec3 eyeP; uniform mat3 coneR;
uniform float sigma, rMin, gHG, gain, reach; uniform sampler2D uLowDepth;
#ifdef WX
uniform float gB, wB;
#endif
${CONE_FN}
varying vec3 vLamp; varying vec2 vSt; varying vec3 vTint; varying float vFloor; varying float vRad;
void main() {
  vec2 pix = gl_FragCoord.xy / size * 2.0 - 1.0;
  vec3 ray = coneR * normalize(vec3(1.0, -pix.x * tanH, pix.y * tanH * size.y / size.x));
  float tLim = texelFetch(uLowDepth, ivec2(gl_FragCoord.xy), 0).r;
  vec3 L = vLamp;
  float sa = 0.5, sb = min(min(${LAMP_CONE_SMAX.toFixed(1)}, reach > 0.0 ? reach : ${LAMP_CONE_SMAX.toFixed(1)}), tLim);
  if (abs(ray.z) < 1e-6) { if (eyeP.z < vFloor || eyeP.z > L.z) discard; }
  else { float s0 = (vFloor - eyeP.z) / ray.z, s1 = (L.z - eyeP.z) / ray.z; sa = max(sa, min(s0, s1)); sb = min(sb, max(s0, s1)); }
  vec2 dxy = eyeP.xy - L.xy; float a = dot(ray.xy, ray.xy), b = dot(dxy, ray.xy), c = dot(dxy, dxy) - vRad * vRad;   // the cylinder's side: |horizontal offset| <= vRad
  if (a < 1e-10) { if (c > 0.0) discard; }
  else { float disc = b * b - a * c; if (disc <= 0.0) discard; float q = sqrt(disc); sa = max(sa, (-b - q) / a); sb = min(sb, (-b + q) / a); }
  if (sb <= sa) discard;
  vec3 D = L - eyeP; float t0 = dot(D, ray); float h = max(sqrt(max(dot(D, D) - t0 * t0, 0.0)), rMin);
  float ta = atan((sa - t0) / h), tb = atan((sb - t0) / h), dth = (tb - ta) / ${LAMP_CONE_STEPS.toFixed(1)};
  vec3 acc = vec3(0.0);
  for (int k = 0; k < ${LAMP_CONE_STEPS}; k++) {
    float th = ta + (float(k) + 0.5) * dth;
    float s = t0 + h * tan(th);
    vec3 v = eyeP + s * ray - L; float r2 = dot(v, v), r = sqrt(r2);
    if (r <= 0.0 || v.z >= 0.0) continue;
    float I = coneI(v, vSt);
    if (I <= 0.0) continue;
    float cs = dot(v / r, -ray);
    float p = (1.0 - gHG * gHG) / (4.0 * 3.14159265 * pow(1.0 + gHG * gHG - 2.0 * gHG * cs, 1.5));
#ifdef WX
    p = (1.0 - wB) * p + wB * (1.0 - gB * gB) / (4.0 * 3.14159265 * pow(1.0 + gB * gB - 2.0 * gB * cs, 1.5));   // WX: the weak back lobe
#endif
    acc += vec3(sigma * p * I * exp(-sigma * (r + s)) * dth / h);
  }
  gl_FragColor = vec4(acc * vTint * gain, 1.0);
}`;
// (1) the low-res depth: metres to the nearer of the object (alpha >= 0.5) and the ground (flat frame: the road plane z = 0, analytic; pass frame: the ribbon depth copy)
const LCR_SCENE_T = `
float sceneT(vec2 uv, vec2 sz) {
  if (sceneMode == 1) return texelFetch(uScnD, ivec2(uv * scnSize), 0).r * ${OBJ_DEPTH_RANGE.toFixed(1)};
  vec2 pix = uv * 2.0 - 1.0; vec3 ray = normalize(vec3(1.0, -pix.x * tanH, pix.y * tanH * sz.y / sz.x));
  return ray.z < -1e-6 ? min(${OBJ_DEPTH_RANGE.toFixed(1)}, eyeZ / -ray.z) : ${OBJ_DEPTH_RANGE.toFixed(1)};
}`;
const LCR_DS = `
uniform vec2 size, objSize, scnSize; uniform float tanH, eyeZ; uniform int hasObj, sceneMode; uniform sampler2D uObjC, uObjD, uScnD;
${LCR_SCENE_T}
void main() {
  vec2 uv = gl_FragCoord.xy / size; float t = sceneT(uv, size);
  if (hasObj == 1) { ivec2 q = ivec2(uv * objSize); if (texelFetch(uObjC, q, 0).a >= 0.5) t = min(t, texelFetch(uObjD, q, 0).r * ${OBJ_DEPTH_RANGE.toFixed(1)}); }
  gl_FragColor = vec4(t, 0.0, 0.0, 1.0);
}`;
// (3) depth-aware upsampling: bilinear weights x exp(-(relative depth gap / 5 %)^2); if every neighbour is rejected, the one nearest in depth
const LCR_UP = `
uniform sampler2D uLowC, uLowD; uniform vec2 lowSize;
vec3 upCone(vec2 uv, float t) {
  vec2 f = uv * lowSize - 0.5, i0 = floor(f), w = f - i0;
  vec3 sum = vec3(0.0), bestC = vec3(0.0); float ws = 0.0, best = 1e30;
  for (int j = 0; j < 4; j++) {
    ivec2 o = ivec2(j - 2 * (j / 2), j / 2), q = clamp(ivec2(i0) + o, ivec2(0), ivec2(lowSize) - 1);
    float dz = texelFetch(uLowD, q, 0).r; vec3 c = texelFetch(uLowC, q, 0).rgb;
    float wb = (o.x == 1 ? w.x : 1.0 - w.x) * (o.y == 1 ? w.y : 1.0 - w.y), rel = abs(dz - t) / max(t, 0.5), wd = wb * exp(-rel * rel * 400.0);
    sum += c * wd; ws += wd; if (rel < best) { best = rel; bestC = c; }
  }
  return ws > 1e-4 ? sum / ws : bestC;
}`;
// APSF (option apsfGlow, 11-29): the multiple-scatter glow of each street lamp and lit signal (js/apsf.js), drawn into the low-res cone
// image before its depth-aware composite, so it shares the upsample and the two layer composites. One full-screen low-res pass over up to
// APSF_MAX sources (the glow is broad: at T > 1 it spans tens of degrees, so a per-lamp sprite would cover most of the screen anyway).
// Occlusion: a pixel whose nearest surface is nearer than the lamp gets less glow, smoothstep(0.5 R, R, depth) (APPROXIMATION: the glow is
// formed along the whole path; this only stops it showing on things clearly in front of the lamp).
export const APSF_MAX = 16, APSF_STRENGTH = { '0.5': 0.5, '1': 1, '2': 2 };
export const HEAD_LM = 1000, HEAD_I0 = HEAD_LM / (4 * Math.PI);   // APSF-CARS (11-30) ASSUMPTION: ~1000 lm out of each headlamp (LED low beam), isotropic equivalent ~80 cd, as the street lamps
export const SIG_I0 = SIG_PEAK_CD * 2 * Math.PI * Math.pow(15 * Math.PI / 180, 2) / (4 * Math.PI);   // APSF: a signal's isotropic equivalent (flux of a 15 deg Gaussian beam / 4 pi) ~ 20.6 cd
const APSF_FRAG = `
uniform vec2 size; uniform float tanH; uniform vec3 eyeP; uniform mat3 coneR;
uniform sampler2D uLowDepth, uTab; uniform int nA; uniform vec4 aL[${APSF_MAX}]; uniform vec3 aC[${APSF_MAX}]; uniform float lnT0, lnT1;
float tabAt(float u, float v) {
  vec2 q = vec2(clamp(u, 0.0, ${(APSF_NU - 1).toFixed(1)} - 0.001), clamp(v, 0.0, ${(APSF_NV - 1).toFixed(1)} - 0.001)); ivec2 i = ivec2(floor(q)); vec2 f = q - vec2(i);
  float a = texelFetch(uTab, i, 0).r, b = texelFetch(uTab, i + ivec2(1, 0), 0).r, c = texelFetch(uTab, i + ivec2(0, 1), 0).r, d = texelFetch(uTab, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec2 pix = gl_FragCoord.xy / size * 2.0 - 1.0;
  vec3 ray = coneR * normalize(vec3(1.0, -pix.x * tanH, pix.y * tanH * size.y / size.x));
  float tLim = texelFetch(uLowDepth, ivec2(gl_FragCoord.xy), 0).r;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${APSF_MAX}; i++) {
    if (i >= nA) break;
    vec3 D = aL[i].xyz - eyeP; float R = length(D);
    float th = acos(clamp(dot(ray, D / R), -1.0, 1.0)); if (th > ${APSF_TH_MAX.toFixed(6)}) continue;
    float occ = smoothstep(0.5 * R, R, tLim); if (occ <= 0.0) continue;
    float u = th / ${APSF_TH_MAX.toFixed(6)} * ${(APSF_NU - 1).toFixed(1)}, v = (clamp(log(aL[i].w), lnT0, lnT1) - lnT0) / (lnT1 - lnT0) * ${(APSF_NV - 1).toFixed(1)};
    acc += aC[i] * tabAt(u, v) * occ;
  }
  gl_FragColor = vec4(acc, 1.0);
}`;
const LCR_GROUND = `
uniform vec2 size, scnSize; uniform float tanH, eyeZ; uniform int sceneMode; uniform sampler2D uScnD;
${LCR_SCENE_T}
${LCR_UP}
void main() { vec2 uv = gl_FragCoord.xy / size; gl_FragColor = vec4(upCone(uv, sceneT(uv, size)), 1.0); }`;
const LCR_OBJ = `
uniform vec2 size; uniform sampler2D uObj, uDepth;
${LCR_UP}
void main() {
  vec4 base = texelFetch(uObj, ivec2(gl_FragCoord.xy), 0);
  if (base.a < 0.5) { gl_FragColor = base; return; }
  float t = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r * ${OBJ_DEPTH_RANGE.toFixed(1)};
  gl_FragColor = vec4(base.rgb + upCone(gl_FragCoord.xy / size, t), base.a);
}`;

export function createLampCone(renderer) {
  // WX: switch the back-lobe code on in every cone material (a recompile only when it flips)
  let wxOn = false;
  function wxDefine(on) { wxOn = on; for (const m of [mat, depthMat, objMat, sigScene && sigScene.children[0].material, sigObjScene && sigObjScene.children[0].material, lcr.mats && lcr.mats.cm]) { if (!m) continue; const has = !!(m.defines && 'WX' in m.defines); if (has === on) continue; m.defines = Object.assign({}, m.defines); if (on) m.defines.WX = ''; else delete m.defines.WX; m.needsUpdate = true; } }
  let sigScene = null, sigObjScene = null, sigObjTarget = null, sigCtx = null;   // SIGFIX: the signal draw (FRAG_SIG), uniforms shared with mat; SIGOBJ: its object pass
  let mat = null, mesh = null, scene = null, camera = null, last = { on: 0, count: 0, sigma: 0, lamps: [] };
  let objMat = null, objScene = null, objTarget = null, objOn = true, lastSrc = null;
  let depthMat = null, depthScene = null, depthRT = null, lastDepthTarget = null, depthMode = 'auto';   // CD: the depth-limited ground pass and the copy of the scene depth it reads
  const tabCache = new Map();
  const lcr = { list: [], tint: [1, 1, 1], scale: 1, mats: null, lowC: null, lowD: null, objOut: null, geo: null, ident: new T.Matrix3(), stat: { draws: 0, lamps: 0, w: 0, h: 0 } };
  const lcrOn = (p) => p.lampCone === 'on' && LCR_RES[p.lampConeRes] > 0;
  function lcrSetup() {
    const quad = (frag, uniforms, blending) => { const m = new T.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, transparent: blending !== T.NoBlending, blending }); const s = new T.Scene(); const q = new T.Mesh(new T.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return { m, s }; };
    const V2 = () => ({ value: new T.Vector2(1, 1) }), N = () => ({ value: null }), F = (v = 0) => ({ value: v });
    const ds = quad(LCR_DS, { size: V2(), objSize: V2(), scnSize: V2(), tanH: F(), eyeZ: F(), hasObj: F(0), sceneMode: F(0), uObjC: N(), uObjD: N(), uScnD: N() }, T.NoBlending);
    const up = { uLowC: N(), uLowD: N(), lowSize: V2() };
    const gr = quad(LCR_GROUND, Object.assign({ size: V2(), scnSize: V2(), tanH: F(), eyeZ: F(), sceneMode: F(0), uScnD: N() }, up), T.AdditiveBlending);
    const ob = quad(LCR_OBJ, Object.assign({ size: V2(), uObj: N(), uDepth: N() }, up), T.NoBlending);
    // the lamp meshes: a 16-sided cylinder, radius 1, z 0 (road) .. 1 (lamp head); per-lamp attributes scale and place it
    const cyl = new T.CylinderGeometry(1, 1, 1, 16, 1, false); cyl.rotateX(Math.PI / 2); cyl.translate(0, 0, 0.5);
    const geo = new T.InstancedBufferGeometry(); geo.index = cyl.index; geo.setAttribute('position', cyl.getAttribute('position'));
    const ia = (n) => new T.InstancedBufferAttribute(new Float32Array(LCR_MAX * n), n);
    geo.setAttribute('iLamp', ia(3)); geo.setAttribute('iSt', ia(2)); geo.setAttribute('iTint', ia(3)); geo.setAttribute('iFloor', ia(1)); geo.setAttribute('iRad', ia(1));
    const cm = new T.ShaderMaterial({
      uniforms: { size: V2(), tanH: F(), eyeP: { value: new T.Vector3() }, carR: { value: new T.Matrix3() }, coneR: { value: new T.Matrix3() }, sigma: F(), rMin: F(0.3), gHG: F(LAMP_CONE_G), gB: F(0), wB: F(0), gain: F(1), reach: F(0), uLowDepth: N(), coneTab4: { value: new Float32Array(TAB_LEN) } },
      vertexShader: LCR_VERT, fragmentShader: LCR_FRAG, side: T.BackSide, depthTest: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
    });
    const cs = new T.Scene(), cmesh = new T.Mesh(geo, cm); cmesh.frustumCulled = false; cs.add(cmesh);
    if (wxOn) { cm.defines = { WX: '' }; }   // WX: built after the switch was set
    const ap = quad(APSF_FRAG, { size: V2(), tanH: F(), eyeP: { value: new T.Vector3() }, coneR: { value: new T.Matrix3() }, uLowDepth: N(), uTab: N(), nA: { value: 0 },
      aL: { value: Array.from({ length: APSF_MAX }, () => new T.Vector4()) }, aC: { value: Array.from({ length: APSF_MAX }, () => new T.Vector3()) }, lnT0: F(), lnT1: F() }, T.AdditiveBlending);   // APSF
    lcr.geo = geo; lcr.mats = { ds, gr, ob, cm, cs, ap };
  }
  // LCR: the whole low-res cone for one frame; called by drive-three.js after the objects are drawn (objT null = no object layer this frame).
  // Adds the glow into `target` (the ground layer) and returns the object layer with the glow added (a new target), or null.
  // SIGFIX/SIGOBJ: load the lit signals into the shared cone uniforms (the street lamp list is saved first); returns the restore.
  // nicholl fix: the restore keeps the signal list out of the street lamp object pass and the next frame.
  function fillSig(p, world, fr) {
    const U2 = mat.uniforms;
    const saved = { nLamp: U2.nLamp.value, cLamp: U2.cLamp.value.map((q) => q.clone()), cSt: U2.cSt.value.map((q) => q.clone()), cTint: U2.cTint.value.map((q) => q.clone()), cScale: Array.from(U2.cScale.value), cFloor: Array.from(U2.cFloor.value) };
    U2.coneTab4.value = signalTab4();
    last.signals.forEach(({ x, y, z }, i) => {
      const L = sigLampByPos(world, x, y, z);
      U2.cLamp.value[i].set(x, y, z);
      U2.cSt.value[i].set(L ? L.st[0] : 0, L ? L.st[1] : 1);
      const em = L && L.emit ? L.emit : [1, 1, 1];
      const mx = Math.max(em[0], em[1], em[2]) || 1;
      U2.cTint.value[i].set(em[0] / mx, em[1] / mx, em[2] / mx);
      U2.cScale.value[i] = sigCd(L) / sigTabPeak();     // SIGFIX: was mx / 1000 (0.3 cd on axis with the table's 0.026 peak); emit gives the colour only (tint above)
      U2.cFloor.value[i] = fr ? z - PASS_HEAD_Z : 0;        // SIGFIX: the road (was z: a zero-thick band on flat frames)
      sigScene.children[0].material.uniforms.cCeil.value[i] = z + SIG_CEIL_UP;
    });
    U2.nLamp.value = last.signals.length;
    return () => {
      U2.nLamp.value = saved.nLamp;
      for (let i = 0; i < LAMP_CONE_MAX; i++) { U2.cLamp.value[i].copy(saved.cLamp[i]); U2.cSt.value[i].copy(saved.cSt[i]); U2.cTint.value[i].copy(saved.cTint[i]); U2.cScale.value[i] = saved.cScale[i]; U2.cFloor.value[i] = saved.cFloor[i]; }
      U2.coneTab4.value = tableFor(p.lampClass || 'III', kindOfLamp(p.lampKind));   // restore for the object pass / next frame's build
    };
  }
  // SIGOBJ: after the objects (and the street lamp glow on them) are drawn: add the signal glow to object pixels up to each one's distance.
  // src = the colour to start from (the street lamp object output, or the object target), depthTex = the object depth. Returns its own
  // target, or null (no GL change) when no signal is lit, so a frame without lit signals is unchanged.
  function drawSignalObjects(p, src, depthTex) {
    if (p.lampCone !== 'on' || !last.on || !(last.sigma > 0) || !last.signals || !last.signals.length || !sigObjScene || !sigCtx || !objOn) return null;
    const W = src.width, H = src.height;
    if (!sigObjTarget || sigObjTarget.width !== W || sigObjTarget.height !== H) { if (sigObjTarget) sigObjTarget.dispose(); sigObjTarget = new T.WebGLRenderTarget(W, H, { type: T.FloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); }
    const SU = sigObjScene.children[0].material.uniforms; SU.uObj.value = src.texture; SU.uDepth.value = depthTex;
    const size0 = mat.uniforms.size.value.clone(); mat.uniforms.size.value.set(W, H);
    const restore = fillSig(sigCtx.p, sigCtx.world, sigCtx.fr);
    const ac = renderer.autoClear; renderer.autoClear = false;
    renderer.setRenderTarget(sigObjTarget); renderer.render(sigObjScene, camera);
    renderer.autoClear = ac; restore(); mat.uniforms.size.value.copy(size0);
    last.sigObjects = true;
    return sigObjTarget;
  }
  function drawLow(p, world, target, objT, fr) {
    const apsfOn = APSF_STRENGTH[p.apsfGlow] > 0 && !fogLightOn(p);   // FOG LIGHT draws the same twice-or-more scattered light from the same lamps and cars: both would count it twice. APSF: a frame with only signals still glows
    // APSF-CARS: the oncoming (and preceding) lamps, world frame, only when the glow is on
    const carSrc = apsfOn && lcrOn(p) && last.on && last.sigma > 0 && world && world.objects ? D.trafficSources(world.objects, fr ? [fr.eye.x, fr.eye.y, fr.eye.z] : (p.eye || [-2, 0.37, 1.2]), p, world.A) : [];
    if (!lcrOn(p) || !last.on || !(last.sigma > 0) || !(lcr.list.length || (apsfOn && ((last.signals && last.signals.length) || carSrc.length)))) return null;
    if (!lcr.mats) lcrSetup();
    const { ds, gr, ob, cm, cs, ap } = lcr.mats, f = LCR_RES[p.lampConeRes], lw = Math.max(1, Math.round(p.w * f)), lh = Math.max(1, Math.round(p.h * f));
    const mk = (rt, w, h, type) => { if (rt && rt.width === w && rt.height === h) return rt; if (rt) rt.dispose(); return new T.WebGLRenderTarget(w, h, { type, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); };
    lcr.lowC = mk(lcr.lowC, lw, lh, T.HalfFloatType); lcr.lowD = mk(lcr.lowD, lw, lh, T.FloatType);
    const ac = renderer.autoClear; renderer.autoClear = false;
    const pass = !!fr && !!target.depthTexture; if (pass) copyDepth(target);   // the ribbon depth, copied (the ground composite draws into target, so it cannot read target's own depth)
    const eye = fr ? [fr.eye.x, fr.eye.y, fr.eye.z] : (p.eye || [-2, 0.37, 1.2]), tanH = mat.uniforms.tanH.value;
    const scn = (U) => { U.sceneMode.value = pass ? 1 : 0; U.uScnD.value = pass ? depthRT.depthTexture : null; U.scnSize.value.set(p.w, p.h); U.tanH.value = tanH; U.eyeZ.value = eye[2]; };
    // (1) depth
    const DU = ds.m.uniforms; DU.size.value.set(lw, lh); scn(DU); DU.hasObj.value = objT ? 1 : 0;
    if (objT) { DU.uObjC.value = objT.texture; DU.uObjD.value = objT.depthTexture; DU.objSize.value.set(objT.width, objT.height); }
    renderer.setRenderTarget(lcr.lowD); renderer.render(ds.s, camera);
    // (2) the lamp meshes
    const n = lcr.list.length, A = (k) => lcr.geo.getAttribute(k).array;
    lcr.list.forEach(({ L, floor }, i) => {
      A('iLamp').set([L.x, L.y, L.z], i * 3); A('iSt').set([L.street[0], L.street[1]], i * 2);
      A('iTint').set([lcr.tint[0] * lcr.scale, lcr.tint[1] * lcr.scale, lcr.tint[2] * lcr.scale], i * 3);
      A('iFloor')[i] = floor; A('iRad')[i] = LCR_RCUT_H * Math.max(1, L.z - floor);
    });
    for (const k of ['iLamp', 'iSt', 'iTint', 'iFloor', 'iRad']) lcr.geo.getAttribute(k).needsUpdate = true;
    lcr.geo.instanceCount = n;
    const CU = cm.uniforms, MU = mat.uniforms;
    CU.size.value.set(lw, lh); CU.tanH.value = tanH; CU.eyeP.value.set(eye[0], eye[1], eye[2]);
    CU.carR.value.copy(fr ? fr.carFromWorld : lcr.ident); CU.coneR.value.copy(fr ? fr.worldFromCar : lcr.ident);
    CU.sigma.value = last.sigma; CU.rMin.value = MU.rMin.value; CU.gHG.value = MU.gHG.value; CU.gB.value = MU.gB.value; CU.wB.value = MU.wB.value; CU.gain.value = MU.gain.value; CU.reach.value = MU.reach.value;
    CU.coneTab4.value = tableFor(p.lampClass || 'III', kindOfLamp(p.lampKind)); CU.uLowDepth.value = lcr.lowD.texture;
    const cc = renderer.getClearColor(new T.Color()), ca = renderer.getClearAlpha();
    renderer.setRenderTarget(lcr.lowC); renderer.setClearColor(0, 0); renderer.clear(true, false, false); if (n) renderer.render(cs, camera); renderer.setClearColor(cc, ca);
    // APSF: the multiple-scatter glow of the street heads and lit signals, added into the same low-res image (js/apsf.js for the model and its assumptions)
    lcr.stat.apsf = 0; lcr.stat.apsfCars = 0; lcr.stat.apsfCarDbg = [];
    if (apsfOn) {
      const q = apsfQ(p.look || {}, D), tab = apsfTable(q), strength = APSF_STRENGTH[p.apsfGlow], src = [];
      const add = (x, y, z, tint, I0) => {
        const R = Math.hypot(x - eye[0], y - eye[1], z - eye[2]); if (!(R > 1)) return;
        const Tt = last.sigma * R, e = I0 / (R * R) * apsfWeight(Tt) * strength;   // the multiply scattered irradiance at the eye
        if (e > 1e-7) src.push({ x, y, z, T: Tt, e, c: [tint[0] * e, tint[1] * e, tint[2] * e] });
      };
      const lampI0 = lcr.scale * 1000 / (4 * Math.PI);   // isotropic equivalent: lumens / 4 pi (lcr.scale = lumens / 1000)
      for (const { L } of lcr.list) add(L.x, L.y, L.z, lcr.tint, lampI0);
      for (const sg of last.signals || []) { const Ls = sigLampByPos(world, sg.x, sg.y, sg.z), em = Ls && Ls.emit ? Ls.emit : [1, 1, 1], mx = Math.max(em[0], em[1], em[2]) || 1; add(sg.x, sg.y, sg.z, [em[0] / mx, em[1] / mx, em[2] / mx], SIG_I0 * sigCd(Ls) / SIG_PEAK_CD); }
      // APSF-CARS: a headlamp is aimed, and in forward-scattering air the light keeps its direction for ~1 / (1 - q) scattering lengths
      // (the similarity relation: reduced scattering sigma (1 - q)). So the source strength blends from the candela aimed at us (direction
      // remembered) to the isotropic equivalent (forgotten) with m = exp(-(1 - q) T). ASSUMPTION: a heuristic on top of the paper's isotropic model.
      const beam0 = carSrc.length ? D.trafficBeam(p) : null;
      for (const L of carSrc) {
        const t = L.tint ? [L.tint[0], L.tint[1], L.tint[2]] : [1, 1, 1], mx = Math.max(t[0], t[1], t[2]) || 1, w = L.w === undefined ? 1 : L.w;
        const toEye = D.trafficAt(L, beam0, eye[0], eye[1], eye[2]) || 0, Tt = last.sigma * Math.hypot(L.x - eye[0], L.y - eye[1], L.z - eye[2]), m = Math.exp(-(1 - q) * Tt);
        add(L.x, L.y, L.z, [t[0] / mx, t[1] / mx, t[2] / mx], m * toEye + (1 - m) * HEAD_I0 * w);
        (lcr.stat.apsfCarDbg = lcr.stat.apsfCarDbg || []).push({ R: +Math.hypot(L.x - eye[0], L.y - eye[1], L.z - eye[2]).toFixed(1), T: +Tt.toFixed(2), toEye: +toEye.toFixed(1), m: +m.toFixed(3), w: +w.toFixed(2) });   // test readout
      }
      lcr.stat.apsfCars = carSrc.length;
      src.sort((a, b) => b.e - a.e);
      const k = Math.min(APSF_MAX, src.length);
      if (k) {
        if (!lcr.apsfTex || lcr.apsfTex.q !== q) { if (lcr.apsfTex) lcr.apsfTex.tex.dispose(); const tx = new T.DataTexture(tab.data, tab.nu, tab.nv, T.RGBAFormat, T.FloatType); tx.minFilter = tx.magFilter = T.NearestFilter; tx.needsUpdate = true; lcr.apsfTex = { q, tex: tx }; }
        const AU = ap.m.uniforms;
        AU.size.value.set(lw, lh); AU.tanH.value = tanH; AU.eyeP.value.set(eye[0], eye[1], eye[2]); AU.coneR.value.copy(fr ? fr.worldFromCar : lcr.ident);
        AU.uLowDepth.value = lcr.lowD.texture; AU.uTab.value = lcr.apsfTex.tex; AU.lnT0.value = tab.lnT0; AU.lnT1.value = tab.lnT1; AU.nA.value = k;
        for (let i = 0; i < k; i++) { const S = src[i]; AU.aL.value[i].set(S.x, S.y, S.z, S.T); AU.aC.value[i].set(S.c[0], S.c[1], S.c[2]); }
        renderer.setRenderTarget(lcr.lowC); renderer.render(ap.s, camera);
        lcr.stat.apsf = k;
      }
    }
    // (3) the glow into both layers
    for (const U of [gr.m.uniforms, ob.m.uniforms]) { U.uLowC.value = lcr.lowC.texture; U.uLowD.value = lcr.lowD.texture; U.lowSize.value.set(lw, lh); }
    const GU = gr.m.uniforms; GU.size.value.set(p.w, p.h); scn(GU);
    renderer.setRenderTarget(target); renderer.render(gr.s, camera);
    let out = null;
    if (objT) {
      lcr.objOut = mk(lcr.objOut, objT.width, objT.height, T.FloatType);
      const OU = ob.m.uniforms; OU.size.value.set(objT.width, objT.height); OU.uObj.value = objT.texture; OU.uDepth.value = objT.depthTexture;
      renderer.setRenderTarget(lcr.objOut); renderer.render(ob.s, camera); out = lcr.objOut; last.objects = true;
    }
    renderer.autoClear = ac;
    lcr.stat = { draws: lcr.stat.draws + 1, lamps: n, w: lw, h: lh, apsf: lcr.stat.apsf || 0, apsfCars: lcr.stat.apsfCars || 0, apsfCarDbg: lcr.stat.apsfCarDbg || [] };
    return out;
  }
  function setup() {
    const ones = (n, mk) => Array.from({ length: n }, mk);
    mat = new T.ShaderMaterial({
      uniforms: {
        size: { value: new T.Vector2(1, 1) }, tanH: { value: 0 }, nLamp: { value: 0 }, eyeP: { value: new T.Vector3() },
        sigma: { value: 0 }, rMin: { value: 0.3 }, gHG: { value: LAMP_CONE_G }, gB: { value: 0 }, wB: { value: 0 }, gain: { value: 1 }, reach: { value: 0 },
        cLamp: { value: ones(LAMP_CONE_MAX, () => new T.Vector3()) }, cSt: { value: ones(LAMP_CONE_MAX, () => new T.Vector2()) },
        cTint: { value: ones(LAMP_CONE_MAX, () => new T.Vector3()) }, cScale: { value: new Float32Array(LAMP_CONE_MAX) },
        coneR: { value: new T.Matrix3() }, cFloor: { value: new Float32Array(LAMP_CONE_MAX) },
        coneTab4: { value: new Float32Array(TAB_LEN) },
      },
      vertexShader: VERT, fragmentShader: FRAG_BASE, depthTest: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
    });
    mesh = new T.Mesh(new T.PlaneGeometry(2, 2), mat); mesh.frustumCulled = false;
    scene = new T.Scene(); scene.add(mesh); camera = new T.Camera();
    const sigMat = new T.ShaderMaterial({ uniforms: Object.assign({}, mat.uniforms, { cCeil: { value: new Float32Array(LAMP_CONE_MAX) } }), vertexShader: VERT, fragmentShader: FRAG_SIG, depthTest: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending });
    const sigMesh = new T.Mesh(new T.PlaneGeometry(2, 2), sigMat); sigMesh.frustumCulled = false; sigScene = new T.Scene(); sigScene.add(sigMesh);
    // CD: the depth-limited ground pass: the same blend as `mat`, reading uSceneDepth (a copy of the scene target's depth, see draw()).
    depthMat = new T.ShaderMaterial({
      uniforms: Object.assign({}, mat.uniforms, { uSceneDepth: { value: null } }),
      vertexShader: VERT, fragmentShader: FRAG_DEPTH, depthTest: false, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
    });
    depthScene = new T.Scene(); depthScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), depthMat));
    // Object-pass material: shares every uniform object with the ground pass (same lamp list, same table, same sigma), adds the two samplers.
    objMat = new T.ShaderMaterial({
      uniforms: Object.assign({}, mat.uniforms, { uObj: { value: null }, uDepth: { value: null }, objCap: { value: 0 } }),
      vertexShader: VERT, fragmentShader: FRAG_OBJ, depthTest: false, depthWrite: false, transparent: false, blending: T.NoBlending,
    });
    objScene = new T.Scene(); objScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), objMat));
    const sigObjMat = new T.ShaderMaterial({ uniforms: Object.assign({}, sigMat.uniforms, { uObj: { value: null }, uDepth: { value: null }, objCap: { value: 0 } }), vertexShader: VERT, fragmentShader: FRAG_SIG_OBJ, depthTest: false, depthWrite: false, transparent: false, blending: T.NoBlending });
    sigObjScene = new T.Scene(); const som = new T.Mesh(new T.PlaneGeometry(2, 2), sigObjMat); som.frustumCulled = false; sigObjScene.add(som);
    if (wxOn) wxDefine(true);
  }
  // frenchie (signalConesOn): the signal table packed 4-per-vec4 like the street table (TAB_LEN floats -> 120 vec4)
  let sigTab4Cache = null;
  function signalTab4() {
    if (sigTab4Cache) return sigTab4Cache;
    const f = signalDist(), v = [];
    for (let q = 0; q < TAB_LEN / 4; q++) v.push(new T.Vector4(f[q * 4], f[q * 4 + 1], f[q * 4 + 2], f[q * 4 + 3]));
    sigTab4Cache = v; return v;
  }
  let sigPeakCache = 0; const sigTabPeak = () => sigPeakCache || (sigPeakCache = Math.max(...signalDist()));
  function sigLampByPos(world, x, y, z) { return lampsOf(world.objects).find((L) => L.kind === 'signal' && Math.abs(L.x - x) < 1e-6 && Math.abs(L.y - y) < 1e-6 && Math.abs(L.z - z) < 1e-6); }

  function tableFor(cls, kind) {
    const key = cls + '/' + kind;
    if (!tabCache.has(key)) {
      const f = new Float32Array(TAB_LEN); f.set(LAMP_DIST.classes[cls][kind]);
      // Flux normalisation: k keeps the solid-angle total sum(I sin gamma) unchanged, so the narrower lobe is brighter near nadir, not dimmer overall.
      let num = 0, den = 0;
      for (let gi = 0; gi < GAMMA.length; gi++) {
        const w = Math.exp(-Math.pow(GAMMA[gi] / CONE_W_G, CONE_W_P)), sn = Math.sin(GAMMA[gi] * Math.PI / 180);
        let a = 0; for (let pj = 0; pj < 25; pj++) a += f[gi * 25 + pj] / 25;
        num += a * sn; den += a * w * sn;
      }
      const k = den > 0 ? num / den : 1;
      for (let gi = 0; gi < GAMMA.length; gi++) { const w = k * Math.exp(-Math.pow(GAMMA[gi] / CONE_W_G, CONE_W_P)); for (let pj = 0; pj < 25; pj++) f[gi * 25 + pj] *= w; }
      tabCache.set(key, f);
    }
    return tabCache.get(key);
  }
  // CD: copy the scene target's depth into depthRT's depth texture (a depth blit: the cone then draws into the target while reading the copy). Leaves `target` bound.
  function copyDepth(target) {
    const gl = renderer.getContext(), W = target.width, H = target.height;
    if (!depthRT || depthRT.width !== W || depthRT.height !== H) {
      if (depthRT) { depthRT.depthTexture.dispose(); depthRT.dispose(); }
      depthRT = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, depthTexture: new T.DepthTexture(W, H, T.FloatType), depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    }
    renderer.setRenderTarget(target); const src = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    renderer.setRenderTarget(depthRT); const dst = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    renderer.resetState(); renderer.setRenderTarget(target);
    depthMat.uniforms.uSceneDepth.value = depthRT.depthTexture;
  }
  // The lamps this frame: street heads in front of the eye, nearest LAMP_CONE_MAX. Fills the uniforms; returns the list (for tests).
  // E2 part 2: on a pass frame `fr` = { eye, carFromWorld, worldFromCar } (drive-three.js uniforms: the world-aligned eye and the two Matrix3). Lamps and the street vector stay
  // in the world frame (as lift() leaves them); only the view ray is turned (coneR in the shader), so gamma is measured from the WORLD down and the vertical slab is the real
  // one. The eye-relative cull below is done in the car frame, the frame the screen is in. fr null = a flat frame: identity matrix, floor 0, the old path.
  function build(p, world, sigma, fr) {
    const eye = fr ? [fr.eye.x, fr.eye.y, fr.eye.z] : (p.eye || [-2, 0.37, 1.2]);
    const cls = p.lampClass || 'III', kind = kindOfLamp(p.lampKind), mercury = p.lampKind === 'mercury', lampLm = kind === 'led' ? LED_LM : mercury ? RF_.Era.MERCURY.lm : SODIUM_LM;
    const tint = kind === 'led' ? LED_TINT() : mercury ? RF_.Era.MERCURY.rgb.map((v, i, c) => v / lum(c)) : SODIUM_TINT();   // (tint and lumens unchanged by the cone-only profile)
    const cand = [];
    for (const L of lampsOf(world.objects)) {
      if (L.kind !== 'street' || !L.street) continue;
      let d = [L.x - eye[0], L.y - eye[1], L.z - eye[2]]; const r = Math.hypot(d[0], d[1], d[2]);
      if (fr) { const e = fr.carFromWorld.elements; d = [e[0] * d[0] + e[3] * d[1] + e[6] * d[2], e[1] * d[0] + e[4] * d[1] + e[7] * d[2], e[2] * d[0] + e[5] * d[1] + e[8] * d[2]]; }   // car frame
      if (d[0] < 1 || r < 0.5) continue;   // behind the eye, or at it
      cand.push({ L, r });
    }
    cand.sort((a, b) => a.r - b.r);
    const near = cand.slice(0, LAMP_CONE_MAX);
    lcr.list = cand.slice(0, LCR_MAX).map(({ L }) => ({ L, floor: fr ? L.z - PASS_HEAD_Z : 0 })); lcr.tint = tint; lcr.scale = lampLm / 1000;   // LCR: up to LCR_MAX lamps (one mesh each)
    const U = mat.uniforms;
    U.size.value.set(p.w, p.h); U.tanH.value = Math.tan(p.hfov * Math.PI / 360);
    U.eyeP.value.set(eye[0], eye[1], eye[2]); U.sigma.value = sigma;
    if (fr) U.coneR.value.copy(fr.worldFromCar); else U.coneR.value.identity();
    U.rMin.value = D.SCAT.rMin; { const wx = D.weatherOf(p.look), ph = wx && wx.phase; U.gHG.value = ph ? ph.gFwd : LAMP_CONE_G; U.gB.value = ph ? ph.gBack : 0; U.wB.value = ph ? 1 - ph.wFwd : 0; wxDefine(!!ph); }   /* WX: the weather type's phase; legacy = HG g 0.6, WX undefined */ U.gain.value = p.lampConeGain != null ? +p.lampConeGain : 1;   // LAMP-CONE-OBJECTS gain: brightness only
    U.coneTab4.value = tableFor(cls, kind);
    near.forEach(({ L }, i) => {
      U.cLamp.value[i].set(L.x, L.y, L.z); U.cSt.value[i].set(L.street[0], L.street[1]);
      U.cTint.value[i].set(tint[0], tint[1], tint[2]); U.cScale.value[i] = lampLm / 1000;
      U.cFloor.value[i] = fr ? L.z - PASS_HEAD_Z : 0;   // the pass head is PASS_HEAD_Z above the road under it (lift() put the road height in z)
    });
    U.nLamp.value = near.length;
    // frenchie (signalConesOn): the volumetric signal cones — a second lamp list for the second draw (below), same uniforms refilled
    const sigOn = !!(p.look && p.look.signalConesOn);
    const sigCand = [];
    if (sigOn) for (const L of signalConeLamps(world.objects, true)) {
      let d = [L.x - eye[0], L.y - eye[1], L.z - eye[2]]; const r = Math.hypot(d[0], d[1], d[2]);
      if (fr) { const e = fr.carFromWorld.elements; d = [e[0] * d[0] + e[3] * d[1] + e[6] * d[2], e[1] * d[0] + e[4] * d[1] + e[7] * d[2], e[2] * d[0] + e[5] * d[1] + e[8] * d[2]]; }
      if (d[0] < 1 || r < 0.5) continue;
      sigCand.push({ L, r });
    }
    sigCand.sort((a, b) => a.r - b.r);
    const sigNear = sigCand.slice(0, LAMP_CONE_MAX);
    const sigList = sigNear.map(({ L, r }) => ({ x: L.x, y: L.y, z: L.z, r: +r.toFixed(2), kind: 'signal' }));
    last.signals = sigList;
    return Object.assign(near.map(({ L, r }) => ({ x: L.x, y: L.y, z: L.z, r: +r.toFixed(2) })), { signals: sigList });
  }
  return {
    // Called once per frame by drive-three.js before the blit. Off or clear air: returns with no GL state change.
    draw(p, world, target, fr) {
      if (p.lampCone !== 'on') { last = { on: 0, count: 0, sigma: 0, lamps: [] }; return; }
      const sigma = D.sigmaOf(p.look || {});
      last = { on: 1, count: 0, sigma, lamps: [] };
      if (!(sigma > 0)) return;   // clear air: no mist, so no cone
      if (!mat) setup();
      last.lamps = build(p, world, sigma, fr || null); last.count = last.lamps.length; last.objects = false;
      if (!last.count && !(last.signals && last.signals.length)) return;   // frenchie (signalConesOn): signal-only frames draw too
      const ac = renderer.autoClear; renderer.autoClear = false;
      const limited = !!target.depthTexture && (depthMode === 'on' || (depthMode === 'auto' && !!fr));
      last.depthLimited = limited; lastDepthTarget = limited ? target : null;
      if (lcrOn(p)) renderer.setRenderTarget(target);   // LCR: the street lamps are drawn later, at low res (drawLow); only the signal draw below stays here
      else if (limited) { copyDepth(target); renderer.setRenderTarget(target); renderer.render(depthScene, camera); }
      else { renderer.setRenderTarget(target); renderer.render(scene, camera); }
      // frenchie (signalConesOn): second draw for the lit signal heads — same shader, the signal table + per-lamp face normal/tint/scale. OFF: last.signals is empty, no GL change.
      if (last.signals && last.signals.length) {
        sigCtx = { p, world, fr };   // SIGOBJ: the object pass refills the same uniforms
        const restore = fillSig(p, world, fr);
        renderer.render(sigScene, camera);   // SIGFIX: the signal variant
        restore();
      }
      renderer.autoClear = ac;
      renderer.resetState(); renderer.setRenderTarget(target);
    },
    setDepthMode(m) { depthMode = m === 'on' || m === 'off' ? m : 'auto'; return depthMode; },   // test hook: see the header
    // LAMP-CONE-OBJECTS: after the objects are drawn into the object target (drive-three.js render), add the cone to object pixels up to each
    // object's own distance. Leaves the bound target as it was for off / no-lamp frames (no GL change), so the off frame stays byte-identical.
    drawObjects(p, src) {
      if (p.lampCone !== 'on' || !last.on || !(last.sigma > 0) || !last.count || !objMat || lcrOn(p)) return;   // LCR: the low-res path does the objects itself
      if (!objOn) return;   // test switch (drive-three.js hook lampConeObjects): off = the pre-fix frame. Production never sets it; default on.
      const W = src.width, H = src.height;
      if (!objTarget || objTarget.width !== W || objTarget.height !== H) {
        if (objTarget) objTarget.dispose();
        objTarget = new T.WebGLRenderTarget(W, H, { type: T.FloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
      }
      mat.uniforms.size.value.set(W, H);   // shared with objMat; the ground pass sets it again next frame
      objMat.uniforms.uObj.value = src.texture; objMat.uniforms.uDepth.value = src.depthTexture; lastSrc = src;
      const ac = renderer.autoClear; renderer.autoClear = false;
      renderer.setRenderTarget(objTarget); renderer.render(objScene, camera);
      renderer.autoClear = ac;
      last.objects = true;
      return objTarget;
    },
    // Test hooks (inert in production: nothing calls them except the test hook in drive-three.js).
    setObjects(on) { objOn = !!on; return objOn; },
    setReach(n) { if (mat) mat.uniforms.reach.value = n > 0 ? n : 0; return n; },
    setCap(t) { if (objMat) objMat.uniforms.objCap.value = t > 0 ? t : 0; return t; },
    // Cost of the object-pass draw alone (GPU timer query, scratch target). Call after a frame with lampCone on and the objects drawn.
    async timeObjects(gl, repeats = 8) {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return { gpuMs: null, reason: 'timer extension unavailable' };
      if (!objMat || !lastSrc) return { gpuMs: null, reason: 'no object-pass frame yet' };
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return { gpuMs: null, reason: 'another timer is active' };
      const W = lastSrc.width, H = lastSrc.height;
      const scratch = new T.WebGLRenderTarget(W, H, { type: T.FloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
      const query = gl.createQuery(); mat.uniforms.size.value.set(W, H); objMat.uniforms.uObj.value = lastSrc.texture; objMat.uniforms.uDepth.value = lastSrc.depthTexture;
      renderer.resetState(); renderer.setRenderTarget(scratch); const ac = renderer.autoClear; renderer.autoClear = false;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query); for (let i = 0; i < repeats; i++) renderer.render(objScene, camera); gl.endQuery(ext.TIME_ELAPSED_EXT);
      renderer.autoClear = ac; renderer.setRenderTarget(null); renderer.resetState(); gl.flush(); scratch.dispose();
      for (let i = 0; i < 300; i++) { await new Promise((r) => setTimeout(r, 10)); if (gl.getParameter(ext.GPU_DISJOINT_EXT)) { gl.deleteQuery(query); return { gpuMs: null, reason: 'disjoint GPU timer' }; } if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) { const ns = gl.getQueryParameter(query, gl.QUERY_RESULT); gl.deleteQuery(query); return { gpuMs: ns / 1e6 / repeats, repeats, W, H }; } }
      gl.deleteQuery(query); return { gpuMs: null, reason: 'timer timeout' };
    },
    state() { return last; },
    drawSignalObjects,   // SIGOBJ
    lowMode: lcrOn, drawLow, lowStat() { return lcr.stat; },   // LCR (option lampConeRes)
    _uniformsForTest() {
      if (!mat) return null;
      return {
        nLamp: mat.uniforms.nLamp.value,
        cLamp: mat.uniforms.cLamp.value.map((q) => ({ x: q.x, y: q.y, z: q.z })),
        cSt: mat.uniforms.cSt.value.map((q) => ({ x: q.x, y: q.y })),
        cTint: mat.uniforms.cTint.value.map((q) => ({ x: q.x, y: q.y, z: q.z })),
        cScale: Array.from(mat.uniforms.cScale.value),
        cFloor: Array.from(mat.uniforms.cFloor.value),
      };
    },
    // Cost hook (test only): GPU ms per draw of this pass with n lamps (timer query on a scratch target). Call after a frame with lampCone on.
    // If the scene has fewer than n lit street lamps, the last lamp's uniforms are repeated: the loop cost does not depend on which lamp it is.
    async time(gl, n, repeats = 8) {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return { gpuMs: null, reason: 'timer extension unavailable' };
      if (!mat || !last.lamps || !last.lamps.length) return { gpuMs: null, reason: 'no frame with lampCone on yet' };
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return { gpuMs: null, reason: 'another timer is active' };
      const U = mat.uniforms, have = U.nLamp.value;
      const dup = Math.min(n, LAMP_CONE_MAX);
      for (let i = have; i < dup; i++) { U.cLamp.value[i].copy(U.cLamp.value[have - 1]); U.cSt.value[i].copy(U.cSt.value[have - 1]); U.cTint.value[i].copy(U.cTint.value[have - 1]); U.cScale.value[i] = U.cScale.value[have - 1]; U.cFloor.value[i] = U.cFloor.value[have - 1]; }
      U.nLamp.value = dup;
      const size = U.size.value;
      const scratch = new T.WebGLRenderTarget(size.x, size.y, { type: T.HalfFloatType, depthBuffer: false });
      const query = gl.createQuery();
      renderer.resetState(); renderer.setRenderTarget(scratch); const ac = renderer.autoClear; renderer.autoClear = false;
      // CD: on a depth-limited frame the timed work is what draw() runs: the depth blit, then the cone draw (into the scratch target; the blend is the same).
      const useD = !!last.depthLimited && !!lastDepthTarget;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      for (let i = 0; i < repeats; i++) {
        if (useD) { copyDepth(lastDepthTarget); renderer.setRenderTarget(scratch); renderer.render(depthScene, camera); }
        else renderer.render(scene, camera);
      }
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      renderer.autoClear = ac; renderer.setRenderTarget(null); renderer.resetState(); gl.flush();
      U.nLamp.value = have; scratch.dispose();
      for (let i = 0; i < 300; i++) { await new Promise((r) => setTimeout(r, 10)); if (gl.getParameter(ext.GPU_DISJOINT_EXT)) { gl.deleteQuery(query); return { gpuMs: null, reason: 'disjoint GPU timer', n: dup }; } if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) { const gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 / repeats; gl.deleteQuery(query); return { gpuMs, repeats, n: dup, dupFrom: have, depthPath: useD }; } }
      gl.deleteQuery(query); return { gpuMs: null, reason: 'timer timeout', n: dup };
    },
  };
}
