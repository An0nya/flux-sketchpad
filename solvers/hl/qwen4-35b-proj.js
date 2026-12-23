/* Flux headlamp bench: qwen4-35b-proj's solver, exactly as graded, between this header and the footer (packed by agent-qa harness/bench/hl/app-export.mjs).
 * The header renames it and gives it the bench's inputs: the bulb's own parts as input.fixed, which its own test traces see too. */
{ const RFS = (typeof globalThis !== 'undefined' ? globalThis : self).RF.Solvers, REG = RFS.register;
RFS.register = (d) => REG(Object.assign({}, d, { id: 'hl-qwen4-35b-proj--' + d.id, modes: ['paint'], solve(input, settings, tools) {
  const F = input.fixed = input.fixed || [], add = (s) => (s || []).concat(F), T = Object.assign({}, tools, { trace: (s, o) => tools.trace(add(s), o) });
  if (tools.traceAsync) T.traceAsync = (s, o) => tools.traceAsync(add(s), o);
  return d.solve(input, settings, T); } }));
try { (function () {
'use strict';
/* Faceted US low beam (FMVSS 108 LB2V).
 *
 * Architecture: a ring/array of small curved (paraboloid) reflector facets wrapped around the bulb.
 * Each facet collimates the light it catches into one far-field direction, so the beam pattern is the
 * union of the facets' lobes.  Aiming lobes at the regulation's min points gives a wide, bright beam
 * with a natural cut-off (lobes sit below the cut-off line); nothing else in the housing is needed.
 *
 * Everything is derived from `input` (bulb position, envelope, facet budget) so the same file works in
 * other housings / with other bulbs.  Deterministic: no clocks, no randomness.
 */
RF.Solvers.register({
  id: 'lowbeam-facets', name: 'Faceted US low beam', version: '0.1', modes: ['paint'],
  settings: [
    { key: 'ringScale', label: 'Facet ring radius (× housing radius)', type: 'number', min: 0.15, max: 0.8, step: 0.05, default: 0.5, help: 'how far the facets sit from the bulb' },
    { key: 'facetR', label: 'Facet clip radius (mm)', type: 'number', min: 4, max: 40, step: 1, default: 18, help: 'collection area per facet' },
    { key: 'spread', label: 'Pattern spread scale', type: 'number', min: 0.6, max: 1.4, step: 0.05, default: 1.0, help: 'widen/narrow the whole beam pattern' },
  ],
  solve(input, s, tools) {
    const src = (input.source && input.source.pos) || [0, 0, 0];
    const env = input.envelope || { half: [60, 60, 60] };
    const envR = Math.min(env.half[1], env.half[2]);
    const lim = input.limits || {};
    const budget = Math.max(1, lim.maxFacets | 0 || 10);
    const refl = lim.reflectivity || 0.9;
    const R = envR * (s.ringScale === undefined ? 0.5 : s.ringScale);
    const cr = s.facetR === undefined ? 18 : s.facetR;
    const sp = s.spread === undefined ? 1 : s.spread;
    const D2R = Math.PI / 180;

    // Target lobes: far-field (horizontal H, vertical V) degrees of the FMVSS 108 LB2V min points.
    // Hot zone near the axis + wide shoulders/edges; all below the ~ -0.4 deg cut-off line.
    const aims = [
      [1, -1], [2, -1.5], [-3.5, -1.2],         // hot zone (0.6D 1.3R, 0.86D V, 1.5D 2R, 0.86D 3.5L); 3.5L aimed a touch low to steepen the cut-off gradient
      [9, -2], [-9, -2],                        // 2D 9L/R
      [15, -2], [-15, -2],                      // 2D 15L/R
      [20, -4], [-20, -4],                      // 4D 20L/R
    ];
    const n = Math.min(budget, aims.length);
    const surfaces = [];
    for (let i = 0; i < n; i++) {
      // deterministic point on a sphere around the bulb (golden-angle spiral)
      const th = Math.acos(1 - 2 * (i + 0.5) / n), ph = i * 2.399963;
      const P = [src[0] + Math.cos(th) * R, src[1] + Math.sin(th) * Math.cos(ph) * R, src[2] + Math.sin(th) * Math.sin(ph) * R];
      const h = aims[i][0] * sp * D2R, v = aims[i][1] * sp * D2R;
      // far-field H is -y world: aim y-component is -sin(H)
      const a = [Math.cos(h) * Math.cos(v), -Math.sin(h) * Math.cos(v), Math.sin(v)];
      const L = 400;
      surfaces.push({
        type: 'facet', id: 'bf' + i, P: P, S0: src.slice(),
        Z: [P[0] + a[0] * L, P[1] + a[1] * L, P[2] + a[2] * L], di: Infinity, flat: false,
        clip: { kind: 'disc', r: cr },
        optics: { interaction: 'reflect', reflectivity: refl },
      });
    }
    tools.progress(1);
    return { surfaces, intent: [], notes: ['faceted low beam: ' + n + ' collimating reflector facets around the bulb'] };
  },
});

}).call(typeof globalThis !== 'undefined' ? globalThis : self); } finally { RFS.register = REG; } }
