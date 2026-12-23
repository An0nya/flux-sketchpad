/* Flux headlamp bench: haiku55-hl-v14-ctx's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-haiku55-hl-v14-ctx--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
/* solvers/solver.js: headlamp low-beam solver for FMVSS 108 LB2V (Spec mode).
 * Closed loop around RF.ModeA (the default paint solver's core), driven by input.spec:
 *   1. paint target: a US-shaped low beam (cut-off at input.spec.aim.line on the oncoming side, rising to 1U on the own
 *      side), with the spec's floors and ceilings applied per cell, as RF.Spec.workingPaint does;
 *   2. one dedicated flat facet per sparse spec minimum (points under sparseCd, e.g. 4U 8L and 2D 15R), aimed straight at
 *      the point; its area sets its flux;
 *   3. each loop: build -> trace with the spec judge -> re-weight the paint (delivered grid vs target) and the sparse
 *      facets' areas (measured row vs minimum) -> repeat.  The iterate with the fewest regulation fails is returned.
 * Deterministic: fixed seed, fixed iteration count, no clock.  See solvers/NOTES.md for the measurements. */
(function () {
  'use strict';

  const P = {
    hotCd: 30000, hotH: 1.5, hotHW: 3.5, hotV: -1.2, hotVW: 0.8,        // hot spot under the elbow (cd)
    wideCd: 6000, wideHW: 20, wideV: -1.5, wideVW: 2.5,                  // wide foreground (cd)
    lineFallback: -0.4, rise: 1.4, riseMax: 1.0,                         // cut-off: flat on oncoming side, rising on own side
    sparseCd: 3500, sparseAim: 1.3, sparseR: 20, sparseK: 0.01,          // sparse points: flux goal = min x 1.3, area seed
    sparseQx: -0.9, sparseQy: 0.4,                                        // where the sparse facets sit (behind the bulb)
    iters: 10, rays: 300000, alpha: 0.5, clampLo: 0.5, clampHi: 2,       // loop
    areaLo: 0.2, areaHi: 4,
  };

  RF.Solvers.register({
    id: 'hl-headlamp-lb2v', name: 'Headlamp LB2V: ModeA + sparse aimed facets + spec calibration', version: '1.0', modes: ['paint'],
    settings: [{ key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0 }],
    solve(input, s, tools) {
      const res = input.paint.res, sparse = input.spec ? sparseOf(input) : [];
      const target = input.spec ? targetCells(input, sparse) : input.paint.cells.slice();
      const budget = Math.max(1, input.limits.maxFacets - sparse.length);
      let paint = target.slice(), best = null;
      const log = [];
      const areas = sparse.map((p) => P.sparseK * p.goalCd);
      for (let it = 0; it < P.iters; it++) {
        const scene = { source: input.source, target: input.target, envelope: input.envelope,
          modeA: { paint, budget, facetType: 'curved', reflectivity: input.limits.reflectivity, minDistance: s.minDistance } };
        const g = RF.ModeA.generate(scene);
        const extra = sparse.map((p, k) => sparseFacet(input, p, areas[k], k));
        const all = g.surfaces.concat(extra);
        const check = { source: input.source, sources: [input.source], envelope: input.envelope, modeA: { budget: input.limits.maxFacets } };
        const v = RF.Solvers.verify(check, { surfaces: all }).violations;
        const bad = new Set(v.envelope.concat(v.keepOut));
        const surfaces = all.filter((f) => !bad.has(f.id));
        const intent = (g.intent || []).map((x) => (x.facet && bad.has(x.facet) ? { facet: null, cells: x.cells } : x));
        if (!surfaces.length) break;
        const tr = tools.trace(surfaces, { rays: P.rays, seed: input.seed, spec: !!input.spec });
        const rows = (tr.spec && tr.spec.rows) || [];
        const reg = rows.filter((r) => !r.name.endsWith('(bench)'));
        const fails = reg.filter((r) => r.verdict === 'fail').length;
        const unsure = rows.filter((r) => r.verdict === 'unsure').length;
        log.push(`iter ${it}: ${fails} fail / ${unsure} unsure, ${surfaces.length} facets, ${bad.size} dropped`);
        const key = fails * 10 + unsure;
        if (!best || key < best.key) best = { key, surfaces, intent };
        // sparse facets: intensity ~ area, so move the area by the measured row's ratio to its goal
        sparse.forEach((p, k) => {
          const row = rows.find((r) => r.name === p.name);
          const meas = row ? +row.value : 0, ratio = meas > 1 ? p.goalCd / meas : P.areaHi;
          areas[k] = areas[k] * Math.min(P.areaHi, Math.max(P.areaLo, ratio));
        });
        // paint: delivered grid -> paint cells, then re-weight toward the target
        const D = RF.Engine.toPaintGrid(tr.grid, tr.res, res);
        let num = 0, den = 0;
        for (let k = 0; k < target.length; k++) if (target[k] > 0.02) { num += target[k] * D[k]; den += D[k] * D[k]; }
        const sc = den > 0 ? num / den : 1;
        paint = paint.map((pv, k) => {
          if (target[k] === 0 && D[k] === 0) return pv;
          const ratio = Math.max(target[k], 0.02) / Math.max(sc * D[k], 0.02);
          return Math.max(0, pv * Math.min(P.clampHi, Math.max(P.clampLo, Math.pow(ratio, P.alpha))));
        });
      }
      tools.progress && tools.progress(1);
      if (!best) return { surfaces: [], intent: [], notes: ['no surfaces survived the envelope check'] };
      return { surfaces: best.surfaces, intent: best.intent, notes: log.slice(0, 12) };
    },
  });

  // min-points under sparseCd (regulation and bench): each gets its own aimed facet
  function sparseOf(input) {
    const out = [];
    for (const it of input.spec.items) {
      if (it.kind !== 'point' || !(it.min > 0) || it.min > P.sparseCd) continue;
      out.push({ name: it.name, h: it.h, v: it.v, goalCd: it.min * P.sparseAim });
    }
    return out;
  }

  // one flat facet aimed at the point's direction, placed behind the bulb; its area sets its flux
  function sparseFacet(input, p, area, k) {
    const S0 = input.source.pos, conv = input.spec.conv || 'A';
    const d = RF.FarField.dirOf(p.h, p.v, conv), dl = Math.hypot(...d), du = d.map((x) => x / dl);
    const q0 = [P.sparseQx, P.sparseQy * du[1], P.sparseQy * du[2]], ql = Math.hypot(...q0), q = q0.map((x) => x / ql);
    const P0 = [0, 1, 2].map((i) => S0[i] + P.sparseR * q[i]);
    const Z = [0, 1, 2].map((i) => P0[i] + 1000 * du[i]);
    const n = RF.Geo.facetQuadric(P0, S0, Z, null).n;
    const ref = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u0 = cross(n, ref), u = u0.map((x) => x / Math.hypot(...u0)), w = cross(n, u);
    const s = Math.sqrt(area) / 2;
    const pts3 = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [0, 1, 2].map((i) => P0[i] + s * (a * u[i] + b * w[i])));
    return { type: 'facet', id: 'D' + k, P: P0, S0: S0.slice(), Z, flat: true, di: null,
      clip: { kind: 'poly', pts3 }, optics: { interaction: 'reflect', reflectivity: 0.9, twoSided: false } };
  }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // the seed target (cd: spec floors and ceilings over the US shape, sparse points left to their own facets),
  // normalised to max 1 and converted to illuminance on the plane as RF.Spec.workingPaint does: E = I cos / r^2
  function targetCells(input, sparse) {
    const sp = input.spec, T = RF.Engine.designFrame(input.target), res = input.paint.res, c = input.source.pos;
    const drop = new Set(sparse.map((p) => p.name));
    const items = sp.items.filter((it) => !(it.kind === 'point' && drop.has(it.name)));
    const line = sp.aim && sp.aim.line < 0 ? sp.aim.line : P.lineFallback;
    const L0 = Math.hypot(T.C[0] - c[0], T.C[1] - c[1], T.C[2] - c[2]) || 1;
    const cellDeg = Math.atan(2 * T.half / res / L0) * 180 / Math.PI, rad = Math.max(0.5, 1.5 * cellDeg);
    const out = new Array(res * res).fill(0);
    let mx = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const [u, w] = RF.Engine.cellCenter(T, i, j), wp = RF.Engine.targetUVtoWorld(T, u, w), d = [wp[0] - c[0], wp[1] - c[1], wp[2] - c[2]];
      const [h, v] = RF.FarField.hvOf(d, sp.conv || 'A');
      const cut = h <= 0 ? line : Math.min(line + P.rise * h, P.riseMax);
      let shape = 0;
      if (v <= cut && v >= -10 && Math.abs(h) <= 40)
        shape = P.hotCd * Math.exp(-(((h - P.hotH) / P.hotHW) ** 2) - (((v - P.hotV) / P.hotVW) ** 2))
              + P.wideCd * Math.exp(-((h / P.wideHW) ** 2) - (((v - P.wideV) / P.wideVW) ** 2));
      let lo = 0, hi = Infinity;
      for (const it of items) {
        let covers = false;
        if (it.kind === 'point') covers = Math.hypot(it.h - h, it.v - v) <= rad;
        else if (it.kind === 'zone' && it.poly) covers = RF.Spec.inPoly(it.poly, h, v);
        if (!covers) continue;
        if (it.min > 0) lo = Math.max(lo, it.min);
        if (it.max > 0) hi = Math.min(hi, it.max);
      }
      const I = Math.min(hi, Math.max(lo, shape));
      const dl = Math.hypot(...d), cosT = Math.abs((d[0] * T.n[0] + d[1] * T.n[1] + d[2] * T.n[2]) / dl);
      const E = I * cosT / (dl * dl);
      out[j * res + i] = E; if (E > mx) mx = E;
    }
    return mx > 0 ? out.map((e) => e / mx) : out;
  }
})();

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
