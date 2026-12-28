/* Flux headlamp bench: dsv4pro-hl-v14-agents-r2's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-dsv4pro-hl-v14-agents-r2--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — Low-beam halogen headlamp solver v0.17
// Narrow low-beam paint (hot spot + two spread bars) built by ModeA, plus four
// small flat sign facets that lift the required overhead sign points above the cut-off.
// Projector-style forward-ellipsoid housings (H7) are handled by re-generating with a
// nearer aim target so ModeA's minimum facet distance fits the tighter envelope.
(function() {
  'use strict';
  const { ModeA } = RF;
  const D2R = Math.PI / 180;
  const V = RF.V;

  function lowBeamPaint(target) {
    const res = target.res, dist = target.distance, half = target.size / 2, cell = 2 * half / res;
    const cells = new Float64Array(res * res);
    const put = (h, v, w) => {
      const u = dist * Math.tan(h * D2R);
      const vv = dist * Math.tan(v * D2R) / Math.cos(h * D2R);
      const i = Math.round((u + half) / cell - 0.5), j = Math.round((vv + half) / cell - 0.5);
      if (i >= 0 && i < res && j >= 0 && j < res) { const idx = j * res + i; if (w > cells[idx]) cells[idx] = w; }
    };
    // Hot spot: flat in V (sharp cut-off at -0.6), gaussian in H
    for (let h = -2; h <= 8; h += 0.25) {
      for (let v = -3.0; v <= -0.6; v += 0.2) {
        const dh = (h - 1.7) / 1.7;
        put(h, v, Math.exp(-dh * dh));
      }
    }
    // Mid spread bar
    for (let h = -22; h <= 22; h += 0.5) {
      for (let v = -4.0; v <= -1.2; v += 0.2) {
        const dh = h / 19, dv = (v + 2.0) / 0.5;
        put(h, v, 0.40 * Math.exp(-dh * dh - dv * dv));
      }
    }
    // Low spread bar
    for (let h = -22; h <= 22; h += 0.5) {
      for (let v = -5.0; v <= -3.0; v += 0.2) {
        const dh = h / 19, dv = (v + 4.0) / 0.6;
        put(h, v, 0.15 * Math.exp(-dh * dh - dv * dv));
      }
    }
    return { res, cells };
  }

  function signFacet(id, P, S, Z, halfW, halfH, refl) {
    const fq = RF.Geo.facetQuadric(P, S, Z, null); // flat
    const n = fq.n;
    const ref = Math.abs(n[2]) < 0.95 ? [0, 0, 1] : [1, 0, 0];
    const ex = V.norm(V.sub(ref, V.mul(n, V.dot(n, ref))));
    const ey = V.cross(n, ex);
    const corners = [
      V.add(V.add(P, V.mul(ex, halfW)), V.mul(ey, halfH)),
      V.add(V.sub(P, V.mul(ex, halfW)), V.mul(ey, halfH)),
      V.sub(V.sub(P, V.mul(ex, halfW)), V.mul(ey, halfH)),
      V.sub(V.add(P, V.mul(ex, halfW)), V.mul(ey, halfH)),
    ];
    return { type: 'facet', id, group: 'A', P: P.slice(), S0: S.slice(), Z: Z.slice(), flat: true, clip: { kind: 'poly', pts3: corners }, optics: { interaction: 'reflect', reflectivity: refl, twoSided: false } };
  }

  function filterEnvelope(surfaces, env) {
    let G;
    try { G = RF.Geo.compile(surfaces); } catch (e) { return surfaces; }
    const tol = 1e-6 * Math.max(...env.half) * 0.5;
    const bad = new Set();
    for (let k = 0; k < G.n; k++) {
      for (const poly of RF.Geo.outline(G, k)) {
        for (const p of poly) if (!RF.Geo.envInside(env, p, tol)) { bad.add(G.metas[k].id); break; }
        if (bad.has(G.metas[k].id)) break;
      }
    }
    if (!bad.size) return surfaces;
    return surfaces.filter((s) => !bad.has(s.id));
  }

  RF.Solvers.register({
    id: 'halogen-lowbeam', name: 'Halogen low beam', version: '0.17', modes: ['paint'], settings: [],
    solve(input, settings, tools) {
      const refl = input.limits.reflectivity;
      const paint = lowBeamPaint(input.target);
      const budget = Math.max(1, input.limits.maxFacets - 4);
      // ModeA's minimum facet distance is 0.2 % of the source→target-centroid throw
      // (≈50mm at 25m).  Projector-style forward-ellipsoid housings (H7) have their back
      // closer than that, so the plan finds no facet that fits.  Re-generating with a
      // nearer aim target shrinks rMin and lets the paint plan fit the tighter envelope;
      // the facets aim along the same angular directions, so the far field is unchanged.
      let surfaces = null;
      for (const gd of [25000, 18000, 12000, 8000]) {
        const gtarget = Object.assign({}, input.target, { distance: gd });
        const scene = {
          source: input.source, target: gtarget, envelope: input.envelope,
          modeA: { paint: paint.cells, budget, facetType: 'curved', reflectivity: refl, minDistance: 0 },
        };
        const result = ModeA.generate(scene);
        if (result.surfaces.length) { surfaces = result.surfaces; break; }
      }
      if (!surfaces) surfaces = [];
      // Four small flat sign facets for the overhead sign points.
      const S = [0, 0, 0], dist = input.target.distance;
      const aim = (h, v) => [dist * Math.cos(v * D2R) * Math.cos(h * D2R), dist * Math.cos(v * D2R) * Math.sin(h * D2R), dist * Math.sin(v * D2R)];
      const signs = [
        ['S1', [40, 15, -45], aim(-8, 4)],   // 4U 8L
        ['S2', [40, -15, -45], aim(8, 4)],   // 4U 8R
        ['S3', [40, 5, -40], aim(-4, 2)],    // 2U 4L
        ['S4', [40, -5, -38], aim(2, 1.5)],  // 1.5U 1R-3R
      ];
      for (const [id, P, Z] of signs) surfaces.push(signFacet(id, P, S, Z, 5, 5, refl));
      surfaces = filterEnvelope(surfaces, input.envelope);
      return { surfaces, notes: ['placed ' + surfaces.length + ' facets'] };
    },
  });
})();
}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
