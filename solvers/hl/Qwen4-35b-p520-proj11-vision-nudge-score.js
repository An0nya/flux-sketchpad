/* Flux headlamp bench: Qwen4-35b-p520-proj11-vision-nudge-score's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-Qwen4-35b-p520-proj11-vision-nudge-score--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — US low beam (FMVSS 108 LB2V) from a projector module:
 *   ellipsoidal reflector bowl (wraps the bulb) + cut-off shield + aspheric plano-convex lens.
 *
 * Geometry (derived from the envelope + source so it survives housing/bulb changes):
 *   - The filament sits at the ellipsoid's first focus; the bowl images it toward the second focus at
 *     O + [x2,0,0].  x2 = x2Ratio * Renv (Renv = envelope radius), so the train scales with the housing.
 *   - The cut-off shield sits at the second focus (the lens front focal plane).  Its edge polyline, given in
 *     far-field [h,v] degrees, sets the cut-off: flat on the left (oncoming side) at -0.4 deg, dropping to
 *     -0.05 deg across the right 0.3-3.5 deg (so the 0.5U 1R-3R band sits above a low edge), rising to a
 *     +1.0 deg shoulder at the right.  Glow holes + a dim slit light the 4U/2U/1.5U/0.5U right/left bands.
 *   - A partial-transmission strip on the left of the shield dims the bright core smear that would otherwise
 *     lift the left 1U/0.5U "to L" maxima.
 *   - The aspheric lens (focal length f = fRatio * Renv, radius rL = lensRatio * Renv) collimates the light
 *     that passes the edge into the far field.
 * Deterministic: no clock, no RNG; the seed is only passed through to traces.
 */
'use strict';
RF.Solvers.register({
  id: 'proj-lowbeam-v2', name: 'Projector low beam v2', version: '0.2', modes: ['paint'],
  settings: [
    { key: 'x2Ratio', label: 'Focus-2 distance / envelope radius', type: 'number', min: 0.5, max: 1.6, step: 0.05, default: 1.0 },
    { key: 'bowlE', label: 'Bowl eccentricity', type: 'number', min: 0.4, max: 0.9, step: 0.01, default: 0.7 },
    { key: 'fRatio', label: 'Lens focal length / envelope radius', type: 'number', min: 0.5, max: 1.6, step: 0.05, default: 1.0 },
    { key: 'lensRatio', label: 'Lens radius / envelope radius', type: 'number', min: 0.15, max: 0.6, step: 0.01, default: 0.333 },
  ],
  solve(input, s, tools) {
    const notes = [];
    const out = buildProjector(input, s);
    notes.push('surfaces: ' + out.surfaces.length + ', bounces: ' + out.needs.bounces);
    if (tools.progress) tools.progress(1);
    return { surfaces: out.surfaces, notes };
  },
});

function conicSag(R, k, r) {
  if (!isFinite(R) || R === 0) return 0;
  const c = 1 / R, q = 1 - (1 + k) * c * c * r * r;
  return q < 0 ? NaN : c * r * r / (1 + Math.sqrt(q));
}
const D2R = Math.PI / 180;

// Tile a shield plate (opaque BELOW an edge polyline in far-field [h,v] deg, at the shield plane x=xs,
// focal length f) minus rectangular glow holes (shield mm [yc, zc, wy, wz]) into convex rectangles.
function buildShield(xs, f, edgeFF, holes) {
  const out = [];
  const zb = -30;
  const pts = edgeFF.map(([h, v]) => [f * Math.tan(h * D2R), -f * Math.tan(v * D2R)]);
  const ymin = Math.min(pts[0][0], pts[pts.length - 1][0]) - 2;
  const ymax = Math.max(pts[0][0], pts[pts.length - 1][0]) + 2;
  const zEdgeAt = (y) => {
    if (y <= pts[0][0]) return pts[0][1];
    if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (let i = 0; i < pts.length - 1; i++) {
      if (y >= pts[i][0] && y <= pts[i + 1][0]) {
        const t = (y - pts[i][0]) / (pts[i + 1][0] - pts[i][0] || 1);
        return pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
      }
    }
    return pts[0][1];
  };
  const Ys = new Set([ymin, ymax]); const Zs = new Set([zb]);
  for (const p of pts) { Ys.add(p[0]); Zs.add(p[1]); }
  for (const h of holes) { Ys.add(h[0] - h[2] / 2); Ys.add(h[0] + h[2] / 2); Zs.add(h[1] - h[3] / 2); Zs.add(h[1] + h[3] / 2); }
  const Ya = [...Ys].sort((a, b) => a - b), Za = [...Zs].sort((a, b) => a - b);
  const opt = { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true };
  for (let i = 0; i < Ya.length - 1; i++) for (let j = 0; j < Za.length - 1; j++) {
    const y0 = Ya[i], y1 = Ya[i + 1], z0 = Za[j], z1 = Za[j + 1];
    const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    if (cz > zEdgeAt(cy)) continue;                       // above the edge -> open
    if (holes.some((h) => Math.abs(cy - h[0]) < h[2] / 2 && Math.abs(cz - h[1]) < h[3] / 2)) continue;  // hole
    out.push({ type: 'plane', id: 'shield' + out.length, P: [xs, 0, 0], n: [1, 0, 0], clip: { kind: 'poly', pts3: [[xs, y0, z0], [xs, y1, z0], [xs, y1, z1], [xs, y0, z1]] }, optics: opt });
  }
  return out;
}

