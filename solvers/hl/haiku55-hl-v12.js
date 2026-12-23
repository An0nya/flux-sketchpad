/* Flux headlamp bench: haiku55-hl-v12's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v12--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solver.js — headlamp low beam (FMVSS 108 LB2V, Spec mode) for a single-filament halogen in a housing.
 *
 * Design: a faceted shell around the bulb. The shell is cut into bands of polar angle (from the bulb axis, +x =
 * beam) and sectors of azimuth. Each cell is one collimated facet (paraboloid, di = ∞) on the housing wall along
 * its direction from the bulb. Each facet's aim (H, V in degrees) comes from six parameters per polar band (a smooth
 * function of the azimuth), so the whole design is 6 × bands numbers. Those are tuned by a deterministic pattern
 * search that scores the judge's own rows (tools.trace with spec: true) with a fixed evaluation count.
 * No clock, no random numbers: the same input gives the same surfaces.
 */
(function () {
  'use strict';

  const D2R = Math.PI / 180;
  const COLLIMATED_DI = 1e308;        // JSON-safe "infinite" image distance (see js/geometry.js facetQuadric)
  const AIM_RANGE = 1000;             // mm: aim point distance for the facet's Z (only its direction matters)
  const THETA_LO = 25, THETA_HI = 170; // polar bands from the bulb axis (deg); forward cone (≤ 25°) is the black top's
  const WALL_MARGIN = 2;               // mm kept between a facet's edge and the housing wall

  // ---- small vector helpers (plain arrays) ----
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // orthonormal frame around the bulb axis: a (beam axis), e1, e2
  function frame(axis) {
    const a = norm(axis);
    const t = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(a, t));
    const e2 = cross(a, e1);
    return { a, e1, e2 };
  }
  const dirAt = (fr, th, ph) => {        // unit direction from the bulb at polar angle th (deg), azimuth ph (rad)
    const s = Math.sin(th * D2R), c = Math.cos(th * D2R);
    return add(mul(fr.a, c), add(mul(fr.e1, s * Math.cos(ph)), mul(fr.e2, s * Math.sin(ph))));
  };

  // ---- the layout: which cells exist (independent of the aims) ----
  function layout(input, settings) {
    const budget = Math.max(1, input.limits.maxFacets | 0);
    const nTheta = budget >= 20 ? 5 : budget >= 10 ? 3 : 1;
    const nPhi = Math.max(1, Math.min(16, Math.floor(budget / nTheta)));
    const cells = [];
    for (let b = 0; b < nTheta; b++) {
      const th0 = THETA_LO + (THETA_HI - THETA_LO) * b / nTheta, th1 = THETA_LO + (THETA_HI - THETA_LO) * (b + 1) / nTheta;
      for (let k = 0; k < nPhi; k++) {
        const ph0 = 2 * Math.PI * k / nPhi, ph1 = 2 * Math.PI * (k + 1) / nPhi;
        cells.push({ b, k, th0, th1, ph0, ph1, thc: (th0 + th1) / 2, phc: (ph0 + ph1) / 2 });
      }
    }
    return cells;
  }

  // ---- geometry of one cell: its facet position P (on the housing wall) and corner directions ----
  // returns null when the cell cannot hold a facet inside the envelope and the bulb's clearance
  function cellGeometry(input, fr, cell, settings) {
    const S0 = input.source.pos, env = input.envelope, keep = env.keepOut || 0;
    const dC = dirAt(fr, cell.thc, cell.phc);
    const iv = RF.Geo.envInterval(env, S0, dC);
    if (!iv || !(iv[1] > iv[0])) return null;
    const rMin = Math.max(keep + 3, settings.minDistance || 0);
    const r = iv[1] - WALL_MARGIN;
    if (!(r > rMin)) return null;
    const P = add(S0, mul(dC, r));
    // corner directions of the cell (outer ring), in order; each corner's radius is clamped to the housing along its own
    // direction, so the patch stays inside the envelope even where the wall is closer than at the cell centre
    const corners = [[cell.th0, cell.ph0], [cell.th0, cell.ph1], [cell.th1, cell.ph1], [cell.th1, cell.ph0]]
      .map(([th, ph]) => dirAt(fr, th, ph));
    const rc = corners.map((c) => {
      const ivc = RF.Geo.envInterval(env, S0, c);
      return ivc && ivc[1] > ivc[0] ? Math.min(r, ivc[1] - WALL_MARGIN) : r;
    });
    return { P, r, corners, rc, S0 };
  }

  // One facet: aim (h, v) and a scale f → surface.  Its corners sit on the bulb-centred sphere; the engine lifts the clip
  // onto the facet's own surface, which can bulge past the corners (a paraboloid through a back-side point has its vertex
  // behind the housing's back face).  So a cell can be scaled toward the bulb (point and footprint together).
  function makeSurf(g, i, d, f, refl) {
    const P = add(g.S0, sub(g.P, g.S0).map((x) => x * f));
    const Z = add(P, mul(d, AIM_RANGE));
    const pts = g.corners.map((c, j) => add(g.S0, mul(c, g.rc[j] * f)));
    return {
      type: 'facet', id: 'F' + i, P, S0: g.S0.slice(), Z, flat: false, di: COLLIMATED_DI,
      clip: { kind: 'poly', pts3: pts }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false },
    };
  }
  // the largest scale ≤ fStart (in 7 % steps, not below 0.2) whose outline lies inside the envelope; null if none
  function fitScale(input, g, i, d, fStart, refl) {
    const env = input.envelope, tol = 1e-6 * Math.max(...env.half);
    for (let f = fStart; f >= 0.2; f *= 0.93) {
      const surf = makeSurf(g, i, d, f, refl);
      let inside = true;
      try {
        const G = RF.Geo.compile([surf]);
        for (const poly of RF.Geo.outline(G, 0)) for (const q of poly) if (!RF.Geo.envInside(env, q, tol)) inside = false;
      } catch (e) { inside = false; }
      if (inside) return { surf, f };
    }
    return null;
  }

  // ---- the objective: how far the judge's rows are from passing, plus a light-efficiency reward ----
  // Continuous on purpose (log ratio to the bound, floor at 2 % of the bound) so a search can climb out of a fail.
  function penaltyOf(res, power) {
    const rows = (res.spec && res.spec.rows) || [];
    let J = 0, fails = 0, unsure = 0;
    for (const r of rows) {
      const supp = /\(bench\)/.test(r.name), w = supp ? 0.5 : 1;
      let p = 0;
      if (r.kind === 'gradient') { p = Number.isFinite(r.value) ? Math.max(0, 0.13 - r.value) * 10 : 3; }
      else if (r.kind === 'linearity') { p = Number.isFinite(r.value) ? Math.max(0, r.value - 0.2) * 10 : 3; }
      else if (r.isMin) { p = Math.max(0, Math.log(r.bound / (Math.max(r.value, 0) + 0.02 * r.bound))); }
      else { p = Math.max(0, Math.log((Math.max(r.value, 0) + 0.02 * r.bound) / r.bound)); }
      if (r.verdict === 'fail') fails++;
      if (r.verdict === 'unsure') unsure++;
      J += w * p;
    }
    const eff = res.spec && res.spec.lmWindow ? res.spec.lmWindow / power : 0;
    return { J: J - eff, fails, unsure, eff };
  }

  // ---- the aims: six parameters per polar band (6 × 5 = 30 numbers for the default layout, not two per facet) ----
  //   h = Q + H · sin(φ) + G · cos(φ)     (sideways: spread across the azimuth, and a tilt with height)
  //   v = V + W · cos(φ) + X · sin(φ)     (elevation: top vs bottom facets, and a tilt across the beam)
  // φ is the azimuth of the cell about the bulb axis; cos φ > 0 is the top of the housing (e1 = up).
  const PER_BAND = 6;
  const aimOf = (cell, p) => {
    const o = PER_BAND * cell.b, c = Math.cos(cell.phc), sn = Math.sin(cell.phc);
    return [p[o] + p[o + 1] * sn + p[o + 2] * c, p[o + 3] + p[o + 4] * c + p[o + 5] * sn];
  };
  const initialParams = (nBands) => {
    const p = [];
    for (let b = 0; b < nBands; b++) p.push(0, 8, 0, -2.5, 0, 0);
    return p;
  };

  RF.Solvers.register({
    id: 'hl-band-search', name: 'Headlamp band search (LB2V)', version: '0.2', modes: ['paint'],
    settings: [
      { key: 'minDistance', label: 'Min facet distance from the bulb (mm)', type: 'number', min: 0, step: 0.5, default: 0,
        help: 'keep facets at least this far from the bulb' },
      { key: 'rays', label: 'Rays per search trace', type: 'number', min: 100000, step: 50000, default: 150000,
        help: 'every candidate in the search is judged with this many rays' },
      { key: 'evals', label: 'Search evaluations', type: 'number', min: 1, step: 10, default: 240,
        help: 'a fixed count, not a clock, so the result is deterministic' },
    ],
    solve(input, settings, tools) {
      const power = input.source.power;
      const refl = input.limits.reflectivity;
      const fr = frame(input.source.axis || [1, 0, 0]);
      const cells = layout(input, settings);
      const nBands = Math.max(...cells.map((c) => c.b)) + 1;
      // geometry and envelope fit once, with each band's starting aim (the fit is cached per cell)
      const p0 = initialParams(nBands);
      const cand = [];
      cells.forEach((c, i) => {
        const g = cellGeometry(input, fr, c, settings);
        if (!g) return;
        const [h, v] = aimOf(c, p0), d = RF.FarField.dirOf(h, v, 'A');
        const fit = fitScale(input, g, i, d, 1, refl);
        if (fit) cand.push({ cell: c, i, g, f: fit.f });
      });
      const n = cand.length;
      const buildAt = (p) => cand.map((k) => {
        const [h, v] = aimOf(k.cell, p);
        return makeSurf(k.g, k.i, RF.FarField.dirOf(h, v, 'A'), k.f, refl);
      });
      const evalAt = (p) => {
        const surfaces = buildAt(p);
        const res = tools.trace(surfaces, { rays: settings.rays, spec: true });
        return { p: p.slice(), res, ...penaltyOf(res, power) };
      };

      let x = p0.slice(), best = evalAt(x), evals = 1, step = 4;
      const budget = settings.evals;
      while (step > 0.1 && evals < budget) {
        let improved = false;
        for (let j = 0; j < x.length && evals < budget; j++) {
          for (const sgn of [1, -1]) {
            if (evals >= budget) break;
            const y = x.slice(); y[j] += sgn * step;
            const e = evalAt(y); evals++;
            if (e.J < best.J) { best = e; x = y; improved = true; break; }
          }
        }
        if (!improved) step /= 2;
      }
      // final: fit every facet to its final aim (scale can only shrink); a facet that does not fit is dropped
      let dropped = 0;
      const surfaces = [];
      for (const k of cand) {
        const [h, v] = aimOf(k.cell, best.p);
        const fit = fitScale(input, k.g, k.i, RF.FarField.dirOf(h, v, 'A'), k.f, refl);
        if (fit) surfaces.push(fit.surf); else dropped++;
      }
      tools.progress && tools.progress(1);
      return {
        surfaces,
        intent: [],
        notes: [
          'facets: ' + surfaces.length + ' of ' + cells.length + ' cells (' + dropped + ' dropped after the final fit)',
          'bands: ' + nBands + ' × ' + PER_BAND + ' aim parameters; search: ' + evals + ' evaluations at ' + settings.rays + ' rays, J ' + best.J.toFixed(3),
          'search judge at its rays: fail ' + best.fails + ', unsure ' + best.unsure + ', efficiency ' + best.eff.toFixed(3),
        ],
      };
    },
  });
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
