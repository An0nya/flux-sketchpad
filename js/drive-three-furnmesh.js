/* PROTOTYPE (options meshLamps, meshSigns; branch proto/mesh-trees, 12-02): pass street-lamp poles and warning signs as instanced meshes, on the
   shared furniture kit (drive-three-kitmesh.js). drive-touge.js world() builds the records (world().furn); the traced pole, arm and sign board
   stay in the world marked meshed, for the CPU glare / auto-high-beam users, and leave the GPU draw.

   Lamp ('lamp'): frame x along the road, y from the pole base to the ground under the head (sheared: |y| spans the 0.8 m arm, its z part the
   ground rise, so the housing lands over the traced lens on any bank), z up. Tapered pole, base plate, a curved arm, and a cobra-head housing
   whose lowest point (6.92 m) stays above the light (6.85 m): the street-lamp map looks straight down from the light and clips everything
   above it, so the lamp never shadows its own road. The glowing lens is still the traced 'lamp-head' ellipsoid (glare, AHB and the lamp
   light read it).

   Signs ('sign-us-L' | 'sign-us-R' | 'sign-eu-L' | 'sign-eu-R'): frame x along the road (direction of travel), y to the left, z up; the board
   faces back down the road (-x), toward the approaching car, like the traced board. US: a 0.9 m yellow diamond with a black edge. EU: a
   0.9 m white triangle with a red border. Symbol: a curve arrow for the next bend, L or R (drive-touge.js reads the route curvature ahead).
   The symbol and border are their own flat pieces just in front of the sheeting (3 to 6 mm), so no texture. */
import { shapeBuilder, kitMeshes, MAT } from './drive-three-kitmesh.js';
const POLE = MAT('pole'), BACK = MAT('sign-back'), DARK = MAT('cloth-dark'), YEL = MAT('sign-yellow'), WHITE = MAT('sign-white'), RED = MAT('sign-red');

function lamp() {
  const B = shapeBuilder();
  B.box(-0.14, 0.14, -0.14, 0.14, -0.05, 0.025, POLE);                                         // base plate
  B.tube([[0, 0, -0.3], [0, 0, 3.3], [0, 0, 6.6]], [0.085, 0.07, 0.055], 8, POLE);              // tapered pole
  const arm = [], ar = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; arm.push([0, 0.3 - 0.3 * Math.cos(a), 6.6 + 0.3 * Math.sin(a)]); ar.push(0.045 - 0.006 * i / 6); }
  arm.push([0, 0.46, 6.93], [0, 0.62, 6.955]); ar.push(0.036, 0.032);                           // curve up and out, then a slight rise to the head
  B.tube(arm, ar, 8, POLE);
  // cobra-head housing: the upper half of an ellipsoid round the lens (semi-axes 0.32 across, 0.40 along the arm, 0.10 up), open underneath
  const cy = 0.8, z0 = 6.92, NL = 5, NA = 16, base = B.count;
  for (let j = 0; j <= NL; j++) { const t = (j / NL) * Math.PI / 2, rr = Math.cos(t), zz = z0 + 0.1 * Math.sin(t);
    for (let k = 0; k < NA; k++) { const a = 2 * Math.PI * k / NA; B.v(0.32 * rr * Math.cos(a), cy + 0.40 * rr * Math.sin(a), zz, POLE); } }
  for (let j = 0; j < NL; j++) for (let k = 0; k < NA; k++) { const a = base + j * NA + k, b = base + j * NA + (k + 1) % NA; B.quad(a, b, b + NA, a + NA); }
  return B.finish();
}

