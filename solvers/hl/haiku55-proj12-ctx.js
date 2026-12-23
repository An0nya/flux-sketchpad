/* Flux headlamp bench: haiku55-proj12-ctx's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-proj12-ctx--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — a projector low beam (v0.2): one ellipsoidal bowl, one cut-off shield, one aspheric lens.
 *
 *   bulb (focus F1 = the bulb's light centre) → ellipsoid bowl (ONE reflecting surface, counted against the budget)
 *   → converges on F2 (distance `d` in front of the bulb) → shield at x = d + δ (absorber; its top edge sets the cut-off)
 *   → aspheric plano-convex lens (the app's own "asphere" design), the shield one focal length in front of it.
 *
 * Why δ: with the shield exactly at F2 every ray lands on one spot, so the beam is ~±1° wide. Moving the shield δ
 * past F2 spreads each ray's position across the lens's focal plane in proportion to its angle at F2, and the lens
 * turns position into direction, so the beam spreads to about ±δ·tan(cone)/f.
 *
 * Coordinates: x = beam axis (throw), y = left, z = up. Everything is built in bulb-relative distances along x and
 * placed in the world. Parameters scale with the housing; no scene is special-cased. Deterministic: no randomness,
 * no clock, no tools.trace calls.
 */
(function () {
  'use strict';
  const N_GLASS = 1.49;                       // PMMA-class glass
  const DEG = Math.PI / 180;

  // z(r) of a conic of vertex radius R and constant k (the same sag RF.Geo.conicSag gives).
  function conicSag(R, k, r) {
    return (r * r) / (R * (1 + Math.sqrt(1 - ((1 + k) * r * r) / (R * R))));
  }

  const P = {
    wall: 3,              // mm kept clear between the optics and the housing wall
    rimIn: 4,             // reflector rim sits this far inside the usable radius
    defocus: 0.3,         // shield distance past F2, as a share of the reflector rim radius (0 = shield at F2)
    coverMin: 6,          // the bowl's nearest point must clear the bulb's 5 mm keep-out by this much
    fNA: 1.6,             // lens focal length at most this many aperture radii
    lensEdgeMargin: 3,    // lens back face stays this far short of the envelope front
    cutDeg: 0.57,         // cut-off below horizontal, degrees (the regulation's 0.57° D horizontal line)
    arcSteps: 24,         // shield outline: points along its circular edge
  };
  // search space: rim angle (from the forward axis; smaller = the bowl wraps further forward) × focus share of the room
  const RIM_DEG = [35, 40, 45, 50, 55, 60];
  const FOCUS = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8];

  // One candidate: null if it cannot fit the housing.
  function tryDesign(input, rimDeg, focusFrac) {
    const env = input.envelope, O = input.source.pos.slice();
    const cx = env.center[0], hx = env.half[0], Rin = Math.min(env.half[1], env.half[2]);
    const xb = cx - hx, xf = cx + hx;                     // back wall, front wall (world x)
    const Lb = O[0] - xb, Lf = xf - O[0];                 // room behind / in front of the bulb's light centre
    const Rw = Rin - P.wall;                              // usable radius of the housing
    const Rr = Rw - P.rimIn;                              // reflector rim radius
    const zr = Rr / Math.tan(rimDeg * DEG);               // rim position, bulb-relative
    const d = focusFrac * Lf;                             // focus F2, bulb-relative
    const delta = P.defocus * Rr;                         // shield distance past F2
    const ds = d + delta;                                 // shield plane, bulb-relative

    // Ellipsoid of revolution with foci F1 = 0 and F2 = d through the rim point (zr, Rr).
    const a = (Math.hypot(zr, Rr) + Math.hypot(zr - d, Rr)) / 2;
    const c = d / 2, b2 = a * a - c * c;
    if (!(b2 > 0)) return null;
    const zv = c - a;                                     // vertex, bulb-relative (behind the bulb)
    if (a - c < P.coverMin) return null;
    // The bowl's back cap is cut away where it would pass the back wall: start the bowl at radius r0 instead of 0.
    const Rc = b2 / a, kc = -(c * c) / (a * a);
    let r0 = 0;
    while (zv + conicSag(Rc, kc, r0) < -Lb + 2) { r0 += 0.5; if (r0 >= Rr - 1) return null; }

    // Aspheric lens (the app's own "asphere" preset): front R = (n−1) f, k = −n², flat back at sag + edge.
    // Its focus is the shield plane, so f is the distance from the shield to the lens.
    // A shallow housing may not fit the full-width lens: then shrink the aperture (the lens need not fill the housing).
    let rL = 0, f = 0, t = 0;
    for (const share of [1, 0.9, 0.8, 0.7, 0.6]) {
      rL = Rw * share;
      for (let ff = Math.floor(P.fNA * rL); ff >= 20; ff -= 1) {
        const tt = conicSag((N_GLASS - 1) * ff, -N_GLASS * N_GLASS, rL) + 1.5;
        if (ds + ff + tt <= xf - O[0] - P.lensEdgeMargin) { f = ff; t = tt; break; }
      }
      if (f !== 0) break;
    }
    if (f === 0) return null;
    // share of the bulb's sphere the bowl catches: directions from the bulb between the rim and the cut-away back edge
    const gRim = Math.atan2(Rr, zr), gBack = Math.atan2(r0, zv + conicSag(Rc, kc, r0));
    const coverage = (Math.cos(gRim) - Math.cos(gBack)) / 2;
    return { rimDeg, focusFrac, coverage, O, Rw, Rr, zr, zv, r0, Rc, kc, a, c, b: Math.sqrt(b2),
      d, ds, delta, f, t, zLens: ds + f, rL, zeDeg: f * Math.tan(P.cutDeg * DEG) };
  }

  // Best feasible candidate: the biggest share of the bulb's light, then the longest lens focal length.
  function design(input) {
    let best = null;
    for (const rim of RIM_DEG) for (const ff of FOCUS) {
      const g = tryDesign(input, rim, ff);
      if (g && (!best || g.coverage > best.coverage + 1e-9 || (Math.abs(g.coverage - best.coverage) < 1e-9 && g.f > best.f))) best = g;
    }
    if (!best) throw new Error('no bowl + shield + lens fits this housing (search over rim angle and focus)');
    return best;
  }

  // Shield: the part of the disc of radius Rw below the line z = ze (a convex cap-shaped polygon).
  function shieldOutline(x, Rw, ze) {
    const yc = Math.sqrt(Math.max(0, Rw * Rw - ze * ze));
    const pts = [];
    const a0 = Math.atan2(ze, -yc);                       // left end of the chord
    const a1 = Math.atan2(ze, yc) + 2 * Math.PI;          // right end, the long way round the bottom
    for (let i = 0; i <= P.arcSteps; i++) {
      const th = a0 + (a1 - a0) * i / P.arcSteps;
      pts.push([x, Rw * Math.cos(th), Rw * Math.sin(th)]);
    }
    return pts;
  }

  RF.Solvers.register({
    id: 'proj-ellipsoid-v02', name: 'Projector: ellipsoid bowl + defocused cut-off shield + aspheric lens', version: '0.2',
    modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0,
        help: 'unused by this solver (kept for the host)' },
    ],
    solve(input, settings, tools) {
      const g = design(input);
      const ox = g.O[0];
      const surfaces = [
        // 1. the bowl: one rev conic surface; front = −1 makes the concave inside the mirror
        { type: 'rev', id: 'bowl', O: [ox, g.O[1], g.O[2]], W: [1, 0, 0],
          seg: { kind: 'conic', zv: g.zv, R: g.Rc, k: g.kc, r0: g.r0, r1: g.Rr },
          front: -1, optics: { interaction: 'reflect', reflectivity: input.limits.reflectivity } },
        // 2. the shield, at the lens's focal plane: absorbs everything below its top edge
        { type: 'plane', id: 'shield', P: [ox + g.ds, 0, 0], n: [1, 0, 0],
          clip: { kind: 'poly', pts3: shieldOutline(ox + g.ds, g.Rw, g.zeDeg) },
          optics: { interaction: 'absorb' } },
        // 3. a shroud (free, absorbs both sides): a tube at the housing radius from the rim to the back of the lens, so
        //    light that passes the shield outside its disc cannot leave sideways and reach the sky
        { type: 'rev', id: 'shroud', O: [ox, g.O[1], g.O[2]], W: [1, 0, 0], seg: { kind: 'line', z0: g.zr, r0: g.Rw, z1: g.zLens + g.t, r1: g.Rw },
          front: 1, optics: { interaction: 'absorb', reflectivity: 0, ior: 1, fresnelT: 1, twoSided: true } },
        // 4. the aspheric lens (free): front face toward the shield, flat back face
        { type: 'lens', id: 'lens', O: [ox, g.O[1], g.O[2]], W: [1, 0, 0], r: g.rL,
          front: { z: g.zLens, R: (N_GLASS - 1) * g.f, k: -N_GLASS * N_GLASS },
          back: { z: g.zLens + g.t }, ior: N_GLASS },
      ];
      const notes = [
        'rim ' + g.rimDeg + '° from the axis (coverage ' + (100 * g.coverage).toFixed(0) + ' % of the bulb sphere), focus at ' +
          g.d.toFixed(1) + ' mm, shield ' + g.delta.toFixed(1) + ' mm past it',
        'bowl: vertex ' + g.zv.toFixed(2) + ' mm, rim ' + g.Rr.toFixed(1) + ' mm at ' + g.zr.toFixed(1) + ' mm; semi-axes a ' +
          g.a.toFixed(2) + ' b ' + g.b.toFixed(2) + ' mm',
        'lens: f ' + g.f + ' mm, aperture r ' + g.rL.toFixed(1) + ' mm, thickness ' + g.t.toFixed(2) + ' mm; shield edge ' +
          g.zeDeg.toFixed(3) + ' mm above the axis',
      ];
      return { surfaces, intent: [], notes };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
