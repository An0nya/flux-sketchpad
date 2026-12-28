/* Flux headlamp bench: dsv41flash-hl-v14g4-agents's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv41flash-hl-v14g4-agents--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// Low-beam solver v0.3: ModeA spoke reflector driven by a hand-shaped FMVSS LB2V intensity target.
(function (root) {
  'use strict';
  const RF = root.RF, V = RF.V, Geo = RF.Geo;
  const D2R = Math.PI / 180;

  // Desired far-field intensity (relative cd) as a function of h (deg, + = right) and v (deg, + = up).
  function targetI(h, v) {
    const cut = h < 0 ? -1.00 : Math.min(1.0, -0.80 + 0.22 * h);
    let I = 0;
    if (v <= cut) {
      const hot = 22000 * Math.exp(-(((h - 1.9) / 3.6) ** 2) - (((v + 1.65) / 0.85) ** 2));
      const far = 4800 * Math.exp(-(((v + 1.20) / 0.50) ** 2)) * Math.exp(-((h / 23) ** 4));
      const wide = 2200 * Math.exp(-(((v + 2.1) / 1.30) ** 2)) * Math.exp(-((h / 18) ** 4));
      const fore = 2500 * Math.exp(-(((v + 3.8) / 1.25) ** 2)) * Math.exp(-((h / 18) ** 4));
      const edge = 500 * Math.exp(-(((v + 1.3) / 0.9) ** 2)) * Math.exp(-(((Math.abs(h) - 20) / 4) ** 2));
      I = hot + far + wide + fore + edge;
      I = Math.min(I, 10500 + 400 * Math.max(0, -v));
    } else {
      const up = Math.max(0, v - cut);
      const side = Math.exp(-((Math.abs(h) / 11) ** 2));
      const base = (h < -1.5 ? 55 : 140) * Math.exp(-((up / 2.5) ** 2)) * side;
      const sign = h > 0.8 && h < 4.0 ? 220 * Math.exp(-(((v - 0.55) / 0.55) ** 2)) : 0;
      const far4 = 70 * Math.exp(-(((Math.abs(h) - 8) / 3.0) ** 2) - (((v - 4) / 1.6) ** 2));
      I = base + sign + far4;
    }
    if (Math.abs(h) > 24) I *= Math.exp(-(((Math.abs(h) - 24) / 3) ** 2));
    if (v > 11 || v < -9.5) I *= 0;
    return I;
  }
  function customPaint(input) {
    const T = RF.Engine.targetFrame(input.target), R = input.target.res, c = input.source.pos;
    const out = new Array(R * R).fill(0);
    let mx = 0;
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const [u, vv] = RF.Engine.cellCenter(T, i, j);
      const p = RF.Engine.targetUVtoWorld(T, u, vv), d = V.norm(V.sub(p, c));
      const hv = RF.FarField.hvOf(d, input.spec.conv || 'A');
      const I = targetI(hv[0], hv[1]);
      out[j * R + i] = I; if (I > mx) mx = I;
    }
    if (mx > 0) for (let k = 0; k < out.length; k++) out[k] = +(out[k] / mx).toFixed(5);
    return out;
  }
  function shrinkSurface(s, k) {
    const fq = (!s.flat && Array.isArray(s.vg)) ? Geo.facetQuadric2(s.P, s.S0, s.Z, s.vg, s.ax) : Geo.facetQuadric(s.P, s.S0, s.Z, s.flat ? null : s.di);
    const ex = V.inPlane(fq.n, null), ey = V.cross(fq.n, ex);
    s.clip = { kind: 'poly', pts3: s.clip.pts3.map((q) => { const d = V.sub(q, s.P); return V.add(s.P, V.add(V.mul(ex, V.dot(d, ex) * k), V.mul(ey, V.dot(d, ey) * k))); }) };
  }
  function retargetFeatures(surfaces, input, S) {
    const Solver = RF.Solver, T = RF.Engine.targetFrame(input.target), dT = input.target.distance;
    const conv = (input.spec && input.spec.conv) || 'A';
    const hvOfZ = (z) => RF.FarField.hvOf(V.norm(V.sub(z, S)), conv);
    const feats = [
      { h: 1.5, v: -1.5, sig: 0.9, pick: [8, -1], cap: 13 },
      { h: 1.5, v: -1.5, sig: 1.1, pick: [10, -1.5], cap: 13 },
      { h: 1.5, v: -1.5, sig: 1.3, pick: [6, -2], cap: 13 },
      { h: 1.5, v: -1.5, sig: 0.9, pick: [4, -2], cap: 13 },
      { h: 1.5, v: -1.5, sig: 1.0, pick: [12, -1], cap: 13 },
      { h: 15, v: -2, sig: 2.0, pick: [20, -2], cap: 8 },
      { h: 1.5, v: -1.2, sig: 0.9, pick: [8, -1.5] },
      { h: 1.5, v: -1.2, sig: 1.1, pick: [3, -1] },
      { h: 9, v: -2, sig: 1.6, pick: [0, -3], cap: 8 },
      { h: 8, v: 4, sig: 1.2, pick: [1, -0.7], minZ: 4 },
      { h: -8, v: 4, sig: 1.2, pick: [-1, -0.7], minZ: 4 },
      { h: 2, v: 1.5, sig: 1.3, pick: [2, -0.6], minZ: 2 },
    ];
    const used = new Set();
    for (const f of feats) {
      let best = null, bs = -Infinity;
      for (const s of surfaces) {
        if (used.has(s.id) || !s.clip || s.clip.kind !== 'poly') continue;
        const P = s.P, pz = P[2], py = P[1];
        if (pz < f.minZ) continue;
        if (f.v > 0.5 && f.side * py < 0) continue;       // upper features need facets on the same side
        const hv = hvOfZ(s.Z);
        let sc;
        if (f.pick) sc = -Math.abs(hv[0] - f.pick[0]) - Math.abs(hv[1] - f.pick[1]);
        else sc = -Math.abs(hv[0] - f.h) * 0.15 - Math.abs(hv[1] - f.v) * 0.15 + pz * 0.02 - Math.abs(P[0]) * 0.01;
        if (hv[1] < -2) sc -= 3;
        if (sc > bs) { bs = sc; best = s; }
      }
      if (!best) continue;
      used.add(best.id);
      const P = best.P;
      const oldfq = Geo.facetQuadric(P, S, best.Z, best.flat ? null : best.di);
      const fr0 = Solver.facetFrame(oldfq);
      let hx = 0, hy = 0;
      for (const q of best.clip.pts3) { const d = V.sub(q, P); hx = Math.max(hx, Math.abs(V.dot(d, fr0.ex))); hy = Math.max(hy, Math.abs(V.dot(d, fr0.ey))); }
      hx = Math.min(hx, f.cap || 6.5); hy = Math.min(hy, f.cap || 6.5);
      const Z = RF.Engine.targetUVtoWorld(T, dT * Math.tan(f.h * D2R), dT * Math.tan(f.v * D2R));
      const apCov = [hx * hx / 3, 0, hy * hy / 3];
      const sv = Solver.solveVergence(T, input.source, { P, S0: S, Z, apCov }, dT * Math.tan(f.sig * D2R));
      if (!sv.ok) continue;
      const fq = Geo.facetQuadric(P, S, Z, sv.di), fr = Solver.facetFrame(fq);
      const old = { Z: best.Z, di: best.di, flat: best.flat, clip: best.clip };
      let ok = false; const tol = 1e-6 * Math.max(...input.envelope.half), keep = input.envelope.keepOut || 0;
      for (const sc of [1, 0.85, 0.72, 0.60, 0.48, 0.36]) {
        const pts3 = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => V.add(P, V.add(V.mul(fr.ex, x * sc), V.mul(fr.ey, y * sc))));
        best.Z = Z; best.di = sv.di; best.flat = false; best.clip = { kind: 'poly', pts3 };
        ok = true;
        try {
          const G1 = Geo.compile([best]);
          for (const poly of Geo.outline(G1, 0)) for (const q of poly) {
            if (!Geo.envInside(input.envelope, q, tol) || V.dist(q, S) < keep * (1 - 1e-6)) ok = false;
          }
        } catch (e) { ok = false; }
        if (ok) break;
      }
      if (!ok) { best.Z = old.Z; best.di = old.di; best.flat = old.flat; best.clip = old.clip; }
    }
    return surfaces;
  }
  RF.Solvers.register({
    id: 'lb-spoke', name: 'Low beam spoke', version: '0.3', modes: ['paint'],
    settings: [
      { key: 'facetType', label: 'Facets', type: 'select', options: [{ value: 'curved', label: 'curved' }, { value: 'flat', label: 'flat' }], default: 'curved' },
      { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 },
      { key: 'inset', label: 'Envelope inset', type: 'range', min: 0.5, max: 1, step: 0.01, default: 0.88 },
      { key: 'floor', label: 'Spot sigma floor (deg)', type: 'number', min: 0, max: 5, step: 0.1, default: 0 },
    ],
    solve(input, s, tools) {
      const S = input.source.pos.slice();
      const paint = customPaint(input);
      const sigFloor = Math.tan((s.floor || 0) * D2R) * V.dist([input.target.distance,0,0], S);
      let plan = null, g = null, usedScale = 1;
      // Asymmetric housings can force ModeA's smallest r0 past the rear wall.  Plan inside a
      // shrunken copy of the envelope; every facet is then still inside the real one.
      for (const sc of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) {
        const env = sc === 1 ? input.envelope : { shape: input.envelope.shape, center: input.envelope.center.slice(),
          half: input.envelope.half.map((x) => x * sc), axis: input.envelope.axis, keepOut: input.envelope.keepOut };
        const scene = { source: input.source, target: input.target, envelope: env,
          modeA: { paint, budget: input.limits.maxFacets, facetType: s.facetType, reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
        plan = RF.ModeA.plan(scene);
        if (plan.error) continue;
        if (sigFloor > 0) for (const z of plan.zones) if (z && !z.empty) {
          const c = z.centroid || [0, 0];
          if (c[1] < -2.0 || Math.abs(c[0]) > 8 || c[1] > 0.5) z.sigma = Math.max(z.sigma, sigFloor);
        }
        g = RF.ModeA.build(plan);
        if (g.surfaces.length) { usedScale = sc; break; }
      }
      if (!g || !g.surfaces.length) {
        // Last resort for strongly asymmetric shells: plan inside a source-centred ellipsoid that
        // reaches the rear wall.  It is a subset of the housing, so built facets still fit.
        const iv = Geo.envInterval(input.envelope, S, [-1, 0, 0]);
        const rear = iv && iv[1] > 0 ? iv[1] : Math.max(10, input.envelope.keepOut || 5);
        const pe = { shape: 'ellipsoid', center: S.slice(), axis: 0, keepOut: input.envelope.keepOut,
          half: [rear, Math.max(8, input.envelope.half[1] * 0.55), Math.max(8, input.envelope.half[2] * 0.8)] };
        const scene = { source: input.source, target: input.target, envelope: pe,
          modeA: { paint, budget: input.limits.maxFacets, facetType: s.facetType, reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
        plan = RF.ModeA.plan(scene);
        if (plan && !plan.error) {
          if (sigFloor > 0) for (const z of plan.zones) if (z && !z.empty) {
            const c = z.centroid || [0, 0];
            if (c[1] < -2.0 || Math.abs(c[0]) > 8 || c[1] > 0.5) z.sigma = Math.max(z.sigma, sigFloor);
          }
          g = RF.ModeA.build(plan);
          if (g.surfaces.length) usedScale = 'fallback';
        }
      }
      if (!g || !g.surfaces.length) return { surfaces: [], intent: [], notes: ['ModeA: ' + ((g && g.report.error) || (plan && plan.error) || 'no facets')] };
      if (typeof globalThis !== 'undefined') globalThis.__lbPlan = plan;
      const surfaces = retargetFeatures(g.surfaces.map((x) => Object.assign({}, x)), input, S);
      const extras = [];
      for (const x of surfaces) shrinkSurface(x, s.inset);
      let G; try { G = Geo.compile(surfaces); } catch (e) { return { surfaces, intent: g.intent, notes: ['compile failed'] }; }
      let bad = 0; const tol = 1e-6 * Math.max(...input.envelope.half), keep = input.envelope.keepOut || 0;
      for (let i = 0; i < G.n; i++) { let b = false; for (const poly of Geo.outline(G, i)) for (const p of poly) if (!Geo.envInside(input.envelope, p, tol) || V.dist(p, S) < keep * (1 - 1e-6)) b = true; if (b) bad++; }
      return { surfaces, intent: g.intent, notes: (g.report.warnings || []).concat(['custom paint, envelope scale ' + usedScale + ', inset ' + s.inset + ', bad ' + bad]) };
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