// a stroke of half width w along a polyline in board coordinates (u to the viewer's right, z up), as a strip at depth x
function stroke(B, x, P, w, m) {
  const A = [], C = [];
  for (let i = 0; i < P.length; i++) {
    const p = P[Math.max(0, i - 1)], q = P[Math.min(P.length - 1, i + 1)], tu = q[0] - p[0], tz = q[1] - p[1], L = Math.hypot(tu, tz), nu = -tz / L, nz = tu / L;
    A.push([P[i][0] + w * nu, P[i][1] + w * nz]); C.push([P[i][0] - w * nu, P[i][1] - w * nz]);
  }
  B.strip(x, A.map(([u, z]) => [-u, z]), C.map(([u, z]) => [-u, z]), m);   // board u (viewer's right) is -y in the sign frame
}
// curve arrow for a right bend (dir 1) or left (dir -1), centred on (0, zc), scaled by s
function arrow(B, x, zc, s, dir) {
  const P = [[-0.13, -0.32], [-0.13, 0]];
  for (let i = 1; i <= 6; i++) { const a = Math.PI - (i / 6) * Math.PI / 2; P.push([0.04 + 0.17 * Math.cos(a), 0.17 * Math.sin(a)]); }
  P.push([0.15, 0.17]);
  const pt = ([u, z]) => [dir * u * s, zc + z * s];
  stroke(B, x, P.map(pt), 0.05 * s, DARK);
  B.fan(x, [[0.32, 0.17], [0.13, 0.31], [0.13, 0.03]].map(pt).map(([u, z]) => [-u, z]), DARK);   // arrow head
}

function sign(key) {
  const B = shapeBuilder(), eu = key.includes('-eu-'), dir = key.endsWith('-R') ? 1 : -1;
  const XB = -0.05, XF = XB - 0.003, XE = XB - 0.0045, XS = XB - 0.006;   // back plate, sheeting, border, symbol (toward the car)
  const flip = (pts) => pts.map(([u, z]) => [-u, z]);
  const dbg = globalThis.SL_SIGN_DEBUG || '';   /* debug: 'nopost' | 'noback' leaves that part out (read at first build) */
  if (!eu) {
    const zc = 2.25, h = 0.636, hi = h - 0.035;
    if (dbg !== 'nopost') B.tube([[0, 0, -0.3], [0, 0, zc + 0.4]], [0.035, 0.035], 8, BACK);
    B.box(-0.045, XB, -0.05, 0.05, zc - 0.35, zc + 0.35, BACK);                                   // mounting rail between post and board
    const D = (r) => [[0, zc + r], [r, zc], [0, zc - r], [-r, zc]];
    if (dbg !== 'noback') B.fan(XB, flip(D(h)), BACK); B.fan(XF, flip(D(h)), YEL);
    const o = D(h), n = D(hi); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.strip(XE, flip([o[i], o[j]]), flip([n[i], n[j]]), DARK); }   // black edge
    arrow(B, XS, zc - 0.02, 1, dir);
  } else {
    const a = 0.9, zc = 2.45, R = a / Math.sqrt(3), k = (a / (2 * Math.sqrt(3)) - 0.085) / (a / (2 * Math.sqrt(3)));   // circumradius; inner triangle scale for an 85 mm border
    B.tube([[0, 0, -0.3], [0, 0, zc + 0.3]], [0.035, 0.035], 8, BACK);
    B.box(-0.045, XB, -0.05, 0.05, zc - 0.3, zc + 0.25, BACK);
    const Tr = (r) => [0, 1, 2].map((i) => { const t = Math.PI / 2 + i * 2 * Math.PI / 3; return [r * Math.cos(t), zc + r * Math.sin(t)]; });
    B.fan(XB, flip(Tr(R)), BACK); B.fan(XF, flip(Tr(R)), WHITE);
    const o = Tr(R), n = Tr(R * k); for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; B.strip(XE, flip([o[i], o[j]]), flip([n[i], n[j]]), RED); }   // red border
    arrow(B, XS, zc - 0.07, 0.62, dir);
  }
  return B.finish();
}

const build = (key) => key === 'lamp' ? lamp() : sign(key);
export const furnGeometry = build;   // test hook: the geometry of one key
// records: [{ key, o, x, y, z }] (drive-touge.js world().furn); caster keys furn-lamp, furn-sign-...
export function furnMeshes(scene, uniforms) { return kitMeshes(scene, uniforms, build, [['lamp'], ['sign-us-L', 'sign-us-R', 'sign-eu-L', 'sign-eu-R']], 'furn-'); }