function buildProjector(input, s) {
  const src = input.source, pos = src.pos || [0, 0, 0];
  const env = input.envelope, C = env.center || [0, 0, 0], H = env.half || [120, 60, 60];
  const keepOut = env.keepOut || 5;
  const refl = (input.limits && input.limits.reflectivity) || 0.9;
  const O = [pos[0], pos[1], pos[2]];
  const W = [1, 0, 0];
  const surfaces = [];

  // envelope: cylinder along x. radius Renv, back/front walls.
  const Renv = Math.min(Math.abs(H[1]), Math.abs(H[2]));
  const xBack = C[0] - Math.abs(H[0]), xFront = C[0] + Math.abs(H[0]);

  // --- reflector bowl: ellipsoid of revolution, focus 1 at the filament, focus 2 at O + [x2,0,0]
  let x2 = (s.x2Ratio !== undefined ? s.x2Ratio : 1.0) * Renv;
  x2 = Math.max(keepOut + 1, x2);
  const e = s.bowlE !== undefined ? s.bowlE : 0.7;
  const a = x2 / (2 * e), c = x2 / 2, b2 = a * a * (1 - e * e), b = Math.sqrt(b2);
  const Rcon = b2 / a, k = -e * e, zv = c - a;
  // keep the bowl inside the envelope and clear of the bulb; the conic zone starts at r0 near the vertex.
  const r0 = Math.min(0.12 * Renv, Math.max(2, Math.abs(zv) * 0.5));
  const r1 = Math.min(0.9 * Renv, b) * 0.999;
  surfaces.push({ type: 'rev', id: 'refl', O, W, seg: { kind: 'conic', zv, R: Rcon, k, r0, r1 }, front: -1,
    optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } });

  // --- shield + lens at the second focus / lens front focal plane
  const xs = O[0] + x2;
  let f = (s.fRatio !== undefined ? s.fRatio : 1.0) * Renv;
  const rL = (s.lensRatio !== undefined ? s.lensRatio : 1 / 3) * Renv;
  // keep the lens inside the envelope front wall: shrink f if needed.
  const n = 1.49;
  const lensT = Math.max(2, Math.abs(conicSag((n - 1) * f, -n * n, rL)) + 1);
  if (xs + f + lensT > xFront - 1) f = Math.max(keepOut + 1, xFront - 1 - lensT - xs);
  const xL = xs + f;

  // cut-off edge in far-field [h deg, v deg]: flat left / oncoming side, dropped right edge under the 0.5U band,
  // rising shoulder on the right.  Angles are housing-independent.
  const edgeFF = [[-12, -0.4], [-3, -0.4], [-0.5, -0.25], [0.3, -0.05], [3.5, -0.05], [12, 1.0]];
  // glow holes + slits, positions/size as fractions of f (so their far-field angles are housing-independent).
  const holes = [
    [-0.1405 * f, -0.0700 * f, 0.010 * f, 0.010 * f],   // 4U 8L  (-8, +4)
    [-0.0700 * f, -0.0402 * f, 0.010 * f, 0.010 * f],   // 2U 4L   (-4, +2.3)
    [0.1405 * f, -0.0700 * f, 0.010 * f, 0.010 * f],    // 4U 8R   (+8, +4)
    [0.0350 * f, -0.0262 * f, 0.0350 * f, 0.0020 * f],  // slit -> 1.5U 1R-3R (v=+1.5)
    [0.0350 * f, -0.0087 * f, 0.0350 * f, 0.0012 * f],  // slit -> 0.5U 1R-3R (v=+0.5)
  ];
  surfaces.push(...buildShield(xs, f, edgeFF, holes));

  // partial-transmission strip left of the shield: dims the core smear lifting the left "to L" maxima.
  const tau = 0.3;
  surfaces.push({ type: 'plane', id: 'stripL', P: [xs, 0, 0], n: [1, 0, 0],
    clip: { kind: 'poly', pts3: [[xs, -0.2333 * f, 0.0070 * f], [xs, -0.0083 * f, 0.0070 * f], [xs, -0.0083 * f, 0.0133 * f], [xs, -0.2333 * f, 0.0133 * f]] },
    optics: { interaction: 'refract', reflectivity: 0, ior: 1, iorFront: 1, fresnelT: tau, twoSided: true } });

  // --- aspheric plano-convex lens: hyperbolic front (k=-n^2, R=(n-1)f) facing the source, flat back
  const Rf = (n - 1) * f, kf = -n * n;
  const t = Math.max(2, Math.abs(conicSag(Rf, kf, rL)) + 1);
  surfaces.push({ type: 'lens', id: 'lens', O: [xL, 0, 0], W, r: rL, front: { z: 0, R: Rf, k: kf }, back: { z: t }, ior: n, fresnelT: 0.96 });

  return { surfaces, needs: { bounces: 3 } };
}

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
