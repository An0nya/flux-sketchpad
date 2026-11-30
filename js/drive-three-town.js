// TOWN (option distantLights, 11-30, Anya: "the cliff is just a void"): distant town and farm lights in the valley below the mountain pass.
// Pass frames only (p.touge); off = nothing is created or drawn, so the frame is unchanged.
//
// What it is: ~1000 fixed point lights in ABSOLUTE route coordinates (RF.Touge.absPose: tile 0 at the origin, heading +x), so they swing
// round as the road turns and shift slowly as you drive. Four towns (Gaussian clusters) and scattered farms, 7-16 km from the origin (the
// road stays within ~2.4 km of it), on a valley floor VALLEY_Z below the pass start (the road climbs ~5 m per 1.6 km lap).
// Drawn as 2x2 px points into the pass scene before the ribbon (depth test on, no depth write, behind everything): the ribbon and the object
// layer cover them, the sky does not.
// Brightness: each light is a point of I cd toward us; at distance d its illuminance is I / d^2 x exp(-sigma d), spread over the point's
// 4 pixels: L = E / (4 x pixel solid angle) cd/m^2. sigma = the weather's, floored at clear air (3.912 / CLEAR_VIS).
// ASSUMPTIONS (tunable, not measured): I log-uniform 15-400 cd (cut-off street lights seen near the horizon, lit windows, yard lights);
// colours 45 % sodium, 40 % warm LED, 15 % cool LED; CLEAR_VIS 40 km; VALLEY_Z -350 m; layout from a fixed seed.
// Not modelled: the sky glow over each town (at this display exposure, white 5 cd/m^2, a realistic ~0.005 cd/m^2 dome is under 0.1 %),
// glare spikes on the points, the moon.
import * as T from '../vendor/three/three.module.min.js';

export const TOWN_N_MAX = 1200, VALLEY_Z = -350, CLEAR_VIS = 40000, TOWN_GAIN = 1;
const TOWNS = [   // azimuth (rad), distance from the origin (m), radius (m), lights
  [0.4, 9000, 900, 320], [2.3, 12500, 1400, 420], [3.9, 7200, 500, 140], [5.3, 15500, 1100, 220],
];
const FARMS = 100;   // towns 1100 + farms 100 = TOWN_N_MAX

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The light list: Float32Array of x, y, z (absolute), I (cd), r, g, b per light. Deterministic.
export function townLights() {
  const R = rng(1130), out = [], gauss = () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  const colour = () => { const u = R(); return u < 0.45 ? [1, 0.58, 0.22] : u < 0.85 ? [1, 0.9, 0.75] : [0.85, 0.92, 1]; };
  const cd = () => 15 * Math.pow(400 / 15, R());
  const push = (x, y, z) => { const c = colour(); out.push(x, y, z, cd(), c[0], c[1], c[2]); };
  for (const [az, d, r, n] of TOWNS) {
    const cx = d * Math.cos(az), cy = d * Math.sin(az);
    for (let i = 0; i < n; i++) push(cx + gauss() * r * 0.6, cy + gauss() * r * 0.6, VALLEY_Z + R() * 25);
  }
  for (let i = 0; i < FARMS; i++) { const az = R() * 2 * Math.PI, d = 4000 + R() * 12000; push(d * Math.cos(az), d * Math.sin(az), VALLEY_Z + R() * 120); }
  return new Float32Array(out.slice(0, TOWN_N_MAX * 7));
}

const VERT = `uniform vec3 eye; uniform float tanH; uniform vec2 size; uniform mat3 carFromWorld;
uniform vec3 carAbs; uniform vec2 headCS; uniform float z0, sigmaT, pixSr, gainT;
attribute vec4 light; attribute vec3 tint; varying vec3 vC;
void main() {
  vec2 d = light.xy - carAbs.xy;
  vec3 w = vec3(d.x * headCS.x + d.y * headCS.y, -d.x * headCS.y + d.y * headCS.x, light.z - z0);   // absolute -> the pass world frame (the car's route frame)
  vec3 r = w - eye; float dist = length(r); vec3 q = carFromWorld * r;
  float E = light.w / (dist * dist) * exp(-sigmaT * dist);
  vC = tint * gainT * E / (4.0 * pixSr);
  gl_PointSize = 2.0;
  gl_Position = q.x > 1.0 ? vec4(-q.y / tanH, q.z / (tanH * size.y / size.x), 0.999995 * q.x, q.x) : vec4(0.0, 0.0, 2.0, 1.0);   // behind us: outside the clip volume
}`;
const FRAG = 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }';

// u: the pass uniforms (eye, tanH, size, carFromWorld are read, never written). Returns { update(p, dist, sigma), stat }.
export function createTown(scene, u) {
  let pts = null; const stat = { on: 0, n: 0 };
  const own = { carAbs: { value: new T.Vector3() }, headCS: { value: new T.Vector2(1, 0) }, z0: { value: 0 }, sigmaT: { value: 0 }, pixSr: { value: 1 }, gainT: { value: TOWN_GAIN } };
  function build() {
    const L = townLights(), n = L.length / 7, light = new Float32Array(n * 4), tint = new Float32Array(n * 3), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { light.set([L[i * 7], L[i * 7 + 1], L[i * 7 + 2], L[i * 7 + 3]], i * 4); tint.set([L[i * 7 + 4], L[i * 7 + 5], L[i * 7 + 6]], i * 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('light', new T.BufferAttribute(light, 4)); g.setAttribute('tint', new T.BufferAttribute(tint, 3));
    const m = new T.ShaderMaterial({ uniforms: Object.assign({ eye: u.eye, tanH: u.tanH, size: u.size, carFromWorld: u.carFromWorld }, own), vertexShader: VERT, fragmentShader: FRAG, depthTest: true, depthWrite: false, transparent: true, blending: T.AdditiveBlending });
    pts = new T.Points(g, m); pts.frustumCulled = false; pts.renderOrder = -0.5; scene.add(pts); stat.n = n;
  }
  return {
    stat,
    update(p, dist, sigma) {
      const on = !!(p.touge && p.look && p.look.distantLights === 'on' && globalThis.RF && RF.Touge && RF.Touge.absPose);
      stat.on = on ? 1 : 0;
      if (!on) { if (pts) pts.visible = false; return; }
      if (!pts) build();
      pts.visible = true;
      const P = RF.Touge.absPose(dist), tanH = u.tanH.value, W = u.size.value.x;
      own.carAbs.value.set(P.x, P.y, 0); own.headCS.value.set(Math.cos(P.a), Math.sin(P.a));
      own.z0.value = RF.Touge.profile(dist).z;   // the pass world's z is the profile minus the car's (drive-touge.js elevate)
      own.sigmaT.value = Math.max(sigma || 0, 3.912 / CLEAR_VIS);
      own.pixSr.value = Math.pow(2 * tanH / W, 2);   // one pixel's solid angle near the centre
    },
  };
}
