/* Flux headlamp bench: inkling2mini-hl-h11-v11-minimal's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-inkling2mini-hl-h11-v11-minimal--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
// solver.js — FMVSS 108 LB2V low-beam solver for the round sealed-beam (5.75").
//
// Approach: write a regulation-shaped relative-illuminance pattern (hot blob on the
// right wing with a sharp-ish cut-off at h ~ -2.5°, a sign corridor above it, and a
// dim 10-12 U ceiling), normalized and handed to the app's own tiled-beam builder
// (RF.ModeA), which lays out equal-flux reflector facets that paint that pattern.
// Deterministic: no randomness, no wall-clock dependence; the same (input, settings,
// seed) always produces identical surfaces.
RF.Solvers.register({
  id: 'builtin-low-beam', name: 'Round sealed-beam LB2V (regulation-shaped)', version: '0.1',
  modes: ['paint'],
  settings: [
    { key: 'minDistance', label: 'Min facet distance (mm)', type: 'number', min: 0, step: 0.5, default: 0,
      help: 'keep facets at least this far from the LED' },
    { key: 'hotScale', label: 'Pattern gain (× target cd)', type: 'range', min: 0.5, max: 1.6, step: 0.05, default: 1.0,
      help: 'multiplier on all target cd values (working-paint gain)' },
  ],
  solve(input, settings, tools) {
    const src = input.source, env = input.envelope, T = input.target;
    const limits = input.limits;
    const dist = T.distance;

    // ---- the regulation-shaped target pattern (h in deg, right +; v up +)
    // Gaussian blobs in cd.  Shape mimics the LB2V bands: hot right wing just below
    // the cut-off, sign-light corridor above it, hard ceiling above ~10 U.
    const gauss = (p, h0, v0, sh, sv, h, v) => p * Math.exp(-((h - h0) * (h - h0) / (2 * sh * sh) + (v - v0) * (v - v0) / (2 * sv * sv)));
    const pattern = (h, v) => {
      let c = 0;
      c += gauss(18000, 1.7, -1.15, 2.1, 0.75, h, v);   // hot right-wing blob (1.3–4 R, 0.6–1.5 D)
      c += gauss(7000, -8, -2.0, 9, 1.2, h, v);          // left lobe (2 D 9 L / 15 L, 0.86 D 3.5 L)
      c += gauss(4500, 12, -2.2, 7, 2.4, h, v);          // right skirt (2 D 9 R / 15 R)
      c += gauss(800, 15, -3.2, 10, 2.2, h, v);          // far-right tail (4 D 20 R)
      c += gauss(550, -18, -3.3, 12, 2.5, h, v);         // far-left tail (4 D 20 L)
      c += gauss(550, -6, 4.0, 8, 2.5, h, v);            // 4 U sign light (4 U 8 L/R >= 64)
      c += gauss(1000, 10, 1.5, 10, 0.9, h, v);          // 1.5 U sign band, 1 R -> 20 R
      c += gauss(500, 2, 0.75, 4, 0.7, h, v);            // 0.5 U wing, h 1-3
      c += gauss(150, -6, 1.2, 8, 1.2, h, v);            // 1 U dim corridor, left
      return c;
    };
    const gain = settings.hotScale == null ? 1.0 : settings.hotScale;

    // ---- paint on the target plane (row-major, v up)
    const res = T.res, half = T.size / 2, cellSize = T.size / res;
    const cells = new Float64Array(res * res);
    let maxCd = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const u = -half + (i + 0.5) * cellSize, v = -half + (j + 0.5) * cellSize;
      const h = Math.atan(u / dist) * 180 / Math.PI;
      const vv = Math.atan(v / dist) * 180 / Math.PI;
      const cd = Math.max(0, Math.round(pattern(h, vv) * gain));
      cells[j * res + i] = cd;
      if (cd > maxCd) maxCd = cd;
    }
    for (let k = 0; k < cells.length; k++) cells[k] /= maxCd;

    const scene = { source: src, target: T, envelope: env,
      modeA: { paint: cells, budget: limits.maxFacets, facetType: 'flat', reflectivity: limits.reflectivity,
               minDistance: settings.minDistance || 0 } };

    let plan, built;
    plan = RF.ModeA.plan(scene);
    if (plan.error) throw new Error('modeA plan: ' + plan.error);
    built = RF.ModeA.build(plan);

    // Drop any facet whose (curved) outline pokes outside the envelope — ModeA only
    // checks the flat chord corners, so a low-curvature edge can spill out.
    const keepSurfaces = [], keepIds = new Set();
    for (const f of built.surfaces) {
      const G = RF.Geo.compile([f]);
      let inside = true;
      for (const poly of RF.Geo.outline(G, 0)) for (const p of poly) {
        if (!RF.Geo.envInside(env, p, 1e-6 * Math.max(...env.half))) { inside = false; break; }
      }
      if (inside) { keepSurfaces.push(f); keepIds.add(f.id); }
    }
    built.surfaces = keepSurfaces;
    built.intent = (built.intent || []).map((it) => (it && it.facet && !keepIds.has(it.facet) ? { facet: null, cells: it.cells } : it));

    const notes = ['pattern max gain ' + gain.toFixed(2) + 'x, pattern target peak ~' + Math.round(maxCd * 1.0) + ' cd'];
    if (built.report) {
      notes.push('placed ' + built.report.placed + ' facets (' + built.report.dropped + ' dropped, ' + built.report.pulled + ' pulled)');
      if (built.report.warnings && built.report.warnings.length) notes.push(built.report.warnings.join(' '));
    }
    return { surfaces: built.surfaces, intent: built.intent, notes };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
