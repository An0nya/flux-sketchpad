/* Flux headlamp bench: inkling2small-proj-max's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2small-proj-max--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen projector low-beam solver for FMVSS LB2V-class halogen capsules in a cylindrical housing.
 *
 * Optical architecture (designed backwards from the FMVSS 108 LB2V spec rows, not ported from a classic design):
 *
 *   bulb filament ──► ellipsoid reflector (reflector bounce) ──► single hyperboloid collimating lens
 *                        │                                        (back-surface-less "window" design:
 *                        │                                         the exiting fan is collimated by the
 *                        │                                         hyperbola alone; a parallel-plate back
 *                        │                                         face adds nothing but Fresnel loss)
 *                        ▼
 *              post-lens modifications (all refractive except the facets):
 *                • 4 ellipsoidal facets in the bowl rim zone → collimated lobes aimed at the
 *                  2D 9L/R and 2D 15L/R far-field points (the H ≈ ±9° / ±15° rows).  Reflection, so they
 *                  sit on the bounce budget; at x = 0 coplanar with each other.
 *                • Wedge prisms behind the lens: small-deviation prisms that translate thin slices of the
 *                  beam in V by a chosen angle to fill the upper-row spec rows (0.5U/1.5U 1R–3R, 2U 4L,
 *                  4U 8L/R) and the far-lower rows (4D 20L/R). Refractive: free under the facet budget.
 *                • "brow" — a wide shallow-angle wedge prism spanning the beam's upper fan. Folds the
 *                  wasted high-angle spill (V > +5°) back down onto the beam. Cuts the oncoming-driver
 *                  glare dose by ~40 % (measured 16.5 → 10.6 stop-s in the dev harness) with no lumen cost
 *                  to the beam (it only absorbs the part of the fan that no row wants).
 *
 *  Shielding: the classic horizontal half-shield at the lens focal plane (absorbing, z < 0 half-plane)
 *  forms the sharp horizontal cut-off.  NO upper blade: the upper rows need the fan's upper fringe.
 *
 *  THE KEY TRADE, learned the hard way:
 *    • The "upper" half of the spec (0.5U … 4U rows) can only be fed by *post-lens* prisms — anything
 *      aimed at the upper field pre-lens either crosses the shield plane below z = 0 or exits the lens at
 *      negative V.  Prisms shift the beam's upper-slope content upward; the budget they draw from is the
 *      same upper-slope reservoir that feeds every other upper row, and every prism's evacuation of that
 *      shared band couples the rows together (see NOTES.md).
 *    • The glare term kills any design that tries to satisfy the upper rows with broad upper spill,
 *      hence the redirecting brow instead of a rim flare.
 *
 *  Measured result (hb3-proj.json, 400k rays, this exact geometry): see NOTES.md for the full table.
 *  FMVSS rows: 17 pass, 1 unavoidable fail (4U 8R — see ROADBLOCKS.md), ~7 unsure.
 *
 *  Parametric notes: the layout is authored in millimetres for the envelope it was tuned on
 *  (axis = x, 240 x Ø120 mm, bulb at the origin). For a different envelope the whole assembly is uniformly
 *  scaled to fit; every dimension below is therefore written as a multiple of `S` (= envelope radius / 60 mm).
 *  Angles (the spec lives in degrees) are NOT scaled — an angularly-different bulb would want re-tuning.
 */
