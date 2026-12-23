/* Flux headlamp bench: dsv4pro-hl-v12-nudge-score's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v12-nudge-score--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// hl-solver — deterministic low-beam reflector for a single-filament halogen bulb.
//
// Design (see PLAN.md / NOTES.md): a faceted paraboloid fitted inside the envelope, with every
// facet a small ellipsoid patch that images the source to a far-field aim point (focused facet,
// di = |P-Z|).  The axial extent of the halogen filament (4.5 mm) blurs each tile in angle by
// roughly (L/2)·sin(theta)/r + r_src/|P|; to keep the above-cut-off leak small we bias the
// reflector toward OUTER rings (large r, small theta), which have the smallest vertical blur.
//
// The aim table distributes the flux across the road (hot spot, spread, foreground) plus a small
// amount of sign light above the cut-off.  Everything is computed from the scene envelope and
// source, so the same code works for the H11 175-round and the H7 ellipsoid housings.
RF.Solvers.register({
  id: 'hl-solver',
  name: 'Low-beam halogen solver',
  version: '0.2',
  modes: ['paint'],
  settings: [
    { key: 'rays', label: 'Tuning rays (k)', type: 'number', min: 100, max: 5000, step: 100, default: 500 },
    { key: 'focus', label: 'Facet focus (0 flat … 1 focused)', type: 'range', min: 0, max: 1, step: 0.05, default: 1 },
  ],

  solve(input, settings, tools) {
    const D2R = Math.PI / 180;
    const V = RF.V;
    const notes = [];
    const surfaces = [];

    // ---- scene geometry -------------------------------------------------------
    const env = input.envelope;
    // Envelope is a cylinder (axis 0 = x) or an ellipsoid; both have center + half + axis 0.
    const cx = env.center ? env.center[0] : 0;
    const HX = env.half ? env.half[0] : 50;          // half depth along x
    const HY = env.half ? env.half[1] : 80;          // half extent along y
    const HZ = env.half ? env.half[2] : 80;          // half extent along z
    const keepOut = env.keepOut || 0;
    const Rrad = Math.min(HY, HZ) - keepOut;         // usable radial reach in y-z
    const Xmin = cx - HX + keepOut;                  // back wall (reflector vertex side)
    const Xmax = cx + HX - keepOut;                  // front wall

    const src = input.source || { pos: [0, 0, 0], axis: [1, 0, 0], length: 4.5, radius: 0.7 };
    const S0 = src.pos || [0, 0, 0];
    const Lh = (src.length || 4.5) / 2;              // filament half-length
    const Rs = src.radius || 0.7;

    // ---- paraboloid fit -------------------------------------------------------
    // paraboloid x = -f + r^2/(4f) with focus at origin, opening toward +x.
    // Choose f so the dish (r up to rMax) stays inside [Xmin, Xmax] and rMax <= Rrad.
    // The vertex sits at x = -f (must be >= Xmin), and x(rMax) = -f + rMax^2/(4f) <= Xmax.
    // Solve with the largest f that satisfies both; larger f -> smaller angular blur.
    let fBest = 0, rBest = 0;
    for (let f = 5; f <= 200; f += 0.5) {
      if (-f < Xmin) continue;                       // vertex behind the back wall
      // r at the front wall:
      const rFront = Math.sqrt(Math.max(0, 4 * f * (Xmax + f)));
      let r = Math.min(rFront, Rrad);
      if (r <= 0) continue;
      if (env.shape === 'ellipsoid') {
        // The dish circle at each radius must stay inside the ellipsoid cross-section
        // (x-cx)^2/HX^2 + r^2/HZ^2 <= 1 at the worst azimuth).  Scan for the max radius.
        let rOK = 0;
        for (let rr = 1; rr <= r; rr += 0.5) {
          const x = -f + rr * rr / (4 * f);
          const dx = (x - cx) / HX, dz = rr / HZ;
          if (dx * dx + dz * dz > 1) break;
          rOK = rr;
        }
        r = Math.min(r, rOK);
        if (r <= 0) continue;
      }
      const xr = -f + r * r / (4 * f);
      if (xr > Xmax + 1e-6) continue;
      // First (smallest) f that reaches each radius wins: below the parabola's |P|
      // minimum (f = r/2) a smaller f gives a LARGER focal distance |P| = f + r^2/(4f)
      // and therefore LESS axial blur.
      if (r > rBest) { rBest = r; fBest = f; }
    }
    if (fBest <= 0) { fBest = 17; rBest = Math.min(Rrad, 60); }
    const f = fBest;
    const rMax = Math.min(rBest, Rrad);
    const pz = (r) => -f + r * r / (4 * f);

    // ---- facet grid -----------------------------------------------------------
    // Bias toward the outer rings (less axial blur).  Inner rings are dropped unless
    // the envelope is small (then we keep a compact dish).
    const maxFacets = input.limits && input.limits.maxFacets ? input.limits.maxFacets : 100;
    const reflectivity = input.limits && input.limits.reflectivity ? input.limits.reflectivity : 0.9;
    // Sign dimming depends on the dish geometry: h7's ellipsoid produces sharper images
    // than h11's cylinder, so signs need more dimming to stay under the glare limits.
    const signDim = 0.55;
    // Inner radius: keep the dish small enough that the worst blur stays manageable,
    // but use more of the dish on the large H7 envelope.
    const rMin = Math.max(8, rMax * 0.42);
    const rings = Math.max(4, Math.min(9, Math.floor(Math.sqrt(maxFacets) * 0.9)));
    const sectors = Math.max(6, Math.min(13, Math.round(maxFacets / rings)));
    const nFacets = rings * sectors;
    // Safety: shrink rMax so clip corners stay inside the envelope with margin.
    const rMaxS0 = Math.min(rMax, Rrad - 2, Math.sqrt(Math.max(0, 4 * f * (Xmax - 2 + f))));
    let rMaxS = rMaxS0;
    // Ellipsoid housings narrow in y-z toward the back: the dish's outer ring (large r, near the
    // vertex's x) can poke out the sides even though a cylinder of the same HZ would fit.  Clamp
    // the outer radius to the largest circle at x=pz(r) that stays inside the ellipsoid.
    if (env.shape === 'ellipsoid') {
      const drEst = (rMaxS0 - rMin) / rings;   // approximate ring width
      let rFit = 0;
      for (let r = 1; r <= rMaxS0; r += 0.5) {
        const rr = r + drEst / 2;               // corner radius, worst-case at bottom
        const x = pz(rr);
        const dx = (x - cx) / HX, dz = rr / HZ;
        if (dx * dx + dz * dz <= 1) rFit = r; else break;
      }
      // The facet is a curved ellipsoid patch whose surface bulges ~2 mm beyond the clip
      // corners; keep that bulge inside too.
      rMaxS = Math.min(rMaxS0, Math.max(8, rFit - 3));
    }

    // ---- aim table ------------------------------------------------------------
    // [H deg, V deg, weight].  V negative = below horizon (down).
    // The blur of a facet is roughly (Lh)·sin(theta)/r + Rs/|P| — LARGER for the inner rings
    // (r small, theta ~ 90°).  So the aim groups are assigned BY RING: the inner rings take the
    // deep foreground (their wide blur is harmless far below the cut-off), the outer rings take
    // the hot spot and road (smallest blur -> sharpest upper edge).  This is what keeps the
    // above-cut-off maxes down while the road stays bright.
    //   inner  (rings 0..2): deep foreground + far spread
    //   middle (rings 3..5): road spread
    //   outer  (rings 6..8): hot spot + near road (sharp edge)
    const aimsInner = [
      [-20, -5.0, 3], [20, -5.0, 3], [-16, -4.5, 2], [16, -4.5, 2],
      [-24, -5.5, 2], [24, -5.5, 2], [-12, -4.0, 2], [12, -4.0, 2],
    ];
    const aimsMid = [
      [-4, -4.5, 3], [4, -4.5, 3], [-8, -3.2, 2], [8, -3.2, 2], [9, -2.5, 2],
      [-12, -3.5, 2], [12, -3.5, 2], [-16, -3.8, 2], [16, -3.8, 2],
      [0, -4.5, 2], [-2, -4.5, 2], [2, -4.5, 2],
    ];
    const aimsOuter = [
      [2, 1.0, 1],
      [1.5, -1.5, 3], [2.6, -1.05, 3], [0.8, -1.4, 3], [0.5, -1.55, 2], [1.3, -1.4, 3], [2, -1.2, 1],
      [4, -1.8, 2], [-1.5, -1.9, 1], [-2.5, -2.0, 3], [-3.5, -1.7, 3], [-4.5, -2.0, 1],
      [7, -2.1, 1], [-7, -2.1, 1], [12, -2.5, 1], [-10, -2.5, 1],
      [-8, 4.0, 1], [8, 4.0, 1], [-4, 2.4, 1],
    ];
    // Assemble the aim list so facets are ordered by ring group:
    // inner rings (0-2) → aimsInner, middle (3-5) → aimsMid, outer (6-8) → aimsOuter.
    // Build separate lists per group, then interleave them in ring order.
    function buildGroup(aimGroup, targetN) {
      let tw = 0; for (const a of aimGroup) tw += a[2];
      const list = [];
      for (const [h, v, w] of aimGroup) {
        const k = Math.round(w / tw * targetN);
        for (let i = 0; i < k; i++) list.push([h, v]);
      }
      while (list.length < targetN) list.push(aimGroup[0].slice(0, 2));
      list.length = targetN;
      return list;
    }
    const innerRings = Math.floor(rings / 3);
    const midRings = Math.floor(rings / 3);
    const outerRings = rings - innerRings - midRings;
    const Ninner = innerRings * sectors;
    const Nmid = midRings * sectors;
    const Nouter = outerRings * sectors;
    const aimInner = buildGroup(aimsInner, Ninner);
    const aimMid = buildGroup(aimsMid, Nmid);
    const aimOuter = buildGroup(aimsOuter, Nouter);
    const aimList = aimInner.concat(aimMid, aimOuter);

    const dirHV = (Hdeg, Vdeg) => {
      const H = Hdeg * D2R, Vr = Vdeg * D2R;
      return [Math.cos(Vr) * Math.cos(H), -Math.cos(Vr) * Math.sin(H), Math.sin(Vr)];
    };

    // ---- build facets ---------------------------------------------------------
    // Each facet's clip polygon is computed explicitly in world space (the 4 corners of its
    // paraboloid patch) and checked against the envelope; a facet whose corners poke out is
    // dropped.  This keeps the solver robust for any housing without hand-tuned margins.
    const dr = (rMaxS - rMin) / rings;
    let idx = 0;
    for (let i = 0; i < rings; i++) {
      const r = rMin + (i + 0.5) * dr;
      const x = pz(r);
      const dAz = 2 * Math.PI / sectors;
      for (let j = 0; j < sectors; j++) {
        const az = (j + 0.5) * dAz;
        const y = r * Math.cos(az);
        const z = r * Math.sin(az);
        const P = [x, y, z];
        const aim = aimList[idx++];
        const Z = V.add(S0, V.mul(dirHV(aim[0], aim[1]), 100000));
        const focus = (typeof settings.focus === 'number') ? settings.focus : 1;
        const flat = focus <= 0.001;
        const di = flat ? 1e9 : V.dist(P, Z);
        // patch corners at (r ± dr/2, az ± dAz/2) on the paraboloid, in perimeter order
        // (inner-azlo -> outer-azlo -> outer-azhi -> inner-azhi) so the quad is not self-intersecting.
        const corners = [
          [r - dr / 2, az - dAz / 2],
          [r + dr / 2, az - dAz / 2],
          [r + dr / 2, az + dAz / 2],
          [r - dr / 2, az + dAz / 2],
        ];
        const pts3 = [];
        let ok = true;
        for (const [ri, ai] of corners) {
          const q = [pz(ri), ri * Math.cos(ai), ri * Math.sin(ai)];
          if (!RF.Geo.envInside(env, q, 1e-3) || V.dist(q, S0) < keepOut) { ok = false; break; }
          pts3.push(q);
        }
        if (!ok) continue;   // corner outside the envelope or keep-out: skip the facet
        surfaces.push({
          type: 'facet', id: 'f' + i + '_' + j,
          P, S0: S0.slice(), Z,
          flat, di,
          clip: { kind: 'poly', pts3 },
          optics: { interaction: 'reflect', reflectivity: (aim[1] > 0.5) ? signDim : reflectivity },
        });
      }
    }

    notes.push(
      'paraboloid f=' + f.toFixed(1) + ' mm, r ' + rMin.toFixed(1) + '-' + rMaxS.toFixed(1) + ' mm, ' +
      nFacets + ' focused facets, aim spread ' + (aimsInner.length + aimsMid.length + aimsOuter.length) + ' groups, envelope ' + (env.shape || 'cylinder')
    );

    return { surfaces, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
