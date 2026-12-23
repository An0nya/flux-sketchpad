/* Deer and people as meshes (option meshActors, 12-23). D.Models.build() already poses a skeleton every frame (feet planted, two-link knees, arms, the
   deer's head and bolt); this wraps a skin round those joints: each limb is one lofted tube through its joints, so knees and hocks bend without seams or
   bone weights. At most MAX actors are near the car, so the skin is rebuilt on the CPU each frame into one fixed buffer (no geometry is ever recreated).
   Materials are per vertex, lighting is the drive's shade() through the kit shader. The deer's eyes stay the traced retroreflecting discs.
   Shapes are modelled by eye from general proportions (adult about 1.75 m; roe / white-tailed size deer), not from measurements. */
import * as T from '../vendor/three/three.module.min.js';
import { kitShaders, MAT } from './drive-three-kitmesh.js';
const MAX_V = 60000, MAX_I = 260000;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const L = Math.hypot(...a) || 1; return [a[0] / L, a[1] / L, a[2] / L]; }, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function skinBuilder() {
  const pos = [], nor = [], mat = [], idx = [];
  // rings: [{ c, u, v, a, b, m }] centre, two axes with radii a and b, material from this ring to the next. map: local point -> world point.
  function loft(rings, n, map) {
    const R = rings.length, P = rings.map((r) => { const { c, u, v } = r, row = new Array(n); for (let k = 0; k < n; k++) { const t = 2 * Math.PI * k / n, x = Math.cos(t) * r.a, y = Math.sin(t) * r.b; row[k] = map([c[0] + x * u[0] + y * v[0], c[1] + x * u[1] + y * v[1], c[2] + x * u[2] + y * v[2]]); } return row; }), C = rings.map((r) => map(r.c));
    const N = P.map((row, i) => { const hi = P[Math.min(i + 1, R - 1)], lo = P[Math.max(i - 1, 0)], c = C[i], out = new Array(n);
      for (let k = 0; k < n; k++) {
        const p = row[k], A = hi[k], B = lo[k], E = row[(k + 1) % n], F = row[(k + n - 1) % n], ax = A[0] - B[0], ay = A[1] - B[1], az = A[2] - B[2], bx = E[0] - F[0], by = E[1] - F[1], bz = E[2] - F[2];
        let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const L = Math.hypot(x, y, z);
        if (L < 1e-9) out[k] = unit(sub(C[i], C[i === 0 ? 1 : i - 1])); else { x /= L; y /= L; z /= L; const g = x * (p[0] - c[0]) + y * (p[1] - c[1]) + z * (p[2] - c[2]) < 0 ? -1 : 1; out[k] = [g * x, g * y, g * z]; }   // a closed tip points along the loft
      } return out; });
    const put = (i, m) => { const b = mat.length; for (let k = 0; k < n; k++) { pos.push(...P[i][k]); nor.push(...N[i][k]); mat.push(m); } return b; };
    const mid = Math.floor((R - 1) / 2), e1 = sub(P[mid][1], P[mid][0]), e2 = sub(P[mid + 1][1], P[mid][0]), flip = dot(cross(e1, e2), add(N[mid][0], N[mid][1])) < 0;   // front faces outward
    let prev = -1, pm = -1;
    for (let i = 0; i + 1 < R; i++) { const m = rings[i].m, a = pm === m ? prev : put(i, m), b = put(i + 1, m); for (let k = 0; k < n; k++) { const q = (k + 1) % n; if (flip) idx.push(a + k, b + q, a + q, a + k, b + k, b + q); else idx.push(a + k, a + q, b + q, a + k, b + q, b + k); } prev = b; pm = m; }
  }
  // a limb through joints: pts [[x,y,z]...], radius and material per joint; Catmull-Rom between joints, rings square to the path
  function limb(pts, rad, mats, n, map, steps = 3) {
    const L = pts.length, at = (i) => pts[Math.max(0, Math.min(L - 1, i))], c = [], r = [], ms = [];
    for (let i = 0; i + 1 < L; i++) for (let s = 0; s < steps; s++) { const t = s / steps, [a, b, d, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      c.push(b.map((_, j) => .5 * (2 * b[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * t * t + (3 * b[j] - a[j] - 3 * d[j] + e[j]) * t * t * t))); r.push(rad[i] + (rad[i + 1] - rad[i]) * t); ms.push(mats[i]); }
    c.push(pts[L - 1]); r.push(rad[L - 1]); ms.push(mats[L - 2]);
    // rounded ends: two smaller rings past each end, so no limb is an open tube
    for (const end of [0, 1]) { const i = end ? c.length - 1 : 0, d = unit(sub(c[i], c[end ? i - 1 : 1])), p = c[i], q = r[i], m = ms[i]; const e = [[add(p, d, q * .55), q * .8], [add(p, d, q * .8), q * .02]];
      if (end) for (const [a, b] of e) { c.push(a); r.push(b); ms.push(m); } else for (const [a, b] of e) { c.unshift(a); r.unshift(b); ms.unshift(m); } }
    let u = null; loft(c.map((p, i) => { const t = unit(sub(c[Math.min(i + 1, c.length - 1)], c[Math.max(i - 1, 0)])); u = unit(u ? cross(cross(t, u), t) : cross(t, Math.abs(t[0]) < .9 ? [1, 0, 0] : [0, 1, 0])); return { c: p, u, v: cross(t, u), a: r[i], b: r[i], m: ms[i] }; }), n, map);
  }
  return { loft, limb, pos, nor, mat, idx };
}
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const stack = (rows, m, cy = 0) => rows.map(([z, cx, a, b, mm]) => ({ c: [cx, cy, z], u: X, v: Y, a, b, m: mm === undefined ? m : mm }));   // rings lying flat, stacked up z

function person(B, q) {
  const M = q.mats, torso = MAT(M.torso), legs = MAT(M.legs), skin = MAT('skin'), tape = MAT('hivis-tape'), shoe = MAT('tyre'), hair = MAT(q.look % 3 === 1 ? 'fur' : 'cloth-dark'), k = .94 + .11 * ((q.look >>> 4) % 16) / 15, map = (p) => q.point([p[0] * k, p[1] * k, p[2] * k]);
  const band = !!M.vest || !!M.strips, t = (z0, z1) => (z) => band && z >= z0 && z < z1;
  const isTape = (z) => t(1.0, 1.055)(z) || t(1.25, 1.305)(z);
  B.loft(stack([[.79, 0, .02, .02], [.775, 0, .124, .172], [.80, 0, .128, .178], [.88, 0, .128, .180], [1.0, .003, .112, .162], [1.055, .005, .110, .160], [1.14, .008, .114, .168], [1.25, .010, .124, .186], [1.305, .010, .126, .194], [1.37, .004, .120, .204], [1.425, -.004, .100, .186], [1.47, -.008, .072, .118], [1.50, -.008, .056, .064]].map((r) => [...r, isTape(r[0]) ? tape : torso]), torso), 18, map);
  B.loft(stack([[1.47, -.006, .050, .052], [1.55, .006, .047, .050], [1.555, .020, .058, .048], [1.58, .024, .082, .058], [1.63, .016, .096, .070], [1.68, .010, .100, .076], [1.73, .004, .092, .072], [1.765, 0, .064, .052], [1.785, 0, .004, .004]], skin), 14, map);
  B.loft([[-.142, .004, .0], [-.136, .018, .010], [-.118, .024, .016], [-.10, .026, .016]].map(([dx, a, b]) => ({ c: [-dx, 0, 1.635], u: Y, v: Z, a: Math.max(a * .6, .001), b: Math.max(b * 1.6, .001), m: skin })), 6, map);   // nose
  B.loft(stack([[1.575, -.040, .062, .066], [1.63, -.030, .080, .078], [1.69, -.014, .096, .083], [1.74, -.004, .098, .079], [1.785, -.002, .068, .056], [1.803, -.002, .004, .004]], hair), 14, map);
  if (q.look % 4 === 2) { const pack = MAT(['cp-1', 'cp-2', 'cp-5'][(q.look >>> 8) % 3]); B.loft(stack([[1.02, -.17, .002, .002], [1.02, -.17, .075, .125], [1.12, -.185, .092, .140], [1.32, -.18, .086, .138], [1.42, -.165, .056, .110], [1.45, -.155, .002, .002]], pack), 12, map); }
  for (const g of q.legs) {
    const { hip, knee, ankle, foot: f } = g, shin = (s) => mix(knee, ankle, s), sy = Math.sign(hip[1]), pts = [[hip[0], sy * .075, hip[2] - .02], mix(hip, knee, .45), knee, shin(.4), shin(.78), shin(.92), ankle];
    B.limb(pts, [.080, .083, .062, .060, .050, .049, .047], [legs, legs, legs, legs, M.strips ? tape : legs, legs], 12, map);
    const y = ankle[1], z = f[2], S = (x, dz, a, b, m = shoe) => ({ c: [f[0] + x, y, z + dz], u: Y, v: Z, a, b, m });
    B.loft([S(-.095, 0, .004, .004), S(-.085, .002, .030, .036), S(-.03, .008, .040, .048), S(.04, .0, .045, .040, M.strips ? tape : shoe), S(.11, -.012, .046, .030), S(.16, -.02, .034, .020), S(.178, -.022, .004, .004)], 10, map);
  }
  for (const a of q.arms) {
    const { shoulder, elbow, hand } = a, fore = (s) => mix(elbow, hand, s);
    B.limb([[shoulder[0], Math.sign(shoulder[1]) * .165, shoulder[2] - .015], [shoulder[0] * .7 + elbow[0] * .3, Math.sign(shoulder[1]) * .225, 1.33 + .0 * shoulder[2]], mix(shoulder, elbow, .6), elbow, fore(.55), fore(.8), fore(.95)], [.058, .062, .052, .046, .042, .040, .036], [torso, torso, torso, torso, M.strips ? tape : torso, torso], 10, map);
    B.limb([fore(.93), hand, add(hand, [.012, 0, -.075])], [.027, .040, .010], [skin, skin], 8, map, 2);
  }
}
function deer(B, q) {
  const fur = MAT('fur'), white = MAT('cloth-light'), hoof = MAT('tyre'), { F, lift: z, flex } = q, map = (p) => q.point([p[1], -F * p[0], p[2]]);   // body frame: x forward, y to one side, z up
  const ring = ([x, zc, a, b, m]) => ({ c: [x, 0, zc + z + (x < -.1 ? flex * Math.min(1, (-.1 - x) / .3) : 0)], u: Y, v: Z, a, b, m: m === undefined ? fur : m });
  B.loft([[-.625, 1.10, .003, .003, white], [-.61, 1.10, .055, .075, white], [-.57, 1.08, .115, .155], [-.46, 1.055, .170, .225], [-.32, 1.045, .186, .240], [-.12, 1.035, .178, .222], [.08, 1.015, .186, .238], [.24, 1.005, .182, .250], [.36, 1.03, .150, .225], [.45, 1.07, .100, .160], [.50, 1.09, .004, .006]].map(ring), 18, map);
  B.limb([[-.60, 0, 1.17 + z + flex], [-.665, 0, 1.13 + z + flex], [-.70, 0, 1.03 + z + flex]], [.034, .040, .006], [fur, fur], 8, map, 2);
  B.limb([[-.612, 0, 1.13 + z + flex], [-.655, 0, 1.09 + z + flex], [-.685, 0, 1.01 + z + flex]], [.030, .036, .005], [white, white], 8, map, 2);
  // head frame: -x to the muzzle, y across, z up, turned by the pose's angle about its own centre
  const drop = Math.pow(1 - q.up, 2) * .75, cd = Math.cos(drop), sd = Math.sin(drop), H = (p) => q.head([p[0] * cd - p[2] * sd, p[1], p[2] * cd + p[0] * sd]), hy = -F * .04;
  const poll = H([.05, hy, .0]), chest = q.body([.30, 0, 1.12 + z]), up1 = q.body([.44, 0, 1.24 + z - .10 * (1 - q.up)]);
  B.limb([chest, up1, mix(up1, poll, .6), poll], [.150, .112, .080, .062], [fur, fur, fur], 14, q.point);
  const hr = ([x, dz, a, b, m]) => ({ c: H([x, hy, dz]), u: unit(sub(H([x, hy + 1, dz]), H([x, hy, dz]))), v: unit(sub(H([x, hy, dz + 1]), H([x, hy, dz]))), a, b, m: m === undefined ? fur : m });
  B.loft([[.105, .02, .004, .004], [.085, .02, .045, .050], [.03, .025, .066, .074], [-.05, .025, .068, .080], [-.11, .015, .058, .068], [-.17, -.005, .042, .050], [-.23, -.015, .035, .041], [-.262, -.017, .031, .034, hoof], [-.285, -.018, .020, .020, hoof], [-.292, -.018, .002, .002, hoof]].map(hr), 14, q.point);
  for (const s of [-1, 1]) {   // ears: flat leaves, out and back; antlers on one deer in three
    const E = (a, b, c) => H([a, hy + s * b, c]);
    const er = [[.045, .055, .075, .014], [.055, .095, .115, .036], [.070, .145, .160, .040], [.085, .185, .195, .022], [.092, .205, .212, .002]], wide = unit(sub(E(.7, .1, 0), E(0, 0, 0)));
    B.loft(er.map(([a, b, c, r]) => { const c0 = E(a, b, c), ax = unit(sub(E(.092, .205, .212), E(.045, .055, .075))), v = unit(cross(ax, wide)), u = cross(v, ax); return { c: c0, u, v, a: r, b: Math.max(.002, r * .28), m: fur }; }), 8, q.point);
    if (q.look % 3 === 0) { const bone = MAT('bark'); B.limb([E(.03, .035, .085), E(.075, .10, .20), E(.05, .17, .31), E(-.05, .19, .40)], [.013, .011, .009, .003], [bone, bone, bone], 6, q.point, 3);
      for (const [a, b, len] of [[[.070, .105, .21], [-.06, .10, .30], 1], [[.045, .172, .32], [.10, .21, .42], 1]]) B.limb([E(...a), mix(E(...a), E(...b), .55), E(...b)], [.008, .006, .002], [bone, bone], 5, q.point, 2); }
  }
  for (const g of q.legs) {
    const { hip, knee, hock, ankle, hind } = g, inn = (p, d) => [p[0] * .72, p[1], p[2] + d];
    B.limb(hind ? [inn(hip, .05), mix(hip, knee, .5), knee, mix(knee, hock, .55), hock, mix(hock, ankle, .5), ankle] : [inn(hip, .05), mix(hip, knee, .5), knee, mix(knee, hock, .55), hock, mix(hock, ankle, .5), ankle],
      hind ? [.118, .112, .060, .034, .030, .019, .022] : [.086, .076, .044, .030, .025, .018, .021], Array(6).fill(fur), 10, q.point, 2);
    const d = q.dir, S = (x, dz, a, b) => ({ c: add(add(ankle, d, x), Z, dz), u: d, v: cross(Z, d), a, b, m: hoof });
    B.loft([S(0, .035, .024, .022), S(.012, -.01, .034, .027), S(.018, -.044, .040, .030), S(.018, -.045, .002, .002)], 8, q.point);
  }
}
export function skin(list) { const B = skinBuilder(); for (const q of list) (q.kind === 'deer' ? deer : person)(B, q); return B; }   // test hook too

export function actorMeshes(scene, uniforms) {
  const samples = { value: 1 }, local = { ...uniforms, samples, maskMode: { value: 0 } }, state = { actors: 0, triangles: 0 }; let mesh = null, geometry = null;
  const ensure = () => { if (mesh) return; geometry = new T.BufferGeometry(); const attr = (n, s) => { const a = new T.BufferAttribute(new Float32Array(MAX_V * s), s); a.setUsage(T.DynamicDrawUsage); geometry.setAttribute(n, a); }; attr('position', 3); attr('normal', 3); attr('aMat', 1);
    const ix = new T.BufferAttribute(new Uint32Array(MAX_I), 1); ix.setUsage(T.DynamicDrawUsage); geometry.setIndex(ix);
    mesh = new T.InstancedMesh(geometry, new T.ShaderMaterial({ uniforms: local, vertexShader: kitShaders.vertex, fragmentShader: kitShaders.fragment, depthTest: true, depthWrite: true, side: T.DoubleSide }), 1); mesh.setMatrixAt(0, new T.Matrix4()); mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; scene.add(mesh); };
  return {
    state, samples(ss) { samples.value = ss; },
    update(list) {
      if (!list.length) { if (mesh) mesh.visible = false; state.actors = state.triangles = 0; return; }
      ensure(); let B = skin(list), used = list.length; while (B.mat.length > MAX_V || B.idx.length > MAX_I) { used = Math.floor(used * .75); B = skin(list.slice(0, used)); }   // nearest first (the caller sorts)
      const g = geometry.attributes; g.position.array.set(B.pos); g.normal.array.set(B.nor); g.aMat.array.set(B.mat); geometry.index.array.set(B.idx);
      for (const [a, n] of [[g.position, B.pos.length], [g.normal, B.nor.length], [g.aMat, B.mat.length], [geometry.index, B.idx.length]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n); a.needsUpdate = true; }
      geometry.setDrawRange(0, B.idx.length); mesh.visible = true; state.actors = used; state.triangles = B.idx.length / 3;
    },
    mask(on) { local.maskMode.value = on; },
    casters() { return mesh && mesh.visible ? [{ key: 'actors', geometry, matrix: mesh.instanceMatrix, count: 1, pic: null, cut: 0 }] : []; },
    dispose() { if (mesh) { scene.remove(mesh); mesh.material.dispose(); geometry.dispose(); mesh = null; } },
  };
}
