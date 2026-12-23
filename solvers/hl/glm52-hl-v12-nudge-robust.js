/* Flux headlamp bench: glm52-hl-v12-nudge-robust's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-glm52-hl-v12-nudge-robust--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — halogen low-beam solver.
 *
 * Faceted free-form reflector for an axial-filament single-filament halogen bulb
 * (H1/H7/H11/HB4…) in a real headlamp housing. The bulb sits at source.pos, axis +x
 * (beam direction), with a black-top cap ahead of it. Reflector facets are placed on the
 * inner housing surface behind/around the bulb; each is an exact ellipsoid imaging the
 * filament centre onto a chosen far-field direction.
 *
 * Beam strategy (FMVSS LB2V): distribute facet aims across the beam pattern —
 *   hot spot at (2R, -1.3D), cut-off band just below -0.4D, shoulder at (±12, -2D),
 *   foreground at -4D, minimal sign points above cut-off. Cut-off sharpness comes
 *   from the aim-density cliff (no facets aim above -0.4D except a few sign facets),
 *   not from individual facet sharpness.
 *
 * Self-contained: only RF.* from js/solver-env.js. Deterministic. */
RF.Solvers.register({
  id: 'hl-lowbeam', name: 'Halogen low beam', version: '0.15', modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
    { key: 'rim', label: 'Bowl rim margin (frac of reach)', type: 'number', min: 0.02, max: 0.5, step: 0.02, default: 0.12 },
    { key: 'thMax', label: 'Max polar angle (deg)', type: 'number', min: 40, max: 88, step: 1, default: 80 },
    { key: 'signFrac', label: 'Sign-point facet fraction', type: 'number', min: 0, max: 0.3, step: 0.02, default: 0.0 },
  ],
  solve(input, s, tools) {
    const { V, Geo, FarField } = RF;
    const src = input.source, S = src.pos.slice();
    const env = input.envelope, keep = Math.max(env.keepOut || 0, s.minDistance, 5);
    const refl = input.limits.reflectivity;
    const budget = Math.max(8, input.limits.maxFacets | 0);
    const conv = (input.spec && input.spec.conv) || 'A';
    const D2R = Math.PI / 180, R2D = 180 / Math.PI;
    const fR = src.radius || 0.7;

    const envInterval = Geo.envInterval;
    function reach(d) { const iv = envInterval(env, S, d); return iv[1] > 0 ? iv[1] : 0; }
    const insideEnv = (p) => Geo.envInside(env, p, 1e-6 * Math.max(1, ...env.half));
    const insideKeep = (p) => V.dist(p, S) >= keep * (1 - 1e-6);

    // backward pole w0=-x, e1=+z (up), e2=+y (left)
    const w0 = [-1, 0, 0], e1 = [0, 0, 1], e2 = [0, 1, 0];
    const dirOf = (th, ph) => {
      const st = Math.sin(th), ct = Math.cos(th), cp = Math.cos(ph), sp = Math.sin(ph);
      return [ct * w0[0] + st * (cp * e1[0] + sp * e2[0]),
              ct * w0[1] + st * (cp * e1[1] + sp * e2[1]),
              ct * w0[2] + st * (cp * e1[2] + sp * e2[2])];
    };

    // cut-off line V(H): flat -0.4 on the left, rising to the right
    const vCut = (h) => h <= 0 ? -0.4 : -0.4 + Math.min(h, 6) * 0.22;

    const L = (input.target && input.target.distance) || 25000;

    // sample quadric surface on a grid; return pts or null
    function quadPts(cq, P, th, ph, dth, dph, grid) {
      const pts = [];
      for (let a = 0; a <= grid; a++) for (let b = 0; b <= grid; b++) {
        const t = th - dth / 2 + dth * a / grid, p = ph - dph / 2 + dph * b / grid;
        const dd = dirOf(t, p);
        const roots = Geo.quadricRay(cq.A, cq.b, P, S, dd).filter((x) => x > 0);
        if (!roots.length) return null;
        const tmin = roots.reduce((m, x) => Math.min(m, x), Infinity);
        pts.push(V.madd(S, dd, tmin));
      }
      return pts;
    }
    function outlineOK(surf) {
      let Gc; try { Gc = Geo.compile([surf]); } catch (e) { return false; }
      for (let k = 0; k < Gc.n; k++) for (const poly of Geo.outline(Gc, k)) for (const p of poly) if (!insideEnv(p)) return false;
      return true;
    }

    // ---- generate facet positions on the bowl ----
    const thMin = 16 * D2R, thMax = s.thMax * D2R;
    const nRings = Math.max(5, Math.round(Math.sqrt(budget * 0.8)));
    const rings = [];
    for (let i = 0; i < nRings; i++) {
      const th = thMin + (thMax - thMin) * (i + 0.5) / nRings;
      const nph = Math.max(6, Math.round(2 * budget * Math.sin(th) / nRings));
      rings.push({ th, nph });
    }
    const totalSlots = rings.reduce((a, r) => a + r.nph, 0);
    const scale = Math.min(1, budget / totalSlots);

    // collect candidate facet positions
    const candidates = [];
    for (const ring of rings) {
      const { th, nph } = ring;
      const nphUse = Math.max(4, Math.round(nph * scale));
      const dph = 2 * Math.PI / nphUse;
      const dth = (thMax - thMin) / nRings * 0.92;
      for (let j = 0; j < nphUse; j++) {
        candidates.push({ th, ph: j * dph, dth, dph });
      }
    }

    // sort candidates: far facets first (large r → small image → good for cut-off/hot spot)
    candidates.sort((a, b) => reach(dirOf(b.th, b.ph)) - reach(dirOf(a.th, a.ph)));

    // compute median sigmaR to characterise the scene's image spread
    // H11 (cylinder): median sigmaR ~1.4 (large images, need aggressive V push)
    // H7 (ellipsoid): median sigmaR ~0.9 (small images, gentle V push)
    const allSigmas = candidates.map(c => {
      const d = dirOf(c.th, c.ph);
      const rMax = reach(d);
      if (rMax < keep + 2) return 0;
      return (fR / Math.max(rMax * (1 - s.rim), 1)) * R2D;
    }).filter(x => x > 0).sort((a, b) => a - b);
    const medSigma = allSigmas.length ? allSigmas[Math.floor(allSigmas.length / 2)] : 1.0;
    // largeSpread: true when median sigmaR > 1.1 (cylinder-like, large images)
    const largeSpread = medSigma > 1.1;

    // ---- zone-based aim assignment ----
    // Side facets (ph≈π/2 or 3π/2): filament projects to H → sharp V (~0.8° half-spread) → cut-off, hot spot, shoulder
    // Upper facets (ph≈0): filament projects to V → wide V (~2.6° half-spread) downward → foreground + sign points
    // Lower facets (ph≈π): wide V upward → glare, aim very low or skip
    // ph: 0=up, π/2=left(+y→H>0), π=down, 3π/2=right(-y→H<0)
    // Sign points (above cut-off): use short di (5000) to spread thinly, avoid max-limit zones near centre
    // Sign points: low-V signs need NEAR facets (large image, low peak → under max-limits).
    // High-V signs need FAR facets (concentrated, tail doesn't reach max-limit zones).
    // V values are tuned below the spec nominal to compensate for image spread.
    const signAims = [
      { h: 2, v: 1, di: L, upper: true, near: true },   // 0.5U/1.5U 1R-3R (near upper, wide V tail)
      { h: 8, v: largeSpread ? 3.5 : 4, di: L, upper: false, near: false },  // 4U 8R
      { h: -8, v: 4, di: L, upper: false, near: false }, // 4U 8L
      { h: -4, v: largeSpread ? 2.5 : 3, di: L, upper: false, near: false }, // 2U 4L
    ];
    // Cut-off band + hot spot (side facets, sharp V). Left side all at -1.3 for consistent cut-off.
    const sideAims = [
      [2, -1.3], [2, -1.3], [3, -1.3], [1, -1.3], [0, -1.3], [4, -1.2],
      [2, -1.5], [3, -1.5], [1.5, -1.5], [2.5, -1.5], [5, -1.2], [6, -1.2],
      [-2, -1.3], [-1, -1.3], [-3, -1.3], [-5, -1.3],
      [2, -1.0], [3, -1.0], [1, -1.0], [0, -1.0], [4, -1.0],
    ];
    const rightShoulderAims = [
      [6, -2.0], [9, -2.0], [12, -2.0], [8, -2.0], [10, -2.5], [15, -3.0],
    ];
    const leftShoulderAims = [
      [-3.5, -1.3], [-4, -1.0], [-8, -1.0], [-6, -2.0], [-9, -2.0], [-12, -2.0], [-8, -2.0], [-10, -2.5], [-15, -3.0], [-6, -1.5], [-10, -1.5],
    ].concat(largeSpread ? [] : [[-12, -2.5]]);
    const upperAims = largeSpread ? [
      [15, -4.0], [20, -4.0], [-15, -4.0], [-20, -4.0],
      [10, -3.5], [-10, -3.5], [5, -3.5], [-5, -3.5], [0, -3.5],
    ] : [
      [15, -3.0], [20, -3.0], [-15, -3.0], [-20, -3.0],
      [10, -3.0], [-10, -3.0], [5, -3.0], [-5, -3.0], [0, -3.0],
    ];
    const lowerAims = largeSpread ? [
      [0, -3.0], [5, -3.0], [-5, -3.0],
    ] : [
      [0, -2.5], [5, -2.5], [-5, -2.5],
    ];

    let sideIdx = 0, rShIdx = 0, lShIdx = 0, upIdx = 0, loIdx = 0;
    const signAssigned = new Array(signAims.length).fill(false);
    function pickAim(th, ph, sigmaR) {
      const zComp = Math.sin(th) * Math.cos(ph);
      const yComp = Math.sin(th) * Math.sin(ph);
      const sideMag = Math.abs(yComp);
      const upMag = Math.abs(zComp);
      // sign points: try all unassigned sign aims for a match
      for (let si = 0; si < signAims.length; si++) {
        if (signAssigned[si]) continue;
        const sa = signAims[si];
        const isUpperFacet = zComp > 0.1 && sideMag < upMag * 1.2;
        const isSideFacet = sideMag > upMag * 1.2;
        const typeOK = (sa.upper && isUpperFacet) || (!sa.upper && isSideFacet);
        const distOK = sa.near ? sigmaR > 1.0 : sigmaR < 1.5;
        if (typeOK && distOK) {
          signAssigned[si] = true;
          return { h: sa.h, v: sa.v, di: sa.di };
        }
      }
      let aim;
      // near left-side facets (large image) → foreground, not cut-off (avoids 0.5U 1.5L leak)
      const isLeft = yComp < 0;
      if (isLeft && sigmaR > 1.5 && sideMag > upMag * 1.2) {
        aim = upperAims[upIdx++ % upperAims.length];
      } else if (sideMag > upMag * 1.2) {
        if (yComp > 0) {
          if (rShIdx < rightShoulderAims.length && sideIdx > sideAims.length * 0.5) {
            aim = rightShoulderAims[rShIdx++ % rightShoulderAims.length];
          } else {
            aim = sideAims[sideIdx++ % sideAims.length];
          }
        } else {
          if (lShIdx < leftShoulderAims.length && sideIdx > sideAims.length * 0.5) {
            aim = leftShoulderAims[lShIdx++ % leftShoulderAims.length];
          } else {
            aim = sideAims[sideIdx++ % sideAims.length];
          }
        }
      } else if (zComp > 0) {
        aim = upperAims[upIdx++ % upperAims.length];
      } else {
        aim = lowerAims[loIdx++ % lowerAims.length];
      }
      return { h: aim[0], v: aim[1], di: L };
    }

    // build facets with a given V-push scale (1.0 = default)
    function buildFacets(pushScale) {
      const surfaces = [];
      let placed = 0;
      // reset aim assignment state
      sideIdx = 0; rShIdx = 0; lShIdx = 0; upIdx = 0; loIdx = 0;
      signAssigned.fill(false);

    for (const c of candidates) {
      if (placed >= budget) break;
      const { th, ph, dth, dph } = c;
      const d = dirOf(th, ph);
      const rMax = reach(d);
      if (rMax < keep + 2) continue;

      // pick aim based on facet zone
      const rTarget = rMax * (1 - s.rim);
      const sigmaR = (fR / Math.max(rTarget, 1)) * R2D;
      const aim = pickAim(th, ph, sigmaR);
      let hA = aim.h, vA = aim.v, di = aim.di;

      // adapt V: push below-cut-off aims down to keep image below cut-off
      // largeSpread (cylinder-like): near facets (sigmaR>0.8) need aggressive push (2.0), far facets gentle (1.1)
      // small spread (ellipsoid-like): sigmaR² for all (preserves H 8L min)
      // pushScale: trace feedback can increase this if above-cut-off leaks are detected
      if (vA < 0) {
        let push;
        if (largeSpread) push = sigmaR > 0.8 ? sigmaR * 2.0 : sigmaR * 1.1;
        else push = sigmaR * sigmaR;
        push *= pushScale;
        const vMax = -0.4 - push;
        if (vA > vMax) vA = vMax;
      }

      let facet = null;
      for (let shrink = 1; shrink >= 0.4; shrink *= 0.88) {
        const r = rTarget * shrink;
        if (r < keep + 1) break;
        const P = V.madd(S, d, r);
        if (!insideEnv(P) || !insideKeep(P)) continue;
        const dAim = FarField.dirOf(hA, vA, conv);
        const Z = V.madd(S, dAim, L);
        const cq = Geo.facetQuadric(P, S, Z, di);
        const spts = quadPts(cq, P, th, ph, dth, dph, 3);
        if (!spts) continue;
        if (!spts.every((p) => insideEnv(p) && insideKeep(p))) continue;
        const c4 = [spts[0], spts[3], spts[15], spts[12]];
        if (!c4.every((p) => insideEnv(p) && insideKeep(p))) continue;
        const surf = { type: 'facet', id: 't', P, S0: S.slice(), Z, flat: false, di,
          clip: { kind: 'poly', pts3: c4 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
        if (!outlineOK(surf)) continue;
        facet = { P, pts3: c4, r };
        break;
      }
      if (!facet) continue;

      const id = 'A' + placed;
      const Z = V.madd(S, FarField.dirOf(hA, vA, conv), L);
      surfaces.push({
        type: 'facet', id, group: 'A', P: facet.P, S0: S.slice(), Z, flat: false, di,
        clip: { kind: 'poly', pts3: facet.pts3 }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
      });
      placed++;
    }
      return { surfaces, placed };
    }

    // ---- trace-based feedback loop ----
    // Build initial facets, trace to check for above-cut-off leaks, increase V push if needed.
    let pushScale = 1.0;
    let result = buildFacets(pushScale);
    let surfaces = result.surfaces;

    // If tools.trace is available, do a quick pilot trace to detect above-cut-off leaks
    if (tools.trace && surfaces.length > 0 && input.spec) {
      try {
        const fixed = input.fixed || [];
        const tr = tools.trace(surfaces.concat(fixed), { rays: 200000, spec: true, seed: input.seed || 1 });
        if (tr && tr.spec && tr.spec.rows) {
          // find rows that actually FAIL (pilot noise can cause false positives, so only trigger on hard fails)
          // max-limit fails (isMin=false): above-cut-off leaks
          // min-limit fails (isMin=true): hot spot/shoulder too dim
          // exclude cut-off rows (fundamental limitation, not fixable by V push)
          let leaks = 0;
          for (const r of tr.spec.rows) {
            if (r.verdict !== 'fail') continue;
            if (r.name && r.name.startsWith('Cut-off')) continue;
            if (r.isMin === false) leaks++;
          }
          if (leaks > 0) {
            // rebuild with more push to suppress above-cut-off leaks
            pushScale = 1.15;
            result = buildFacets(pushScale);
            surfaces = result.surfaces;
            // verify: if still leaking, push harder
            try {
              const tr2 = tools.trace(surfaces.concat(fixed), { rays: 200000, spec: true, seed: input.seed || 1 });
              if (tr2 && tr2.spec && tr2.spec.rows) {
                let leaks2 = 0;
                for (const r of tr2.spec.rows) {
                  if (r.verdict !== 'fail') continue;
                  if (r.name && r.name.startsWith('Cut-off')) continue;
                  if (r.isMin === false && r.value > r.bound) leaks2++;
                }
                if (leaks2 > 0) {
                  pushScale = 1.3;
                  result = buildFacets(pushScale);
                  surfaces = result.surfaces;
                }
              }
            } catch (e) { /* trace failed, keep first rebuild */ }
          }
        }
      } catch (e) { /* trace failed, use initial build */ }
    }

    tools.progress(1);
    return { surfaces, intent: [], notes: ['placed ' + result.placed + ' facets, pushScale ' + pushScale.toFixed(2)], needs: { bounces: 3 } };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