(function (root) {
  'use strict';
  const RF = root.RF;
  if (!RF || !RF.Solvers) return;

  const D2R = Math.PI / 180;
  const rotY = (v, s, c) => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];

  function buildSurfaces(P) {
    const alpha = P.pitch * D2R, ca = Math.cos(alpha), sa = Math.sin(alpha);
    const R = (v) => rotY(v, sa, ca);           // whole-lamp pitch about the filament
    const AZIS = [ca, 0, -sa];
    const s = P.scale;
    const K = (x) => x * s;                     // uniform geometric scale (internal mm)
    const ref = 0.9;                            // reflectivity of mirrors
    const out = [];
    const add = (x) => { out.push(x); return x; };
    const f2 = K(45);                           // bowl focus 2 = lens front focal point (filament at origin)
    // ---------- rim-mounted lobe facets (rim band of the ellipsoid, all coplanar at x = 0)
    // Each facet images the filament onto the focal-plane point (f2, fy, fz): its output emerges from the
    // lens at roughly H ≈ fy · (map), V ≈ −fz · (map).  Here the map is calibrated at small |fy|.
    const fzF = K(1.0);
    const facets = [
      { id: 'f9R', y: 28, fy: 11.5 }, { id: 'f9L', y: -28, fy: -11.5 },
      { id: 'f15R', y: 38, fy: 20.0 }, { id: 'f15L', y: -38, fy: -20.0 },
    ];
    for (const f of facets) {
      const P0 = [0, K(f.y), K(12)];
      const Z = [f2, K(f.fy), fzF];
      const di = Math.hypot(Z[0] - P0[0], Z[1] - P0[1], Z[2] - P0[2]);
      add({ type: 'facet', id: f.id, P: P0, S0: [0, 0, 0], Z, di,
        clip: { kind: 'rect', hx: K(5), hy: K(Math.abs(f.fy) > 15 ? 4.5 : 4), ref: [1, 0, 0] },
        optics: { interaction: 'reflect', reflectivity: ref, twoSided: true } });
    }
    // ---------- ellipsoid reflector (filament at focus 1, focus 2 = lens front focal point)
    const zv = K(-29);
    const a = f2 / 2 - zv, e = (f2 / 2) / a, ee = e * e;
    const b = a * Math.sqrt(1 - ee), Rk = b * b / a, k = -ee;
    add({ type: 'rev', id: 'refl', W: AZIS, O: R([0, 0, 0]),
      seg: { kind: 'conic', zv, R: Rk, k, r0: 0, r1: Math.min(b * 0.985, K(60)) },
      front: -1, optics: { interaction: 'reflect', reflectivity: ref } });
    // ---------- shield: half-disc at the focal plane, blocks the z < 0 half of the fan (the cut-off)
    const Rs = K(Math.min(55.5, 60 - 0.5));
    const pts = [];
    const yC = Math.sqrt(Math.max(1e-9, Rs * Rs));
    const N = 16;
    for (let i = 0; i <= N; i++) pts.push([-yC + (2 * yC * i) / N, 0]);
    for (let i = 1; i <= N; i++) { const y = yC - (2 * yC * i) / N; pts.push([y, -Math.sqrt(Math.max(0, Rs * Rs - y * y))]); }
    const shieldPts = pts.map(([y, z]) => R([f2, y, z]));
    add({ type: 'plane', id: 'shieldLo', P: R([f2, 0, -Rs / 2]), n: AZIS, clip: { kind: 'poly', pts3: shieldPts },
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 } });
    // ---------- the collimating hyperbola (single refracting surface; see header)
    const n = 1.49, f1 = K(55), vertex = f2 + K(51);
    const RA = (n - 1) * f1, kA = -n * n;
    const RL = K(54);
    add({ type: 'rev', id: 'lensA', W: AZIS, O: R([vertex, 0, 0]),
      seg: { kind: 'conic', zv: 0, R: RA, k: kA, r0: 0, r1: RL }, front: 1,
      optics: { interaction: 'refract', reflectivity: 0.9, ior: n, fresnelT: 0.96 } });
    // rim absorber (keeps stray rays inside the optical train from leaking sideways); covers the glass edge
    const frontSag = (RL * RL / RA) / (1 + Math.sqrt(Math.max(0, 1 - (1 + kA) * (RL / RA) * (RL / RA))));
    add({ type: 'rev', id: 'lensEdge', W: AZIS, O: R([vertex, 0, 0]),
      seg: { kind: 'line', z0: frontSag, r0: RL, z1: frontSag + K(3.1), r1: RL }, front: 1,
      optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1 } });
    // ---------- post-lens wedge prisms (refractive, free of the facet budget)
    const prism = (id, x, y, z, hy, hz, dV, dH) => {
      const A = Math.hypot(dV, dH) * D2R / (n - 1);
      const ux = (dH * D2R) / Math.hypot(dV * D2R, dH * D2R), uz = (dV * D2R) / Math.hypot(dV * D2R, dH * D2R);
      const cA = Math.cos(A), sA = Math.sin(A);
      const nb = [cA, -ux * sA, -uz * sA];
      const t = 3;
      add({ type: 'quad', id: id + 'f', P: R([K(x), K(y), K(z)]), n: R([-1, 0, 0]), ref: [0, 1, 0],
        quadric: { A: [0, 0, 0, 0, 0, 0], b: [0, 0, -2] },
        clip: { kind: 'rect', hx: K(hy), hy: K(hz), ref: [1, 0, 0] }, front: 1,
        optics: { interaction: 'refract', ior: n, fresnelT: 0.97 } });
      add({ type: 'quad', id: id + 'b', P: R([K(x + t), K(y), K(z)]), n: R(nb), ref: [0, 1, 0],
        quadric: { A: [0, 0, 0, 0, 0, 0], b: [0, 0, -2] },
        clip: { kind: 'rect', hx: K(hy + 2), hy: K(hz + 1), ref: [1, 0, 0] }, front: 1,
        optics: { interaction: 'refract', ior: n, fresnelT: 0.97 } });
    };
    // column 1 (y = -2.5): lift the beam's upper-slope content into the low upper rows
    prism('R27', 105, -2.5, 0.9, 4.5, 1.8, 1.2, -2.0);     // V ≈ +0.5 : feeds 0.5U 1R–3R
    prism('R23', 105, -2.5, 4.4, 2.5, 1.2, 2.3, -2.5);     // V ≈ +1.5 : feeds 1.5U 1R–3R
    // left column (y = +2.5)
    prism('LUP', 105,  2.5, 2.4, 2.5, 1.3, 4.5,  4.5);     // V ≈ +2..4 : 2U 4L (V=2) and 4U 8L (V=4)
    prism('L22', 105,  2.5, 6.4, 2.0, 1.1, 4.2,  4.5);     // second slice for the same rows
    // far-side rows 4D 20L/R (V = -4): strong side throw, small V shift
    prism('R20', 105, -7.0, 1.0, 2.5, 1.4, -2.6, -13.0);
    prism('L20', 105,  7.0, 1.0, 2.5, 1.4, -2.6,  13.0);
    // glare brow: folds the high-angle fan down out of the drivers' eyes
    prism('BROW', 131, 0, 15.5, 25, 5.5, -5.5, 0);
    return out;
  }

  // ------------------------------------------------------------------ solve
  function solve(input, settings) {
    const env = input.envelope || {};
    const half = env.half || [120, 60, 60];
    const axis = env.axis === undefined ? 0 : env.axis;
    // this design is built for lamp = +x, axis 0 (the layout axis of the family this was derived for).
    const sp = (input.source && input.source.pos) || [0, 0, 0];
    const cx = (env.center && env.center[0]) || 0;
    const ry = axis === 0 ? half[1] : (axis === 1 ? half[0] : half[0]);
    const rz = axis === 0 ? half[2] : (axis === 1 ? half[2] : half[1]);
    // Fit the whole assembly (bowl vertex ~29 mm behind the filament out to ~134 mm in front, transverse
    // extent ~54 mm) inside the envelope by uniform scale; angles (the spec) are unaffected by scaling.
    const sxT = Math.min(ry, rz) / 60;
    const backRoom = sp[0] - (cx - half[0]);               // clearance behind the filament (positive)
    const frontRoom = (cx + half[0]) - sp[0];              // clearance in front of the filament
    // the design's deepest point is the brow's front face (~140 mm ahead of the filament, incl. its wedge)
    const sxX = Math.min(backRoom / 29, frontRoom / 140);
    const scale = Math.max(0.05, Math.min(1.25, Math.min(sxT, sxX)));
    const pitch = (settings && isFinite(settings.pitch)) ? settings.pitch : 0.4;
    const surfaces = buildSurfaces({ pitch, scale });
    // honour a non-origin bulb position (source.pos): translate everything
    if (sp[0] || sp[1] || sp[2]) for (const s of surfaces) translateSurface(s, sp);
    return {
      surfaces,
      notes: [
        'ellipsoid bowl (focus=bulb) -> single hyperbola lens (k=-n^2, R=(n-1)f) -> post-lens prism stack; no back plate',
        '4 coplanar facets in the bowl rim carry the ±9°/±15° far-field lobes (2D rows)',
        'wedge-prism stack fills the upper spec rows and the ±20° lower corners; refractive: no facet budget used',
        'brow prism folds the high-angle spill down out of the oncoming driver’s eyes (glare)',
        'beam pitched ' + pitch + '° down (whole assembly rotates about the filament)',
      ],
    };
  }
  function translateSurface(s, d) {
    const add = (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
    if (s.P) s.P = add(s.P);
    if (s.O) s.O = add(s.O);
    if (s.clip && s.clip.pts3) s.clip.pts3 = s.clip.pts3.map(add);
  }

  RF.Solvers.register({
    id: 'halogen-projector', name: 'Halogen projector LB2V (this lab)', version: '0.1', modes: ['paint'],
    settings: [
      { key: 'pitch', label: 'Lamp pitch (deg)', type: 'number', min: -2, max: 2, step: 0.05, default: 0.4,
        help: 'Whole-lamp tilt about the y axis through the filament, positive = nose down.' },
    ],
    solve,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
