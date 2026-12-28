/* Flux headlamp bench: glm52-hl-v14-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v14-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// HL low-beam solver: ModeA placement (good flux capture) + beam-region aim allocation.
// Filament axial (+x). Side facets at large r give smaller anisotropic image → good for hot zone.
RF.Solvers.register({
  id: 'hl-v1', name: 'HL low beam v1', version: '0.3', modes: ['paint'],
  settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
  solve(input, s, tools) {
    const V = RF.V, Geo = RF.Geo, Solver = RF.Solver;
    const env = input.envelope, src = input.source, S = src.pos.slice();
    const refl = input.limits.reflectivity, budget = input.limits.maxFacets;
    const conv = (input.spec && input.spec.conv) || 'A';
    const dirOf = (h, v) => RF.FarField.dirOf(h, v, conv);
    const D2R = Math.PI / 180;

    // ModeA plan for robust flux-capturing placement.
    // Some envelopes (e.g. h7 ellipsoid) fail ModeA.plan at budget 100 due to spoke geometry.
    // Retry with smaller budgets until one works, then we have our placement items.
    const scene = { source: src, target: input.target, envelope: env,
      modeA: { paint: input.paint.cells, budget, facetType: 'curved', reflectivity: refl, minDistance: s.minDistance } };
    let plan = RF.ModeA.plan(scene);
    if (plan.error || !plan.items || !plan.items.length) {
      for (const fb of [96, 90, 84, 78, 72, 66, 60, 50, 40]) {
        const s2 = Object.assign({}, scene, { modeA: Object.assign({}, scene.modeA, { budget: fb }) });
        plan = RF.ModeA.plan(s2);
        if (plan.items && plan.items.length) break;
      }
    }
    if (plan.error || !plan.items || !plan.items.length) return { surfaces: [], needs: { bounces: 2 } };
    let items = plan.items;

    // ---- For large envelopes where ModeA clusters facets in narrow strips (e.g. h7 ellipsoid),
    // generate items by ray-surface intersection: for each capture direction, find where the
    // ray from S hits the envelope surface, and place a facet there. ----
    const avgR = items.reduce((a, it) => a + it.rc, 0) / items.length;
    if (avgR > 80) {
      const surf = [];
      // grid of capture directions covering forward + sides + back
      const hGrid = [];
      for (let h = -25; h <= 25; h += 2.5) hGrid.push(h);
      for (let h = 100; h <= 260; h += 5) hGrid.push(h);
      for (const h of hGrid) {
        for (let v = -6; v <= 4; v += 1) {
          const d = dirOf(h, v);
          // ray-surface intersection: S + t*d inside env
          // binary search for the surface point (largest t where point is inside)
          let lo = 5.1, hi = 200, t = 0;
          for (let it = 0; it < 50; it++) {
            t = (lo + hi) / 2;
            const p = [S[0] + d[0] * t, S[1] + d[1] * t, S[2] + d[2] * t];
            if (Geo.envInside(env, p, 1e-9)) lo = t; else hi = t;
          }
          t = lo * 0.85; // 15% inside surface for safety margin
          if (t < 6) continue; // too close to source
          const P = [S[0] + d[0] * t, S[1] + d[1] * t, S[2] + d[2] * t];
          // check corners at hs=8
          const Zq = [P[0] + d[0] * 5000, P[1] + d[1] * 5000, P[2] + d[2] * 5000];
          const fq = Geo.facetQuadric(P, S, Zq, 1e308);
          const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
          const hs = 14;
          const corners = [[-hs,-hs],[hs,-hs],[hs,hs],[-hs,hs]].map(([a,b]) =>
            [P[0]+ex[0]*a+ey[0]*b, P[1]+ex[1]*a+ey[1]*b, P[2]+ex[2]*a+ey[2]*b]);
          if (!corners.every(p => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= 5.05)) continue;
          surf.push({ rc: t, dir: d, _maxHs: 14 });
        }
      }
      if (surf.length >= 20) { items = surf; items._surf = true; }
    }

    // For large envelopes (ray-surface path), the filament image is very narrow (facets far
    // from source), so aim directly at regulation points instead of relying on image spread.
    const narrow = !!(items._surf);

    // ---- beam regions: [aim_h, aim_v, weight, di_mode] ----
    // di_mode: 'col' = collimating (tight), 'flat' = flat (spread). Hot zone tight; signs flat/dim.
    // aim_v is the CENTER of the filament image. Image is ~3° tall, so to put the top edge at the
    // cut-off (v=0). Filament image is ~4-6° tall, so aim deep (v=-2.5) to keep the image tail below
    // the 1400 cd max at 1.5U. Hot-zone minimums (v=-0.6 to -1.5) met via image spread from the peak.
    const regions = [
      // sign illumination: small collimating side facets at sign points' v
      // 5th element = max half-size (mm)
      [2, 0.5, 1, 'col', 5],     // 0.5U 1R-3R min 500 max 2700
      [2, 1.5, narrow ? 2 : 1, 'col', 5],     // 1.5U 1R-3R min 200 (max 1400 via 1.5U 1R-R)
      [-4, 0.0, 1, 'col', 5],    // H 4L min 135
      [-4, 2.0, narrow ? 2 : 1, 'col', 5],    // 2U 4L min 135
      [8, 4.0, 1, 'col', 5],     // 4U 8R min 64
      [-8, 0.5, 1, 'col', 5],    // H 8L min 64
      [-8, 4.0, 1, 'col', 5],    // 4U 8L min 64
      // 2D 12L/R supplemental (min 3000)
      [12, -2.5, 3, 'col'],
      [-12, -2.5, 3, 'col'],
      // hot zone — for narrow image (large r), aim directly at regulation points
      [1.5, narrow ? -1.5 : -2.5, 18, 'col'],   // 1.5D 2R min 15000
      [3.0, narrow ? -1.3 : -2.3, 12, 'col'],   // sup 1.3D 3R min 10000
      [4.0, narrow ? -1.3 : -2.3, 8, 'col'],    // sup 1.3D 4R min 8000
      [0.0, narrow ? -0.86 : -1.86, 6, 'col'],   // 0.86D V min 4500
      [-2.5, narrow ? -0.86 : -1.86, 4, 'col'],   // fill gap (flatten cut-off, same v as V/3.5L)
      [-3.5, narrow ? -0.86 : -1.86, 4, 'col'],  // 0.86D 3.5L min 1800
      [1.3, narrow ? -0.6 : -1.6, 10, 'col'],   // 0.6D 1.3R min 10000
      [9, narrow ? -2.0 : -3.0, 5, 'col'],      // 2D 9R min 1250
      [-9, narrow ? -2.0 : -3.0, 5, 'col'],     // 2D 9L min 1250
      [15, narrow ? -2.0 : -3.0, 4, 'col'],     // 2D 15R min 1000
      [-15, narrow ? -2.0 : -3.0, 4, 'col'],    // 2D 15L min 1000
      [4, -5.0, 4, 'col'],      // 4D 4R max 12500
      [20, -5.0, 2, 'col'],     // 4D 20R min 300
      [-20, -5.0, 2, 'col'],    // 4D 20L min 300
    ];
    const totalW = regions.reduce((a, r) => a + r[2], 0);
    // assign facet counts
    const counts = regions.map((r) => Math.max(1, Math.round(r[2] * (budget - 3) / totalW)));
    // trim to budget
    let total = counts.reduce((a, b) => a + b, 0);
    while (total > budget - 2) { const i = counts.indexOf(Math.max(...counts)); counts[i]--; total--; }

    // ---- assign items to regions ----
    const itemOrder = items.map((it, idx) => ({ idx, it })).sort((a, b) => b.it.rc - a.it.rc);
    const used = new Set();
    const assignment = new Array(items.length).fill(-1);
    for (let ri = 0; ri < regions.length; ri++) {
      const [ah, av, , diMode] = regions[ri];
      const n = counts[ri];
      const isSign = av >= -0.3;
      const isFg = av < -3;
      const scored = [];
      for (const { idx, it } of itemOrder) {
        if (used.has(idx)) continue;
        const c = it.dir;
        let score = it.rc;
        if (items._surf) {
          // ray-surface items: prefer low-r (high flux) for all regions
          score = -it.rc;
          // but prefer items on the same side as the aim for signs
          if (isSign) score += (c[1] * ah > 0 ? 20 : -20);
        } else if (isSign) score = -Math.abs(c[2]) * 100 + it.rc;
        else if (isFg) score = c[2] * 100 + it.rc;
        else score = it.rc - Math.abs(c[2]) * 50;
        const aimSide = ah > 0 ? -1 : 1;
        score += -Math.abs(c[1] - aimSide * 0.5) * 10;
        scored.push({ idx, score });
      }
      scored.sort((a, b) => b.score - a.score);
      for (let k = 0; k < n && k < scored.length; k++) { assignment[scored[k].idx] = ri; used.add(scored[k].idx); }
    }

    // ---- build facets ----
    const surfaces = [];
    let id = 0;
    items.forEach((it, idx) => {
      const ri = assignment[idx];
      if (ri < 0) return;
      const [ah, av, , diMode, maxHs] = regions[ri];
      // small spread within region for coverage; tighter for hot zone
      const tight = av <= -1.5;
      const spread = tight ? 0.3 : Math.min(1.0, 30 / Math.max(1, counts[ri]));
      const seed = (idx * 7919) % 1000 / 1000;
      const dh = (seed - 0.5) * spread * 2;
      const dv = ((seed * 31) % 1000 / 1000 - 0.5) * spread;
      const h = Math.max(-25, Math.min(25, ah + dh));
      const v = Math.max(-6, Math.min(5, av + dv));
      const d = dirOf(h, v);
      const L = 5000;
      // Z must be along the aim direction FROM THE FACET (P), not from the source (S),
      // because the reflected ray goes P → Z. Using S → Z causes a ~1° aim error at r=78.
      // But P isn't known yet (depends on the item). We'll fix Z after finding P.
      const Z0 = [S[0] + d[0] * L, S[1] + d[1] * L, S[2] + d[2] * L];
      const isFlat = diMode === 'flat';
      const isVg = Array.isArray(diMode);
      const di = isFlat ? null : (isVg ? null : (typeof diMode === 'number' ? diMode : 1e308));
      const vg = isVg ? diMode : null;
      let built = null;
      for (let shrink = 1; shrink >= 0.4 && !built; shrink *= 0.9) {
        const r = it.rc * shrink;
        const P = [S[0] + it.dir[0] * r, S[1] + it.dir[1] * r, S[2] + it.dir[2] * r];
        if (!Geo.envInside(env, P, 1e-9) || V.dist(P, S) < 5.001) continue;
        const Z = [P[0] + d[0] * L, P[1] + d[1] * L, P[2] + d[2] * L];
        const fq = Geo.facetQuadric(P, S, Z, di);
        const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
        let hs = Math.min(maxHs || 14, r * 0.22);
        if (it._maxHs) hs = Math.min(hs, it._maxHs);
        for (let step = 0; step < 8; step++) {
          const corners = [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].map(([a, b]) =>
            [P[0] + ex[0] * a + ey[0] * b, P[1] + ex[1] * a + ey[1] * b, P[2] + ex[2] * a + ey[2] * b]);
          if (corners.every((p) => Geo.envInside(env, p, 1e-9) && V.dist(p, S) >= 5.05)) break;
          hs *= 0.8;
          if (hs < 1.5) break;
        }
        if (hs < 1.5) continue;
        const pts3 = [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].map(([a, b]) =>
          [P[0] + ex[0] * a + ey[0] * b, P[1] + ex[1] * a + ey[1] * b, P[2] + ex[2] * a + ey[2] * b]);
        built = { P, pts3, flat: isFlat, Z };
      }
      if (!built) return;
      const surf = { type: 'facet', id: 'A' + (id++), P: built.P, S0: S.slice(), Z: built.Z, flat: built.flat,
        clip: { kind: 'poly', pts3: built.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
      if (vg) surf.vg = vg; else surf.di = built.flat ? null : di;
      surfaces.push(surf);
    });

    return { surfaces, needs: { bounces: 2 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
