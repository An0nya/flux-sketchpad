/* Flux headlamp bench: haiku55-proj11-high's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-proj11-high--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — projector low beam, v1 (pilot, 2026-12-20). Id proj-low-v1.
 *
 * Projector architecture, all derived from input.envelope and input.source:
 *  - bowl: an ellipsoid of revolution (one reflecting facet). Focus 1 = the filament; focus 2 = x2.
 *  - shield: a convex plane at x2. Its lower part (up-coordinate below z_e) is absorbing, a band just
 *    above it is a filter (air both sides, fresnelT = filterT) that lets a little light above the cut-off
 *    through for the upper test points. z_e = f·tan(cut-off), so the lens maps the shield's top edge to
 *    a horizontal cut-off.
 *  - lens: an aspheric front (R = (n−1)f, k = −n², collimates focus 2) and a back face that is a horizontal
 *    cylinder (curv in the side direction only): it spreads the beam sideways, so the vertical cut-off is
 *    untouched while the outer test points get light.
 *  - shroud: absorbing cone from the bowl rim to the lens rim; stops direct light leaving through the side.
 */
(function () {
  'use strict';

  const P0 = {
    focalFrac: 0.25,    // lens focal length as a fraction of the housing depth (60 mm in the 240 mm public housing)
    cutoffDeg: 0.4,     // horizontal cut-off, degrees below horizontal
    lensN: 1.49,        // PMMA
    lensInset: 16,      // lens radius = envelope radius − this
    bowlMargin: 6,      // bowl equator radius = envelope radius − this
    shieldInset: 4,     // shield disc radius = envelope radius − this
    frontMargin: 3,     // lens back rim to the envelope front (mm)
    backMargin: 3,      // bowl vertex to the envelope back wall (mm)
    spreadDeg: 20,      // sideways half-angle the lens edge is turned to (degrees)
    filterT: 0.04,      // share of light passing the filter band above the cut-off
    filterW: 6,         // filter band height (mm), just below the shield's top edge
    shieldOffset: 1,    // shield plane moved this far (mm) from focus 2 (positive = toward the lens, which sits at larger x)
    minLensT: 24,       // lens centre thickness floor (mm)
  };

  // convex polygon clip of a polygon (array of [u,v]) by the half-plane  s·(v) ≤ c  (s = ±1)
  function clipHalf(poly, s, c) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const da = s * A[1] - c, db = s * B[1] - c;
      if (da <= 0) out.push(A);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); }
    }
    return out;
  }
  // conic sag of a conic of revolution: z(r) = r² / (R (1 + sqrt(1 − (1+k) r²/R²)))
  function conicSag(R, k, r) { const q = 1 - (1 + k) * r * r / (R * R); return q < 0 ? NaN : r * r / (R * (1 + Math.sqrt(q))); }

  function design(input, p) {
    const env = input.envelope, src = input.source;
    const ax = env.axis | 0;
    const others = [0, 1, 2].filter((i) => i !== ax);
    const up = ax === 2 ? 1 : 2, side = others.find((i) => i !== up);
    const W = [0, 0, 0]; W[ax] = 1;
    const REF = [0, 0, 0]; REF[side] = 1;                  // horizontal unit vector, across the beam
    const o0 = src.pos.slice();                            // the optical axis passes through the bulb centre
    const Ro = Math.min(env.half[others[0]], env.half[others[1]]);
    const back = env.center[ax] - env.half[ax], front = env.center[ax] + env.half[ax];
    const x1 = src.pos[ax];                                // filament (focus 1) on the beam axis
    const pt = (z, u, v) => { const q = o0.slice(); q[ax] = z; q[side] += u; q[up] += v; return q; };

    const n = p.lensN, rL = Ro - p.lensInset, f = p.focalFrac * (front - back);
    // lens back face: cylinder with sag ½·cx·u² (u = side), giving the edge a sideways angle of spreadDeg
    const cx = Math.tan(p.spreadDeg * Math.PI / 180) / (rL * (n - 1));   // (n−1)·cx·rL = tan(spreadDeg)
    const sagEdge = 0.5 * cx * rL * rL;
    const R = (n - 1) * f, k = -n * n;
    const sagRim = conicSag(R, k, rL);                       // front face sag at the lens rim (vertical rim is the worst case)
    const t = Math.max(p.minLensT, sagRim + 3);              // centre thickness: back face must stay behind the front rim
    const xv = front - p.frontMargin - t - sagEdge;          // lens front vertex
    const x2 = xv - f;                                       // focus 2 (shield)
    if (!(x2 > x1 + 10)) throw new Error('focus 2 (' + x2.toFixed(1) + ') too close to the bulb (' + x1.toFixed(1) + ')');

    // bowl: ellipsoid of revolution, foci x1 and x2, equator radius b
    const e = (x2 - x1) / 2, xm = (x1 + x2) / 2;
    let b = Ro - p.bowlMargin, a = Math.sqrt(b * b + e * e), zv = xm - a;
    if (zv < back + p.backMargin) {
      a = xm - (back + p.backMargin); zv = back + p.backMargin;
      if (!(a > e)) throw new Error('bowl does not fit between the bulb and the back wall');
      b = Math.sqrt(a * a - e * e);
    }
    const Rb = b * b / a, kb = -e * e / (a * a);             // ellipsoid as a conic: R = b²/a, k = −e²/a²

    // shield: disc of radius Rs clipped to up ≤ z_e (absorbing) and to the filter band z_e − w ≤ up ≤ z_e
    const Rs = Ro - p.shieldInset, zE = f * Math.tan(p.cutoffDeg * Math.PI / 180);
    if (!(zE < Rs)) throw new Error('cut-off line outside the shield disc');
    const disc = []; for (let i = 0; i < 128; i++) { const th = 2 * Math.PI * i / 128; disc.push([Rs * Math.cos(th), Rs * Math.sin(th)]); }
    const absorbPoly = clipHalf(disc, 1, zE);                                  // up ≤ z_e
    const bandLo = zE - p.filterW, bandPoly = clipHalf(clipHalf(disc, 1, zE), -1, -bandLo);   // z_e−w ≤ up ≤ z_e
    const absorbOnly = clipHalf(disc, 1, bandLo);                                // up ≤ z_e − w
    const xs = x2 + p.shieldOffset, to3 = (poly) => poly.map(([u, v]) => pt(xs, u, v));
    const surfaces = [
      { type: 'rev', id: 'bowl', O: pt(0, 0, 0), W, front: -1,
        seg: { kind: 'conic', zv, R: Rb, k: kb, r0: 0, r1: b * (1 - 1e-9) },   // r1 a hair inside the limit: the conic is only defined to b
        optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } },
      { type: 'plane', id: 'shield', P: pt(xs, 0, 0), n: W, clip: { kind: 'poly', pts3: to3(absorbOnly) }, optics: { interaction: 'absorb' } },
      { type: 'plane', id: 'shield-band', P: pt(xs, 0, 0), n: W, clip: { kind: 'poly', pts3: to3(bandPoly) },
        optics: { interaction: 'refract', ior: 1, iorFront: 1, fresnelT: p.filterT } },
      { type: 'lens', id: 'lens', O: pt(xv, 0, 0), W, r: rL, ref: REF, ior: n,
        front: { z: 0, R, k },
        back: { z: t, curv: [cx, 0, 0] } },
      { type: 'rev', id: 'shroud', O: pt(0, 0, 0), W,
        seg: { kind: 'line', z0: xm, r0: b, z1: xv, r1: rL + 2 },
        optics: { interaction: 'absorb' } },
    ];
    return { surfaces, geom: { xv, rL, x1, x2, xm, zv, a, b, e, Rb, kb, zE, cx, sagEdge, t, Ro, f } };
  }

  RF.Solvers.register({
    id: 'proj-low-v1', name: 'Projector low beam v1', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'focalFrac', label: 'Lens focal length, share of housing depth', type: 'number', min: 0.08, max: 0.6, step: 0.01, default: P0.focalFrac },
      { key: 'cutoffDeg', label: 'Cut-off (deg below horizontal)', type: 'number', min: 0, max: 2, step: 0.05, default: P0.cutoffDeg },
      { key: 'spreadDeg', label: 'Lens edge sideways angle (deg)', type: 'number', min: 0, max: 40, step: 1, default: P0.spreadDeg },
      { key: 'filterT', label: 'Filter band transmission', type: 'number', min: 0, max: 0.5, step: 0.005, default: P0.filterT },
      { key: 'filterW', label: 'Filter band height (mm)', type: 'number', min: 0, max: 20, step: 0.5, default: P0.filterW },
      { key: 'shieldOffset', label: 'Shield offset from focus 2 (mm)', type: 'number', min: -15, max: 15, step: 0.5, default: P0.shieldOffset },
    ],
    solve(input, s, tools) {
      const p = Object.assign({}, P0, { focalFrac: s.focalFrac, cutoffDeg: s.cutoffDeg, spreadDeg: s.spreadDeg, filterT: s.filterT, filterW: s.filterW, shieldOffset: s.shieldOffset });
      const d = design(input, p);
      return { surfaces: d.surfaces, needs: { bounces: 4 },
        notes: ['v1: f ' + d.geom.f.toFixed(1) + ' mm (' + p.focalFrac + ' of depth), cut-off −' + p.cutoffDeg + '°, spread ' + p.spreadDeg + '° at the lens edge, filter ' + p.filterT +
          ' (band ' + p.filterW + ' mm), lens centre t ' + d.geom.t.toFixed(1) + ', back cylinder sag at edge ' + d.geom.sagEdge.toFixed(1) +
          ', bowl a ' + d.geom.a.toFixed(1) + ' b ' + d.geom.b.toFixed(1) + ', F2 at x ' + d.geom.x2.toFixed(1)] };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
